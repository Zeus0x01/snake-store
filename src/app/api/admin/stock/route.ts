import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';

export async function PATCH(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false }, { status: 401 });
  const raw = await request.json().catch(() => null);
  const body = raw && typeof raw === 'object' ? (raw as { productId?: unknown; size?: unknown; stock?: unknown }) : {};
  const productId = String(body.productId || '');
  const size = String(body.size || '');
  if (body.stock === undefined || body.stock === null || body.stock === '') {
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  }
  const stock = Number(body.stock);
  if (!productId || !size || !Number.isFinite(stock) || stock < 0 || stock > 999) {
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });
  }
  const existing = await prisma.sizeStock.findUnique({
    where: { productId_size: { productId, size } },
  });
  if (!existing) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });
  const row = await prisma.sizeStock.update({
    where: { productId_size: { productId, size } },
    data: { stock: Math.floor(stock) },
  });
  return NextResponse.json({ ok: true, stock: row.stock });
}
