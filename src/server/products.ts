import { randomBytes, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { scheduleTask } from '@/server/scheduler';
import { recordInventoryAdjustment } from '@/server/orders';

export class ProductServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function lowStockThreshold(lowStockLimit: number | null | undefined): number {
  const value = Number(lowStockLimit ?? 3);
  if (!Number.isFinite(value)) return 3;
  return Math.max(0, Math.min(999, Math.floor(value)));
}

export function makeDuplicateSlug(originalSlug: string, token: string): string {
  const cleanToken = token.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'copy';
  const suffix = `-copy-${cleanToken}`;
  const base = (originalSlug || 'product').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const maxBase = Math.max(1, 64 - suffix.length);
  return `${base.slice(0, maxBase).replace(/-+$/g, '')}${suffix}`;
}

export function duplicateSku(sku: string | null | undefined, token: string): string | null {
  if (!sku || !sku.trim()) return null;
  const cleanToken = token.replace(/[^a-z0-9]/gi, '').toUpperCase() || 'COPY';
  const suffix = `-${cleanToken}`;
  const base = sku.trim();
  const maxBase = Math.max(1, 60 - suffix.length);
  return `${base.slice(0, maxBase)}${suffix}`;
}

export function calculateBulkPrice(
  current: number,
  price: { mode: 'set' | 'increase' | 'decrease'; amount: number; percent?: boolean },
): number {
  const currentValue = Number.isFinite(current) ? Math.max(0, Math.round(current)) : 0;
  const amount = Number(price.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new ProductServiceError('قيمة السعر غير صالحة');
  if (price.mode === 'set') return Math.max(0, Math.round(amount));
  const delta = price.percent ? Math.round((currentValue * amount) / 100) : Math.round(amount);
  if (price.mode === 'increase') return Math.max(0, currentValue + delta);
  if (price.mode === 'decrease') return Math.max(0, currentValue - delta);
  throw new ProductServiceError('وضع تعديل السعر غير صالح');
}

export function buildProductPublishDedupeKey(productId: string, scheduledFor: Date | string): string {
  const date = scheduledFor instanceof Date ? scheduledFor : new Date(scheduledFor);
  if (Number.isNaN(date.getTime())) throw new ProductServiceError('تاريخ الجدولة غير صالح');
  return `product-publish:${productId}:${date.toISOString()}`;
}

function generateCopyToken() {
  return randomBytes(2).toString('hex');
}

export async function syncProductPublishTask(
  adminId: string | null,
  productId: string,
  status: string,
  scheduledFor: Date | null | undefined,
): Promise<string | null> {
  const pending = {
    type: 'PRODUCT_PUBLISH',
    targetType: 'Product',
    targetId: productId,
    status: 'SCHEDULED',
  };
  if (status !== 'SCHEDULED' || !scheduledFor) {
    await prisma.scheduledTask.updateMany({
      where: pending,
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    return null;
  }

  const runAt = scheduledFor instanceof Date ? scheduledFor : new Date(scheduledFor);
  const dedupeKey = buildProductPublishDedupeKey(productId, runAt);
  const existing = await prisma.scheduledTask.findUnique({ where: { dedupeKey } });
  if (existing) {
    if (existing.status !== 'SCHEDULED' || existing.runAt.getTime() !== runAt.getTime()) {
      await prisma.scheduledTask.update({
        where: { id: existing.id },
        data: {
          status: 'SCHEDULED',
          runAt,
          payload: { productId },
          createdById: adminId,
          cancelledAt: null,
          startedAt: null,
          completedAt: null,
          result: Prisma.JsonNull,
          lastError: null,
          attempts: 0,
        },
      });
    }
    await prisma.scheduledTask.updateMany({
      where: { ...pending, id: { not: existing.id } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    return existing.id;
  }

  await prisma.scheduledTask.updateMany({
    where: pending,
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
  const task = await scheduleTask({
    type: 'PRODUCT_PUBLISH',
    targetType: 'Product',
    targetId: productId,
    payload: { productId },
    runAt,
    dedupeKey,
    createdById: adminId,
  });
  return task.id;
}

export async function duplicateProduct(productId: string, adminId: string): Promise<{ id: string; slug: string }> {
  const source = await prisma.product.findUnique({
    where: { id: productId },
    include: { sizes: true, collections: true, drops: true, recommendations: true },
  });
  if (!source) throw new ProductServiceError('المنتج غير موجود', 404);

  let token = generateCopyToken();
  let slug = makeDuplicateSlug(source.slug, token);
  let sku = duplicateSku(source.sku, token);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const collision = await prisma.product.findFirst({
      where: {
        OR: [
          { id: slug },
          { slug },
          ...(sku ? [{ sku }] : []),
        ],
      },
      select: { id: true },
    });
    if (!collision) break;
    token = generateCopyToken();
    slug = makeDuplicateSlug(source.slug, token);
    sku = duplicateSku(source.sku, token);
    if (attempt === 7) throw new ProductServiceError('تعذّر توليد رابط مختصر فريد للنسخة', 409);
  }

  const id = randomUUID();
  const created = await prisma.product.create({
    data: {
      id,
      slug,
      name: `${source.name} (Copy)`.slice(0, 100),
      nameAr: source.nameAr,
      type: source.type,
      code: source.code,
      sizeLabel: source.sizeLabel,
      sub: source.sub,
      blurb: source.blurb,
      price: source.price,
      cost: source.cost,
      compareAtPrice: source.compareAtPrice,
      sku,
      color: source.color,
      accent: source.accent,
      badge: source.badge,
      hot: false,
      care: source.care,
      details: (source.details ?? undefined) as never,
      images: source.images,
      frames: source.frames,
      variants: source.variants,
      active: false,
      status: 'DRAFT',
      scheduledFor: null,
      publishedAt: null,
      lowStockLimit: source.lowStockLimit,
      sizes: {
        create: source.sizes.map((size) => ({
          size: size.size,
          stock: size.stock,
          sku: duplicateSku(size.sku, token),
          priceOverride: size.priceOverride,
          costOverride: size.costOverride,
          image: size.image,
          active: size.active,
        })),
      },
      collections: source.collections.length
        ? { create: source.collections.map((collection) => ({ collectionId: collection.collectionId })) }
        : undefined,
      drops: source.drops.length
        ? { create: source.drops.map((drop) => ({ dropId: drop.dropId, position: drop.position })) }
        : undefined,
    },
    select: { id: true, slug: true },
  });

  const copyRecs = source.recommendations
    .filter((rec) => rec.recommendedProductId !== id && rec.recommendedProductId !== productId)
    .slice(0, 8);
  if (copyRecs.length) {
    await prisma.productRecommendation.createMany({
      data: copyRecs.map((rec) => ({
        productId: created.id,
        recommendedProductId: rec.recommendedProductId,
        position: rec.position,
      })),
      skipDuplicates: true,
    });
  }

  await logActivity({
    adminId,
    action: 'PRODUCT_DUPLICATED',
    resourceType: 'Product',
    resourceId: created.id,
    summary: `نسخ المنتج ${source.name}`,
    metadata: { sourceProductId: productId, slug: created.slug },
  });
  return created;
}

export type BulkProductInput = {
  ids: string[];
  action: 'update' | 'price' | 'inventory';
  patch?: {
    status?: string;
    collectionIds?: string[];
    dropIds?: string[];
    lowStockLimit?: number | null;
    hot?: boolean;
  };
  price?: { mode: 'set' | 'increase' | 'decrease'; amount: number; percent?: boolean };
  inventory?: { size?: string; mode: 'set' | 'adjust'; value: number; reason?: string };
};

export async function bulkUpdateProducts(
  adminId: string,
  input: BulkProductInput,
): Promise<{ updated: number; results: Array<{ id: string; ok: boolean; error?: string }> }> {
  const ids = [...new Set((input.ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) throw new ProductServiceError('اختر منتجًا واحدًا على الأقل');
  if (ids.length > 100) throw new ProductServiceError('الحد الأقصى 100 منتج في العملية الواحدة');
  if (!['update', 'price', 'inventory'].includes(input.action)) {
    throw new ProductServiceError('نوع العملية الجماعية غير صالح');
  }
  if (input.action === 'update' && !input.patch) throw new ProductServiceError('لا توجد تعديلات للحفظ');
  if (input.action === 'price' && !input.price) throw new ProductServiceError('بيانات تعديل السعر مطلوبة');
  if (input.action === 'inventory' && !input.inventory) throw new ProductServiceError('بيانات تعديل المخزون مطلوبة');
  if (input.action === 'price') {
    calculateBulkPrice(0, input.price!);
  }
  if (input.action === 'inventory') {
    const inv = input.inventory!;
    if (!Number.isFinite(inv.value)) throw new ProductServiceError('قيمة المخزون غير صالحة');
    if (inv.mode !== 'set' && inv.mode !== 'adjust') throw new ProductServiceError('وضع المخزون غير صالح');
  }

  const results: Array<{ id: string; ok: boolean; error?: string }> = [];
  const now = new Date();

  for (const id of ids) {
    try {
      const existing = await prisma.product.findUnique({
        where: { id },
        include: { sizes: true },
      });
      if (!existing) throw new ProductServiceError('المنتج غير موجود', 404);

      if (input.action === 'update') {
        const patch = input.patch!;
        if (patch.status !== undefined && !['ACTIVE', 'DRAFT', 'ARCHIVED', 'SCHEDULED'].includes(patch.status)) {
          throw new ProductServiceError('حالة المنتج غير صالحة');
        }
        const nextStatus = patch.status ?? existing.status ?? (existing.active ? 'ACTIVE' : 'ARCHIVED');
        if (nextStatus === 'SCHEDULED' && (!existing.scheduledFor || existing.scheduledFor.getTime() <= now.getTime())) {
          throw new ProductServiceError('الجدولة تتطلب تاريخ نشر مستقبلي');
        }
        const data: Prisma.ProductUpdateInput = {};
        if (patch.status !== undefined) {
          data.status = patch.status;
          data.active = patch.status === 'ACTIVE';
          if (patch.status === 'ACTIVE' && !existing.publishedAt) data.publishedAt = now;
          if (patch.status === 'SCHEDULED') data.publishedAt = null;
        }
        if (patch.lowStockLimit !== undefined) data.lowStockLimit = patch.lowStockLimit;
        if (patch.hot !== undefined) data.hot = patch.hot;
        if (patch.collectionIds !== undefined) {
          data.collections = {
            deleteMany: {},
            create: [...new Set(patch.collectionIds)].map((collectionId) => ({ collectionId })),
          };
        }
        if (patch.dropIds !== undefined) {
          data.drops = {
            deleteMany: {},
            create: [...new Set(patch.dropIds)].map((dropId, position) => ({ dropId, position })),
          };
        }
        const updated = await prisma.$transaction(async (tx) => tx.product.update({ where: { id }, data }));
        await syncProductPublishTask(
          adminId,
          id,
          patch.status ?? updated.status,
          patch.status === 'SCHEDULED' ? existing.scheduledFor : null,
        );
      } else if (input.action === 'price') {
        const nextPrice = calculateBulkPrice(existing.price, input.price!);
        await prisma.product.update({ where: { id }, data: { price: nextPrice } });
      } else {
        const inv = input.inventory!;
        const sizeFilter = inv.size ? inv.size.trim().toUpperCase() : '';
        const targetSizes = existing.sizes.filter((s) => (sizeFilter ? s.size.toUpperCase() === sizeFilter : s.active));
        if (!targetSizes.length) throw new ProductServiceError('لا توجد مقاسات مطابقة');
        const updates = targetSizes.map((variant) => {
          const nextStock = inv.mode === 'set' ? Math.floor(inv.value) : variant.stock + Math.floor(inv.value);
          if (!Number.isFinite(nextStock) || nextStock < 0 || nextStock > 99999) {
            throw new ProductServiceError(`المخزون الناتج غير صالح للمقاس ${variant.size}`);
          }
          return { variant, nextStock };
        });
        for (const { variant, nextStock } of updates) {
          if (nextStock === variant.stock) continue;
          await recordInventoryAdjustment({
            productId: id,
            size: variant.size,
            newStock: nextStock,
            reason: 'BULK_ADJUSTMENT',
            referenceType: 'BULK_UPDATE',
            referenceId: adminId,
            note: inv.reason?.trim() || 'تعديل مخزون جماعي',
            adminId,
          });
        }
      }
      results.push({ id, ok: true });
    } catch (error) {
      results.push({
        id,
        ok: false,
        error: error instanceof Error ? error.message : 'تعذّر تنفيذ العملية',
      });
    }
  }

  const updated = results.filter((r) => r.ok).length;
  await logActivity({
    adminId,
    action: 'PRODUCTS_BULK_UPDATED',
    resourceType: 'Product',
    summary: `تحديث جماعي (${input.action}) لـ ${updated} من ${ids.length} منتج`,
    metadata: { action: input.action, ids, updated, failed: results.filter((r) => !r.ok) },
  });
  return { updated, results };
}
