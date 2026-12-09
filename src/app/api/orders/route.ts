import { NextResponse } from 'next/server';
import { createOrder, OrderError } from '@/lib/orders';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { order, paymobUrl, paymobError } = await createOrder(body);
    return NextResponse.json({
      ok: true,
      orderId: order.id,
      number: order.number,
      total: order.total,
      paymobUrl: paymobUrl || null,
      paymobError: Boolean(paymobError),
    });
  } catch (e) {
    const err = e instanceof OrderError ? e : null;
    if (!err) console.error('create order failed', e);
    return NextResponse.json(
      { ok: false, error: err ? err.message : 'حصلت مشكلة غير متوقعة — جرّب تاني' },
      { status: err?.status || 500 }
    );
  }
}
