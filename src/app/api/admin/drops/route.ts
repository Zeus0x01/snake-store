import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { normalizeDropStatus } from '@/lib/drop-access';
import {
  launchDropNow,
  normalizeDropStatusValue,
  syncDropScheduleTasks,
} from '@/server/drops';

export const dynamic = 'force-dynamic';

function slugify(v: string) {
  return v.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

function parseDate(v: unknown) {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDateField(v: unknown): { ok: true; value: Date | null } | { ok: false } {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  const d = parseDate(v);
  if (!d) return { ok: false };
  return { ok: true, value: d };
}

async function cancelDropTasks(dropId: string) {
  await prisma.scheduledTask.updateMany({
    where: { targetType: 'Drop', targetId: dropId, type: { in: ['DROP_LAUNCH', 'DROP_CLOSE'] }, status: 'SCHEDULED' },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
}

async function logScheduledIfNeeded(
  drop: { id: string; name: string; status: string; releaseDate: Date | null; closeAt: Date | null },
  adminId: string,
) {
  const status = normalizeDropStatus(drop.status);
  const now = Date.now();
  const hasLaunch = status === 'SCHEDULED' && drop.releaseDate && drop.releaseDate.getTime() > now;
  const hasClose = drop.closeAt && drop.closeAt.getTime() > now && ['SCHEDULED', 'LIVE', 'SOLD_OUT'].includes(status);
  if (!hasLaunch && !hasClose) return;
  await logActivity({
    adminId,
    action: 'DROP_SCHEDULED',
    resourceType: 'Drop',
    resourceId: drop.id,
    summary: `جدولة إجراءات الدروب ${drop.name}`,
    metadata: {
      dropId: drop.id,
      launchAt: hasLaunch ? drop.releaseDate?.toISOString() : null,
      closeAt: hasClose ? drop.closeAt?.toISOString() : null,
    },
  });
}

export async function GET() {
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const [drops, products] = await Promise.all([
    prisma.drop.findMany({
      orderBy: [{ isCurrent: 'desc' }, { number: 'desc' }],
      include: {
        products: { include: { product: { select: { id: true, name: true, images: true } } } },
        _count: { select: { accessCodes: true } },
      },
    }),
    prisma.product.findMany({ select: { id: true, name: true, images: true }, orderBy: { name: 'asc' } }),
  ]);
  return NextResponse.json({
    ok: true,
    products: products.map((p) => {
      let image = '';
      try {
        image = (JSON.parse(p.images) as string[])[0] || '';
      } catch {}
      return { id: p.id, name: p.name, image };
    }),
    drops: drops.map((d) => ({
      ...d,
      productIds: d.products.map((p) => p.productId),
      products: d.products.map((p) => p.product),
      accessCodeCount: d._count.accessCodes,
    })),
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(body.name || '').trim();
  if (name.length < 2) return NextResponse.json({ ok: false, error: 'اسم الدروب قصير جدًا' }, { status: 400 });
  const last = await prisma.drop.findFirst({ orderBy: { number: 'desc' }, select: { number: true } });
  const number = Number(body.number) > 0 ? Math.floor(Number(body.number)) : (last?.number || 0) + 1;
  const slug = slugify(String(body.slug || name)) || `drop-${number}`;
  if (await prisma.drop.findUnique({ where: { slug } })) {
    return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
  }
  const status = body.status === undefined ? 'DRAFT' : normalizeDropStatusValue(body.status);
  if (!status) {
    return NextResponse.json({ ok: false, error: 'حالة الدروب غير صالحة' }, { status: 400 });
  }
  const releaseDateResult = parseDateField(body.releaseDate);
  if (!releaseDateResult.ok) return NextResponse.json({ ok: false, error: 'تاريخ الإطلاق غير صالح' }, { status: 400 });
  const earlyAccessResult = parseDateField(body.earlyAccessAt);
  if (!earlyAccessResult.ok) return NextResponse.json({ ok: false, error: 'تاريخ الوصول المبكر غير صالح' }, { status: 400 });
  const closeResult = parseDateField(body.closeAt);
  if (!closeResult.ok) return NextResponse.json({ ok: false, error: 'تاريخ الإغلاق غير صالح' }, { status: 400 });
  const releaseDate = releaseDateResult.value;
  const earlyAccessAt = earlyAccessResult.value;
  const closeAt = closeResult.value;
  if (releaseDate && earlyAccessAt && earlyAccessAt.getTime() > releaseDate.getTime()) {
    return NextResponse.json({ ok: false, error: 'الوصول المبكر يجب أن يسبق تاريخ الإطلاق' }, { status: 400 });
  }
  if (closeAt && releaseDate && closeAt.getTime() <= releaseDate.getTime()) {
    return NextResponse.json({ ok: false, error: 'تاريخ الإغلاق يجب أن يكون بعد الإطلاق' }, { status: 400 });
  }
  const requireAccessCode = Boolean(body.requireAccessCode);
  const isCurrent = Boolean(body.isCurrent) || status === 'LIVE';
  const productIds = Array.isArray(body.productIds) ? body.productIds.map(String) : [];
  try {
    const drop = await prisma.$transaction(async (tx) => {
      if (isCurrent) await tx.drop.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } });
      return tx.drop.create({
        data: {
          name,
          slug,
          number,
          description: body.description ? String(body.description).trim() : null,
          coverMediaId: body.coverMediaId ? String(body.coverMediaId) : null,
          releaseDate,
          earlyAccessAt,
          closeAt,
          requireAccessCode,
          accessMode: requireAccessCode ? 'CODE' : 'PUBLIC',
          status,
          isCurrent,
          publishedAt: status === 'LIVE' ? new Date() : null,
          products: productIds.length ? { create: productIds.map((productId, i) => ({ productId, position: i })) } : undefined,
        },
      });
    });
    await syncDropScheduleTasks(drop, admin.id);
    await logActivity({ adminId: admin.id, action: 'DROP_CREATED', resourceType: 'Drop', resourceId: drop.id, summary: `إنشاء دروب ${drop.name}` });
    await logScheduledIfNeeded(drop, admin.id);
    return NextResponse.json({ ok: true, drop }, { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء الدروب — تحقق من البيانات والمنتجات' }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الدروب مطلوب' }, { status: 400 });
  const existing = await prisma.drop.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الدروب غير موجود' }, { status: 404 });

  const data: Prisma.DropUpdateInput = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2) return NextResponse.json({ ok: false, error: 'اسم الدروب قصير جدًا' }, { status: 400 });
    data.name = name;
  }
  if (body.slug !== undefined) {
    const slug = slugify(String(body.slug));
    if (!slug) return NextResponse.json({ ok: false, error: 'الرابط المختصر غير صالح' }, { status: 400 });
    const owner = await prisma.drop.findUnique({ where: { slug } });
    if (owner && owner.id !== id) return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
    data.slug = slug;
  }
  if (body.number !== undefined && Number(body.number) > 0) data.number = Math.floor(Number(body.number));
  if (body.description !== undefined) data.description = String(body.description || '').trim() || null;
  if (body.coverMediaId !== undefined) data.coverMediaId = body.coverMediaId ? String(body.coverMediaId) : null;

  const releaseResult = parseDateField(body.releaseDate);
  if (!releaseResult.ok) return NextResponse.json({ ok: false, error: 'تاريخ الإطلاق غير صالح' }, { status: 400 });
  const earlyResult = parseDateField(body.earlyAccessAt);
  if (!earlyResult.ok) return NextResponse.json({ ok: false, error: 'تاريخ الوصول المبكر غير صالح' }, { status: 400 });
  const closeResult = parseDateField(body.closeAt);
  if (!closeResult.ok) return NextResponse.json({ ok: false, error: 'تاريخ الإغلاق غير صالح' }, { status: 400 });

  const nextReleaseDate = body.releaseDate !== undefined ? releaseResult.value : existing.releaseDate;
  const nextEarlyAccessAt = body.earlyAccessAt !== undefined ? earlyResult.value : existing.earlyAccessAt;
  const nextCloseAt = body.closeAt !== undefined ? closeResult.value : existing.closeAt;
  if (nextReleaseDate && nextEarlyAccessAt && nextEarlyAccessAt.getTime() > nextReleaseDate.getTime()) {
    return NextResponse.json({ ok: false, error: 'الوصول المبكر يجب أن يسبق تاريخ الإطلاق' }, { status: 400 });
  }
  if (nextCloseAt && nextReleaseDate && nextCloseAt.getTime() <= nextReleaseDate.getTime()) {
    return NextResponse.json({ ok: false, error: 'تاريخ الإغلاق يجب أن يكون بعد الإطلاق' }, { status: 400 });
  }
  if (body.releaseDate !== undefined) data.releaseDate = releaseResult.value;
  if (body.earlyAccessAt !== undefined) data.earlyAccessAt = earlyResult.value;
  if (body.closeAt !== undefined) data.closeAt = closeResult.value;
  if (body.requireAccessCode !== undefined) {
    data.requireAccessCode = Boolean(body.requireAccessCode);
    data.accessMode = body.requireAccessCode ? 'CODE' : 'PUBLIC';
  }
  if (body.isCurrent !== undefined) data.isCurrent = Boolean(body.isCurrent);

  let launchAfter = false;
  if (body.status !== undefined) {
    const normalized = normalizeDropStatusValue(body.status);
    if (!normalized) return NextResponse.json({ ok: false, error: 'حالة الدروب غير صالحة' }, { status: 400 });
    const currentStatus = normalizeDropStatus(existing.status);
    if (normalized === 'LIVE' && currentStatus !== 'LIVE') {
      launchAfter = true;
    } else {
      data.status = normalized;
      if (normalized === 'LIVE' && !existing.publishedAt) data.publishedAt = new Date();
      if (normalized === 'ARCHIVED') {
        data.archivedAt = new Date();
        data.isCurrent = false;
      } else if (currentStatus === 'ARCHIVED') {
        data.archivedAt = null;
      }
      if (normalized === 'LIVE') data.isCurrent = true;
    }
  }
  if (Array.isArray(body.productIds)) {
    const productIds = body.productIds.map(String);
    data.products = { deleteMany: {}, create: productIds.map((productId, i) => ({ productId, position: i })) };
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (body.isCurrent === true || data.status === 'LIVE') {
        await tx.drop.updateMany({ where: { isCurrent: true, NOT: { id } }, data: { isCurrent: false } });
      }
      await tx.drop.update({ where: { id }, data });
    });
    let drop = await prisma.drop.findUniqueOrThrow({ where: { id } });
    if (launchAfter) {
      drop = await launchDropNow(id, admin.id);
    }
    await syncDropScheduleTasks(drop, admin.id);
    await logActivity({ adminId: admin.id, action: 'DROP_UPDATED', resourceType: 'Drop', resourceId: id, summary: `تعديل الدروب ${drop.name}` });
    await logScheduledIfNeeded(drop, admin.id);
    return NextResponse.json({ ok: true, drop });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تعديل الدروب' }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الدروب مطلوب' }, { status: 400 });
  const existing = await prisma.drop.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الدروب غير موجود' }, { status: 404 });
  const status = normalizeDropStatus(existing.status);
  if (status !== 'DRAFT' && status !== 'ARCHIVED') {
    return NextResponse.json({ ok: false, error: 'لا يمكن حذف دروب نشط أو مجدول — أرشفه أولًا' }, { status: 409 });
  }
  await cancelDropTasks(id);
  await prisma.drop.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'DROP_DELETED', resourceType: 'Drop', resourceId: id, summary: `حذف دروب ${existing.name}` });
  return NextResponse.json({ ok: true });
}
