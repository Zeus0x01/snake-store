import { after, NextResponse } from 'next/server';
import { createOrder, OrderError } from '@/lib/orders';
import { metaEnv } from '@/server/meta-api';
import { sendPurchaseConversionForOrder } from '@/server/meta-capi';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';
import { StoreUnavailableError } from '@/server/store-control';

export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`order-create:${requestIpHash(request)}`, 30, 10 * 60);
    if (!limited.allowed) return tooManyRequests(limited.resetAt);
    const body = await request.json().catch(() => null);
    const { order } = await createOrder(body);
    const forwarded = request.headers.get('x-forwarded-for') || '';
    const clientIpAddress = forwarded.split(',')[0]?.trim() || request.headers.get('x-real-ip') || null;
    const clientUserAgent = request.headers.get('user-agent') || null;
    const origin = request.headers.get('origin') || metaEnv().siteUrl;
    const eventSourceUrl = `${origin.replace(/\/+$/, '')}/checkout`;
    after(async () => {
      try {
        await sendPurchaseConversionForOrder(order.id, { clientIpAddress, clientUserAgent, eventSourceUrl });
      } catch (error) {
        console.error('Meta CAPI Purchase failed', error);
      }
    });
    return NextResponse.json({
      ok: true,
      orderId: order.id,
      number: order.number,
      total: order.total,
      accessToken: order.accessToken,
    });
  } catch (e) {
    if (e instanceof StoreUnavailableError) {
      return NextResponse.json({ ok: false, error: e.message, code: e.code }, { status: 503 });
    }
    const err = e instanceof OrderError ? e : null;
    if (!err) console.error('create order failed', e);
    return NextResponse.json(
      {
        ok: false,
        error: err ? err.message : 'حدث خطأ غير متوقع — يرجى المحاولة مرة أخرى',
        ...(err?.code ? { code: err.code } : {}),
      },
      { status: err?.status || 500 }
    );
  }
}
