import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';

export async function PATCH(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const productId = String(body.productId || '');
  const size = String(body.size || '');
  const stock = Math.max(0, Math.min(999, Number(body.stock)));
  if (!productId || !size || !Number.isFinite(stock)) {
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  }
  const row = await prisma.sizeStock.update({
    where: { productId_size: { productId, size } },
    data: { stock },
  });
  return NextResponse.json({ ok: true, stock: row.stock });
}
