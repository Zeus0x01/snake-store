import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const STATUSES = ['OPEN', 'CONTACTED', 'ABANDONED', 'CLEARED', 'RECOVERED'] as const;
const PATCH_STATUSES = ['CONTACTED', 'CLEARED', 'ABANDONED'] as const;

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('customers.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const statusParam = (url.searchParams.get('status') || '').trim().toUpperCase();
  const status = (STATUSES as readonly string[]).includes(statusParam) ? statusParam : '';
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));

  const where: Prisma.AbandonedCartWhereInput = {};
  if (status) where.status = status;
  if (q) {
    const digits = q.replace(/\D/g, '');
    where.OR = [
      { token: { contains: q, mode: 'insensitive' } },
      { phone: { contains: digits || q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { customer: { is: { name: { contains: q, mode: 'insensitive' } } } },
    ];
  }

  const [carts, total, groups] = await Promise.all([
    prisma.abandonedCart.findMany({
      where,
      orderBy: { lastActivityAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { customer: { select: { id: true, name: true, phone: true } } },
    }),
    prisma.abandonedCart.count({ where }),
    prisma.abandonedCart.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);

  const counts: Record<string, number> = {
    OPEN: 0,
    CONTACTED: 0,
    ABANDONED: 0,
    CLEARED: 0,
    RECOVERED: 0,
  };
  for (const g of groups) counts[g.status] = g._count._all;

  return NextResponse.json({
    ok: true,
    carts,
    counts,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('customers.edit');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as { id?: unknown; status?: unknown };
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const status = typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف السلة مطلوب' }, { status: 400 });
  if (!(PATCH_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ ok: false, error: 'حالة السلة غير صالحة' }, { status: 400 });
  }
  const existing = await prisma.abandonedCart.findUnique({ where: { id }, select: { id: true, token: true, status: true } });
  if (!existing) return NextResponse.json({ ok: false, error: 'السلة غير موجودة' }, { status: 404 });
  const cart = await prisma.abandonedCart.update({
    where: { id },
    data: { status },
    include: { customer: { select: { id: true, name: true, phone: true } } },
  });
  await logActivity({
    adminId: admin.id,
    action: 'ABANDONED_CART_UPDATED',
    resourceType: 'AbandonedCart',
    resourceId: id,
    summary: `تحديث حالة سلة متروكة إلى ${status}`,
    metadata: { from: existing.status, to: status, token: existing.token },
  });
  return NextResponse.json({ ok: true, cart });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('customers.edit');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const singleId = typeof body.id === 'string' ? body.id.trim() : '';
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.map(String).filter(Boolean))].slice(0, 200)
    : singleId
      ? [singleId]
      : [];
  if (!ids.length) return NextResponse.json({ ok: false, error: 'معرّف السلة مطلوب' }, { status: 400 });
  const result = await prisma.abandonedCart.deleteMany({ where: { id: { in: ids } } });
  if (!result.count) return NextResponse.json({ ok: false, error: 'السلة غير موجودة' }, { status: 404 });
  await logActivity({
    adminId: admin.id,
    action: 'ABANDONED_CART_DELETED',
    resourceType: 'AbandonedCart',
    resourceId: ids.length === 1 ? ids[0] : null,
    summary: ids.length === 1 ? 'حذف سلة متروكة نهائيًا' : `حذف ${result.count} سلة متروكة نهائيًا`,
    metadata: { ids },
  });
  return NextResponse.json({ ok: true, deleted: result.count });
}
