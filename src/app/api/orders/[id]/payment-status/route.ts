import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const token = url.searchParams.get('t') || '';

  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      accessToken: true,
      paymentStatus: true,
      status: true,
      telegramLinks: { orderBy: { updatedAt: 'desc' }, take: 1, select: { state: true } },
    },
  });

  if (!order) return NextResponse.json({ ok: false }, { status: 404 });

  const expected = order.accessToken || '';
  if (expected) {
    if (!token) return NextResponse.json({ ok: false }, { status: 404 });
    const a = Buffer.from(expected);
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
  }

  const res = NextResponse.json({
    ok: true,
    paymentStatus: order.paymentStatus,
    orderStatus: order.status,
    linkState: order.telegramLinks[0]?.state ?? null,
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}