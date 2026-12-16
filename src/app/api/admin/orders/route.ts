import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';

const STATUSES = ['AWAITING_PAYMENT', 'PLACED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const PAYMENT_STATUSES = ['UNPAID', 'PAID', 'FAILED', 'REFUNDED'];

export async function PATCH(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false }, { status: 401 });
  const raw = await request.json().catch(() => null);
  const body = raw && typeof raw === 'object' ? (raw as { id?: unknown; status?: unknown; paymentStatus?: unknown }) : {};
  const id = String(body.id || '');
  const status = body.status === undefined ? undefined : String(body.status || '').toUpperCase();
  const paymentStatus =
    body.paymentStatus === undefined ? undefined : String(body.paymentStatus || '').toUpperCase();

  if (!id || (status === undefined && paymentStatus === undefined)) {
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  }
  if (status !== undefined && !STATUSES.includes(status)) {
    return NextResponse.json({ ok: false, error: 'invalid status' }, { status: 400 });
  }
  if (paymentStatus !== undefined && !PAYMENT_STATUSES.includes(paymentStatus)) {
    return NextResponse.json({ ok: false, error: 'invalid payment status' }, { status: 400 });
  }

  const current = await prisma.order.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });

  const data: { status?: string; paymentStatus?: string } = {};
  if (status !== undefined) data.status = status;
  if (paymentStatus !== undefined) {
    data.paymentStatus = paymentStatus;
    // Manual InstaPay verification is what confirms the order. Clicking the
    // payment link alone never changes the order status.
    if (
      paymentStatus === 'PAID' &&
      status === undefined &&
      ['AWAITING_PAYMENT', 'PLACED'].includes(current.status)
    ) {
      data.status = 'CONFIRMED';
    }
  }

  const order = await prisma.order.update({ where: { id }, data });
  return NextResponse.json({
    ok: true,
    status: order.status,
    paymentStatus: order.paymentStatus,
  });
}

export async function DELETE(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  const url = new URL(request.url);
  let id = url.searchParams.get('id') || '';
  if (!id) {
    const raw = await request.json().catch(() => null);
    id = raw && typeof raw === 'object' ? String((raw as { id?: unknown }).id || '') : '';
  }
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الطلب مطلوب' }, { status: 400 });

  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });

  try {
    await prisma.$transaction(async (tx) => {
      for (const item of order.items) {
        await tx.sizeStock.updateMany({
          where: { productId: item.productId, size: item.size },
          data: { stock: { increment: item.qty } },
        });
      }
      await tx.order.delete({ where: { id } });
    });
    return NextResponse.json({ ok: true, deleted: true });
  } catch (e) {
    console.error('admin order delete failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حذف الطلب — حاول مرة أخرى' }, { status: 500 });
  }
}
