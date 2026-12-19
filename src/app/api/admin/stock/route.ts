import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { OrderServiceError, recordInventoryAdjustment } from '@/server/orders';

export const dynamic = 'force-dynamic';

const ALLOWED_REASONS = ['MANUAL_CORRECTION', 'RESTOCK', 'STOCKTAKE', 'DAMAGED'];

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('inventory.edit');
  if (!admin) return response;

  const limited = await rateLimit(`inventory:${admin.id}`, 120, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const productId = String(body.productId || '').trim();
  const size = String(body.size || '').trim();
  const stockRaw = body.stock;
  if (stockRaw === undefined || stockRaw === null || stockRaw === '') {
    return NextResponse.json({ ok: false, error: 'قيمة المخزون مطلوبة' }, { status: 400 });
  }
  const stock = Number(stockRaw);
  if (
    !productId ||
    !size ||
    productId.length > 80 ||
    size.length > 12 ||
    !Number.isInteger(stock) ||
    stock < 0 ||
    stock > 99999
  ) {
    return NextResponse.json({ ok: false, error: 'بيانات المخزون غير صالحة' }, { status: 400 });
  }
  const requestedReason = String(body.reason || 'MANUAL_CORRECTION').toUpperCase();
  const reason = ALLOWED_REASONS.includes(requestedReason) ? requestedReason : 'MANUAL_CORRECTION';
  const note = String(body.note || '').trim().slice(0, 300) || null;

  try {
    const updated = await recordInventoryAdjustment({
      productId,
      size,
      newStock: stock,
      reason,
      note,
      adminId: admin.id,
    });
    await logActivity({
      adminId: admin.id,
      action: 'INVENTORY_ADJUSTED',
      resourceType: 'SizeStock',
      resourceId: String(updated.id),
      summary: `تعديل مخزون ${productId} مقاس ${size} إلى ${stock}`,
      metadata: { productId, size, newStock: stock, reason },
    });
    return NextResponse.json({ ok: true, productId, size, stock: updated.stock });
  } catch (e) {
    if (e instanceof OrderServiceError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    }
    console.error('legacy stock update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث المخزون' }, { status: 500 });
  }
}
