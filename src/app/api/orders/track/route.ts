import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { trackingUrl } from '@/lib/operations';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = (searchParams.get('id') || searchParams.get('code') || '').trim();
  const phone = (searchParams.get('phone') || '').replace(/\s|-/g, '');

  if (!code || code.length > 80 || phone.length > 20) {
    return NextResponse.json({ ok: false, error: 'يرجى إدخال كود الطلب' }, { status: 400 });
  }

  const order = await prisma.order.findFirst({
    where: {
      ...(phone ? { phone } : {}),
      OR: [{ id: code }, { number: { equals: code, mode: 'insensitive' } }],
    },
    include: {
      items: true,
      events: {
        where: { visibility: 'CUSTOMER' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, type: true, fromStatus: true, toStatus: true, note: true, createdAt: true },
      },
    },
  });

  if (!order) {
    return NextResponse.json({ ok: false, error: 'لم نعثر على طلب بهذه البيانات' }, { status: 404 });
  }

  const providers = await prisma.shippingProvider.findMany({
    where: { active: true },
    select: { code: true, name: true, trackingUrlTemplate: true },
  }).catch(() => []);
  const providerName = String(order.shippingProvider || '').trim().toLowerCase();
  const matchedProvider = providerName
    ? providers.find((p) => p.code.toLowerCase() === providerName || p.name.trim().toLowerCase() === providerName) || null
    : null;
  const trackingHref = trackingUrl(matchedProvider?.trackingUrlTemplate, order.trackingNumber);

  return NextResponse.json({
    ok: true,
    order: {
      number: order.number,
      status: order.status,
      fulfillmentStatus: order.fulfillmentStatus,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      createdAt: order.createdAt,
      total: order.total,
      subtotal: order.subtotal,
      shipping: order.shipping,
      discountAmount: order.discountAmount,
      city: order.city,
      trackingNumber: order.trackingNumber,
      trackingUrl: trackingHref,
      shippingProvider: order.shippingProvider,
      estimatedDelivery: order.estimatedDelivery,
      deliveryNotes: order.deliveryNotes,
      events: order.events,
      items: order.items.map((i) => ({
        name: i.name,
        size: i.size,
        color: i.color,
        qty: i.qty,
        price: i.price,
      })),
    },
  });
}
