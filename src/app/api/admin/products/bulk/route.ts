import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import {
  ProductServiceError,
  bulkUpdateProducts,
  duplicateProduct,
  type BulkProductInput,
} from '@/server/products';

export const dynamic = 'force-dynamic';

const priceSchema = z.object({
  mode: z.enum(['set', 'increase', 'decrease']),
  amount: z.number().min(0),
  percent: z.boolean().optional(),
});

const inventorySchema = z.object({
  size: z.string().trim().min(1).max(6).optional(),
  mode: z.enum(['set', 'adjust']),
  value: z.number(),
  reason: z.string().trim().max(300).optional(),
});

const patchSchema = z.object({
  status: z.enum(['ACTIVE', 'DRAFT', 'ARCHIVED', 'SCHEDULED']).optional(),
  collectionIds: z.array(z.string().trim().min(1)).max(50).optional(),
  dropIds: z.array(z.string().trim().min(1)).max(50).optional(),
  lowStockLimit: z.number().int().min(0).max(9999).nullable().optional(),
  hot: z.boolean().optional(),
});

const bulkSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(100),
  action: z.enum(['update', 'price', 'inventory']),
  patch: patchSchema.optional(),
  price: priceSchema.optional(),
  inventory: inventorySchema.optional(),
});

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('products.edit');
  if (!admin) return response;

  const limited = await rateLimit(`admin-products-bulk:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  try {
    if (body.action === 'duplicate') {
      const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
      if (!productId) return NextResponse.json({ ok: false, error: 'معرّف المنتج مطلوب' }, { status: 400 });
      const product = await duplicateProduct(productId, admin.id);
      return NextResponse.json({ ok: true, product }, { status: 201 });
    }

    if (body.action === 'bulk_update') {
      const source = (body.input && typeof body.input === 'object' ? body.input : body) as Record<string, unknown>;
      const candidate = {
        ids: source.ids,
        action:
          source.action && source.action !== 'bulk_update'
            ? source.action
            : source.updateAction ?? source.operation,
        patch: source.patch,
        price: source.price,
        inventory: source.inventory,
      };
      const parsed = bulkSchema.safeParse(candidate);
      if (!parsed.success) {
        return NextResponse.json({ ok: false, error: 'بيانات التحديث الجماعي غير صالحة' }, { status: 400 });
      }
      const result = await bulkUpdateProducts(admin.id, parsed.data as BulkProductInput);
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ ok: false, error: 'نوع العملية غير صالح' }, { status: 400 });
  } catch (error) {
    if (error instanceof ProductServiceError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error('admin products bulk failed', error);
    return NextResponse.json({ ok: false, error: 'تعذّر تنفيذ العملية — حاول مرة أخرى' }, { status: 500 });
  }
}
