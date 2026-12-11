import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = (searchParams.get('id') || '').trim();
  const phone = (searchParams.get('phone') || '').replace(/\s|-/g, '');

  if (!id || !phone) {
    return NextResponse.json({ ok: false, error: 'اكتب رقم الطلب والموبايل' }, { status: 400 });
  }

  const order = await prisma.order.findFirst({
    where: {
      phone,
      OR: [{ id }, { number: id }],
    },
    include: { items: true },
  });

  if (!order) {
    return NextResponse.json({ ok: false, error: 'مش لاقيين طلب بالبيانات دي' }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    order: {
      number: order.number,
      status: order.status,
      createdAt: order.createdAt,
      total: order.total,
      city: order.city,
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
