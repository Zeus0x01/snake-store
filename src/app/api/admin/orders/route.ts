import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';

const STATUSES = ['PLACED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

export async function PATCH(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const id = String(body.id || '');
  const status = String(body.status || '').toUpperCase();
  if (!id || !STATUSES.includes(status)) {
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  }
  const order = await prisma.order.update({ where: { id }, data: { status } });
  return NextResponse.json({ ok: true, status: order.status });
}
