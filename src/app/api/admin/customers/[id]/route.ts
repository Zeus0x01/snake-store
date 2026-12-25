import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  normalizeCustomerEmail,
  normalizeCustomerTags,
  validateCustomerCity,
  validateCustomerName,
} from '@/lib/customers';
import { buildCustomerInsights, metricOrderFromRecord } from '@/server/customers';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { admin, response } = await requireAdminApi('customers.view');
  if (!admin) return response;
  const { id } = await ctx.params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      orders: {
        orderBy: { createdAt: 'desc' },
        include: { items: true, refunds: { select: { amount: true } } },
      },
      notes: { orderBy: { createdAt: 'desc' }, include: { admin: { select: { name: true } } } },
      redemptions: { orderBy: { createdAt: 'desc' }, include: { discount: { select: { code: true } } } },
      abandonedCarts: { orderBy: { lastActivityAt: 'desc' } },
    },
  });
  if (!customer) return NextResponse.json({ ok: false, error: 'العميل غير موجود' }, { status: 404 });

  const { metrics, risk, segments } = buildCustomerInsights(
    customer,
    customer.orders.map(metricOrderFromRecord),
  );
  const stats = {
    ordersCount: metrics.ordersCount,
    validOrders: metrics.nonCancelledOrders,
    nonCancelledOrders: metrics.nonCancelledOrders,
    cancelledOrders: metrics.cancelledOrders,
    returnedOrders: metrics.returnedOrders,
    refundedOrders: metrics.refundedOrders,
    unpaidOrders: metrics.unpaidOrders,
    totalSpent: metrics.totalSpent,
    netSpent: metrics.netSpent,
    paidSpent: metrics.paidSpent,
    lifetimeValue: metrics.lifetimeValue,
    avgOrderValue: metrics.averageOrderValue,
    lastOrderAt: customer.orders[0]?.createdAt || customer.lastOrderAt,
  };

  return NextResponse.json({
    ok: true,
    customer: {
      ...customer,
      customTags: customer.tags,
      allTags: segments.tags,
      segments,
      metrics,
      risk,
      vip: segments.isVip,
      isVip: segments.isVip,
      isReturning: segments.isReturning,
      isNew: segments.isNew,
      atRisk: segments.atRisk,
      lifetimeValue: metrics.lifetimeValue,
      totalSpent: metrics.totalSpent,
      paidSpent: metrics.paidSpent,
      stats,
    },
  });
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('customers.edit');
  if (!admin) return response;
  const { id } = await ctx.params;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const customer = await prisma.customer.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!customer) return NextResponse.json({ ok: false, error: 'العميل غير موجود' }, { status: 404 });

  if (body.note !== undefined) {
    const text = typeof body.note === 'string' ? body.note.trim() : '';
    if (!text) return NextResponse.json({ ok: false, error: 'الملاحظة فارغة' }, { status: 400 });
    if (text.length > 1500) return NextResponse.json({ ok: false, error: 'الملاحظة طويلة جدًا' }, { status: 400 });
    const note = await prisma.customerNote.create({
      data: { customerId: id, adminId: admin.id, body: text },
      include: { admin: { select: { name: true } } },
    });
    await logActivity({
      adminId: admin.id,
      action: 'CUSTOMER_NOTE_ADDED',
      resourceType: 'Customer',
      resourceId: id,
      summary: 'إضافة ملاحظة على العميل',
    });
    return NextResponse.json({ ok: true, note });
  }

  if (body.updateNote !== undefined) {
    const update = (body.updateNote && typeof body.updateNote === 'object' ? body.updateNote : {}) as Record<string, unknown>;
    const noteId = typeof update.id === 'string' ? update.id.trim() : '';
    const text = typeof update.body === 'string' ? update.body.trim() : '';
    if (!noteId) return NextResponse.json({ ok: false, error: 'معرّف الملاحظة مطلوب' }, { status: 400 });
    if (!text) return NextResponse.json({ ok: false, error: 'الملاحظة فارغة' }, { status: 400 });
    if (text.length > 1500) return NextResponse.json({ ok: false, error: 'الملاحظة طويلة جدًا' }, { status: 400 });
    const existingNote = await prisma.customerNote.findFirst({ where: { id: noteId, customerId: id }, select: { id: true } });
    if (!existingNote) return NextResponse.json({ ok: false, error: 'الملاحظة غير موجودة' }, { status: 404 });
    const note = await prisma.customerNote.update({
      where: { id: noteId },
      data: { body: text },
      include: { admin: { select: { name: true } } },
    });
    await logActivity({
      adminId: admin.id,
      action: 'CUSTOMER_NOTE_UPDATED',
      resourceType: 'Customer',
      resourceId: id,
      summary: 'تعديل ملاحظة داخلية على العميل',
      metadata: { noteId },
    });
    return NextResponse.json({ ok: true, note });
  }

  if (body.deleteNoteId !== undefined) {
    const noteId = typeof body.deleteNoteId === 'string' ? body.deleteNoteId.trim() : '';
    if (!noteId) return NextResponse.json({ ok: false, error: 'معرّف الملاحظة مطلوب' }, { status: 400 });
    const result = await prisma.customerNote.deleteMany({ where: { id: noteId, customerId: id } });
    if (result.count === 0) return NextResponse.json({ ok: false, error: 'الملاحظة غير موجودة' }, { status: 404 });
    await logActivity({
      adminId: admin.id,
      action: 'CUSTOMER_NOTE_DELETED',
      resourceType: 'Customer',
      resourceId: id,
      summary: 'حذف ملاحظة داخلية من العميل',
      metadata: { noteId },
    });
    return NextResponse.json({ ok: true, deleted: true });
  }

  const data: Prisma.CustomerUpdateInput = {};
  if (body.name !== undefined) {
    const parsed = validateCustomerName(body.name);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    data.name = parsed.name;
  }
  if (body.email !== undefined) {
    const parsed = normalizeCustomerEmail(body.email);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    data.email = parsed.email;
  }
  if (body.city !== undefined) {
    const parsed = validateCustomerCity(body.city);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    data.city = parsed.city;
  }
  let nextTags: string[] | null = null;
  if (body.tags !== undefined) {
    const parsed = normalizeCustomerTags(body.tags);
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    nextTags = parsed.tags;
    data.tags = parsed.tags;
  }
  if (body.vipOverride !== undefined) {
    if (body.vipOverride === null) data.vipOverride = null;
    else if (typeof body.vipOverride === 'boolean') data.vipOverride = body.vipOverride;
    else return NextResponse.json({ ok: false, error: 'قيمة VIP غير صالحة' }, { status: 400 });
  }

  if (!Object.keys(data).length) {
    return NextResponse.json({ ok: false, error: 'لا توجد تعديلات' }, { status: 400 });
  }

  try {
    const updated = await prisma.customer.update({ where: { id }, data });
    if (nextTags !== null) {
      await logActivity({
        adminId: admin.id,
        action: 'CUSTOMER_TAGS_UPDATED',
        resourceType: 'Customer',
        resourceId: id,
        summary: `تحديث وسوم العميل ${updated.name}`,
        metadata: { tags: nextTags },
      });
    }
    if (Object.keys(data).some((k) => k !== 'tags')) {
      await logActivity({
        adminId: admin.id,
        action: 'CUSTOMER_UPDATED',
        resourceType: 'Customer',
        resourceId: id,
        summary: `تعديل بيانات العميل ${updated.name}`,
        metadata: { fields: Object.keys(data).filter((k) => k !== 'tags') },
      });
    }
    return NextResponse.json({ ok: true, customer: updated });
  } catch (e) {
    console.error('customer update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث بيانات العميل' }, { status: 500 });
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('customers.edit');
  if (!admin) return response;
  const { id } = await ctx.params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    select: { id: true, name: true, phone: true, _count: { select: { orders: true } } },
  });
  if (!customer) return NextResponse.json({ ok: false, error: 'العميل غير موجود' }, { status: 404 });
  await prisma.customer.delete({ where: { id } });
  await logActivity({
    adminId: admin.id,
    action: 'CUSTOMER_DELETED',
    resourceType: 'Customer',
    resourceId: id,
    summary: `حذف العميل ${customer.name} نهائيًا`,
    metadata: { phone: customer.phone, linkedOrdersKept: customer._count.orders },
  });
  return NextResponse.json({ ok: true, deleted: true });
}
