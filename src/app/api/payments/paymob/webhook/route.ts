import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { verifyPaymobHmac } from '@/lib/paymob';

export async function GET() {
  return NextResponse.json({ ok: true, service: 'paymob-webhook' });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const obj = body?.obj as Record<string, any> | undefined;
  if (!obj) return NextResponse.json({ ok: false, error: 'missing obj' }, { status: 400 });

  const hmac = new URL(request.url).searchParams.get('hmac') || body?.hmac || '';
  if (process.env.PAYMOB_HMAC_SECRET && !verifyPaymobHmac(obj, hmac)) {
    return NextResponse.json({ ok: false, error: 'bad hmac' }, { status: 401 });
  }

  const paymobId = obj.order?.id != null ? String(obj.order.id) : '';
  const merchant = obj.order?.merchant_order_id != null ? String(obj.order.merchant_order_id) : '';

  const order = await prisma.order.findFirst({
    where: {
      OR: [...(paymobId ? [{ paymentRef: paymobId }] : []), ...(merchant ? [{ number: merchant }] : [])],
    },
  });
  if (!order) return NextResponse.json({ ok: false, error: 'order not found' }, { status: 404 });

  if (obj.success === true) {
    await prisma.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'PAID', status: 'CONFIRMED', paymentRef: paymobId || order.paymentRef },
    });
  } else {
    await prisma.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'FAILED' },
    });
  }

  return NextResponse.json({ ok: true });
}
