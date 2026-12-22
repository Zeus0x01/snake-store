import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { OrderServiceError, recordInventoryAdjustment } from '@/server/orders';
import { lowStockThreshold } from '@/server/products';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('inventory.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const productId = url.searchParams.get('productId') || '';
  const size = url.searchParams.get('size') || '';
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));
  const where: Record<string, unknown> = {};
  if (productId) where.productId = productId;
  if (size) where.size = size;

  const [movements, products] = await Promise.all([
    prisma.inventoryMovement.findMany({
      where: where as never,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        product: { select: { name: true, sku: true } },
        admin: { select: { name: true } },
      },
    }),
    prisma.product.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
      include: { sizes: { orderBy: { size: 'asc' } } },
    }),
  ]);
  const lowStockCount = products.reduce(
    (count, product) =>
      count +
      product.sizes.filter((s) => s.active && s.stock <= lowStockThreshold(product.lowStockLimit)).length,
    0,
  );
  return NextResponse.json({
    ok: true,
    movements: movements.map((m) => ({
      id: m.id,
      productId: m.productId,
      productName: m.product?.name || m.productId,
      size: m.size,
      color: m.color,
      delta: m.delta,
      previousQty: m.previousQty,
      newQty: m.newQty,
      reason: m.reason,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      note: m.note,
      adminName: m.admin?.name || 'النظام',
      createdAt: m.createdAt,
    })),
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      lowStockLimit: p.lowStockLimit,
      sizes: p.sizes.map((s) => ({
        size: s.size,
        stock: s.stock,
        sku: s.sku,
        active: s.active,
        priceOverride: s.priceOverride,
        image: s.image,
      })),
    })),
    lowStockCount,
  });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('inventory.edit');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const productId = String(body.productId || '');
  const size = String(body.size || '').toUpperCase();
  const newStock = Number(body.newStock);
  const reason = String(body.reason || 'MANUAL_CORRECTION');
  if (!productId || !size || !Number.isFinite(newStock)) {
    return NextResponse.json({ ok: false, error: 'بيانات تعديل المخزون غير مكتملة' }, { status: 400 });
  }
  try {
    const variant = await recordInventoryAdjustment({
      productId,
      size,
      newStock,
      reason,
      note: body.note ? String(body.note) : null,
      adminId: admin.id,
    });
    await logActivity({
      adminId: admin.id,
      action: 'INVENTORY_ADJUSTED',
      resourceType: 'SizeStock',
      resourceId: `${productId}:${size}`,
      summary: `تعديل مخزون ${productId} مقاس ${size}`,
      metadata: { newStock: variant.stock, reason, note: body.note || null },
    });
    return NextResponse.json({ ok: true, stock: variant.stock });
  } catch (e) {
    if (e instanceof OrderServiceError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    return NextResponse.json({ ok: false, error: 'تعذّر تعديل المخزون' }, { status: 500 });
  }
}
