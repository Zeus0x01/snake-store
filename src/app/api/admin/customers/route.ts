import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('customers.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));
  const segment = (url.searchParams.get('segment') || '').toLowerCase();
  const where: Record<string, unknown> = {};
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q.replace(/\D/g, '') || q } },
      { email: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
    ];
  }
  const customers = await prisma.customer.findMany({
    where: where as never,
    orderBy: [{ lastOrderAt: 'desc' }, { createdAt: 'desc' }],
    include: {
      orders: { select: { id: true, total: true, status: true, paymentStatus: true, createdAt: true } },
      _count: { select: { orders: true, notes: true } },
    },
  });

  let rows = customers.map((c) => {
    const valid = c.orders.filter((o) => o.status !== 'CANCELLED');
    const totalSpent = valid.reduce((s, o) => s + o.total, 0);
    const paidSpent = valid.filter((o) => o.paymentStatus === 'PAID').reduce((s, o) => s + o.total, 0);
    const lastOrder = c.orders.slice().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] || null;
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      city: c.city,
      firstOrderAt: c.firstOrderAt,
      lastOrderAt: c.lastOrderAt,
      createdAt: c.createdAt,
      ordersCount: c._count.orders,
      notesCount: c._count.notes,
      totalSpent,
      paidSpent,
      avgOrderValue: valid.length ? Math.round(totalSpent / valid.length) : 0,
      lastOrder,
    };
  });

  if (segment === 'vip') rows = rows.filter((r) => r.totalSpent >= 3000);
  if (segment === 'repeat') rows = rows.filter((r) => r.ordersCount > 1);
  if (segment === 'new') rows = rows.filter((r) => r.ordersCount <= 1);
  if (segment === 'at-risk') {
    const cutoff = Date.now() - 45 * 24 * 3600 * 1000;
    rows = rows.filter((r) => r.lastOrderAt && r.lastOrderAt.getTime() < cutoff);
  }
  rows.sort((a, b) => {
    if (segment === 'vip' || segment === 'repeat') return b.totalSpent - a.totalSpent;
    if (segment === 'at-risk') return (a.lastOrderAt?.getTime() || 0) - (b.lastOrderAt?.getTime() || 0);
    return (b.lastOrderAt?.getTime() || 0) - (a.lastOrderAt?.getTime() || 0);
  });

  const total = rows.length;
  const paged = rows.slice((page - 1) * pageSize, page * pageSize);
  const allSpend = rows.reduce((s, r) => s + r.totalSpent, 0);
  return NextResponse.json({
    ok: true,
    customers: paged,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      totalCustomers: total,
      repeatCustomers: rows.filter((r) => r.ordersCount > 1).length,
      totalSpend: allSpend,
      avgLifetimeValue: total ? Math.round(allSpend / total) : 0,
    },
  });
}
