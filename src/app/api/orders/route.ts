import { NextResponse } from 'next/server';
import { createOrder, OrderError } from '@/lib/orders';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const { order } = await createOrder(body);
    return NextResponse.json({
      ok: true,
      orderId: order.id,
      number: order.number,
      total: order.total,
      accessToken: order.accessToken,
    });
  } catch (e) {
    const err = e instanceof OrderError ? e : null;
    if (!err) console.error('create order failed', e);
    return NextResponse.json(
      { ok: false, error: err ? err.message : 'حدث خطأ غير متوقع — يرجى المحاولة مرة أخرى' },
      { status: err?.status || 500 }
    );
  }
}
