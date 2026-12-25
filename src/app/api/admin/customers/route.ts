import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  buildCustomerListRow,
  customerListInclude,
  matchesCustomerSegment,
  type CustomerListRow,
} from '@/server/customers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('customers.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));
  const segment = (url.searchParams.get('segment') || '').trim().toLowerCase();
  const tag = (url.searchParams.get('tag') || '').trim().toLowerCase();

  const where: Prisma.CustomerWhereInput = {};
  if (q) {
    const digits = q.replace(/\D/g, '');
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      ...(digits ? [{ phone: { contains: digits } }] : [{ phone: { contains: q, mode: 'insensitive' as const } }]),
      { email: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
      { tags: { has: q } },
    ];
  }

  const customers = await prisma.customer.findMany({
    where,
    orderBy: [{ lastOrderAt: 'desc' }, { createdAt: 'desc' }],
    include: customerListInclude,
  });

  const now = new Date();
  const allRows = customers.map((c) => buildCustomerListRow(c, now));

  // Summary is computed across all search-matching customers, independent of
  // segment/tag filters and pagination.
  const summary = {
    totalCustomers: allRows.length,
    repeatCustomers: allRows.filter((r) => r.isReturning).length,
    vipCustomers: allRows.filter((r) => r.vip).length,
    atRiskCustomers: allRows.filter((r) => r.atRisk).length,
    highRiskCustomers: allRows.filter((r) => r.risk.level === 'HIGH').length,
    totalSpend: allRows.reduce((s, r) => s + r.totalSpent, 0),
    totalLifetimeValue: allRows.reduce((s, r) => s + r.lifetimeValue, 0),
    avgLifetimeValue: allRows.length
      ? Math.round(allRows.reduce((s, r) => s + r.lifetimeValue, 0) / allRows.length)
      : 0,
  };

  const availableTags = [...new Set(allRows.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b, 'ar'));

  let rows = allRows.filter((r) => matchesCustomerSegment(r, segment));
  if (tag) {
    rows = rows.filter((r) => r.tags.some((t) => t.toLowerCase() === tag));
  }

  rows.sort((a, b) => {
    if (segment === 'vip' || segment === 'repeat') {
      return b.lifetimeValue - a.lifetimeValue || b.totalSpent - a.totalSpent;
    }
    if (segment === 'at-risk') {
      return (a.lastOrderAt?.getTime() || 0) - (b.lastOrderAt?.getTime() || 0);
    }
    if (segment === 'high-risk' || segment === 'medium-risk') {
      return b.risk.score - a.risk.score || (b.lastOrderAt?.getTime() || 0) - (a.lastOrderAt?.getTime() || 0);
    }
    return (
      (b.lastOrderAt?.getTime() || 0) - (a.lastOrderAt?.getTime() || 0) ||
      b.createdAt.getTime() - a.createdAt.getTime()
    );
  });

  const total = rows.length;
  const paged: CustomerListRow[] = rows.slice((page - 1) * pageSize, page * pageSize);
  return NextResponse.json({
    ok: true,
    customers: paged,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary,
    availableTags,
  });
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
    ? [...new Set(body.ids.map(String).filter(Boolean))].slice(0, 100)
    : singleId
      ? [singleId]
      : [];
  if (!ids.length) return NextResponse.json({ ok: false, error: 'معرّف العميل مطلوب' }, { status: 400 });
  const targets = await prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true } });
  if (!targets.length) return NextResponse.json({ ok: false, error: 'العميل غير موجود' }, { status: 404 });
  const result = await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  await logActivity({
    adminId: admin.id,
    action: 'CUSTOMER_DELETED',
    resourceType: 'Customer',
    resourceId: ids.length === 1 ? ids[0] : null,
    summary: ids.length === 1 ? `حذف العميل ${targets[0]?.name || ids[0]} نهائيًا` : `حذف ${result.count} عميل نهائيًا`,
    metadata: { ids, customers: targets },
  });
  return NextResponse.json({ ok: true, deleted: result.count });
}
