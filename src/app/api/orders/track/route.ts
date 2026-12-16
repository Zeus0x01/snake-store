import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = (searchParams.get('id') || '').trim();
  const phone = (searchParams.get('phone') || '').replace(/\s|-/g, '');

  if (!id || !phone || id.length > 80 || phone.length > 20) {
    return NextResponse.json({ ok: false, error: 'يرجى إدخال رقم الطلب ورقم الهاتف' }, { status: 400 });
  }

  const order = await prisma.order.findFirst({
    where: {
      phone,
      OR: [{ id }, { number: id }],
    },
    include: { items: true },
  });

  if (!order) {
    return NextResponse.json({ ok: false, error: 'لم نعثر على طلب بهذه البيانات' }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    order: {
      number: order.number,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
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
