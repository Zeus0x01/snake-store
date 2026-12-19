import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { admin, response } = await requireAdminApi('customers.view');
  if (!admin) return response;
  const { id } = await ctx.params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      orders: { orderBy: { createdAt: 'desc' }, include: { items: true } },
      notes: { orderBy: { createdAt: 'desc' }, include: { admin: { select: { name: true } } } },
      redemptions: { orderBy: { createdAt: 'desc' }, include: { discount: { select: { code: true } } } },
    },
  });
  if (!customer) return NextResponse.json({ ok: false, error: 'العميل غير موجود' }, { status: 404 });
  const valid = customer.orders.filter((o) => o.status !== 'CANCELLED');
  const totalSpent = valid.reduce((s, o) => s + o.total, 0);
  return NextResponse.json({
    ok: true,
    customer: {
      ...customer,
      stats: {
        ordersCount: customer.orders.length,
        validOrders: valid.length,
        totalSpent,
        avgOrderValue: valid.length ? Math.round(totalSpent / valid.length) : 0,
        lastOrderAt: customer.orders[0]?.createdAt || customer.lastOrderAt,
      },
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

  if (body.note !== undefined) {
    const text = String(body.note).trim();
    if (!text) return NextResponse.json({ ok: false, error: 'الملاحظة فارغة' }, { status: 400 });
    if (text.length > 1500) return NextResponse.json({ ok: false, error: 'الملاحظة طويلة جدًا' }, { status: 400 });
    const customer = await prisma.customer.findUnique({ where: { id }, select: { id: true } });
    if (!customer) return NextResponse.json({ ok: false, error: 'العميل غير موجود' }, { status: 404 });
    const note = await prisma.customerNote.create({
      data: { customerId: id, adminId: admin.id, body: text },
      include: { admin: { select: { name: true } } },
    });
    await logActivity({ adminId: admin.id, action: 'CUSTOMER_NOTE_ADDED', resourceType: 'Customer', resourceId: id, summary: 'إضافة ملاحظة على العميل' });
    return NextResponse.json({ ok: true, note });
  }

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2) return NextResponse.json({ ok: false, error: 'الاسم قصير جدًا' }, { status: 400 });
    data.name = name;
  }
  if (body.email !== undefined) data.email = String(body.email).trim() || null;
  if (body.city !== undefined) data.city = String(body.city).trim() || null;
  if (!Object.keys(data).length) return NextResponse.json({ ok: false, error: 'لا توجد تعديلات' }, { status: 400 });
  try {
    const customer = await prisma.customer.update({ where: { id }, data: data as never });
    await logActivity({ adminId: admin.id, action: 'CUSTOMER_UPDATED', resourceType: 'Customer', resourceId: id, summary: `تعديل بيانات العميل ${customer.name}` });
    return NextResponse.json({ ok: true, customer });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث بيانات العميل' }, { status: 500 });
  }
}
