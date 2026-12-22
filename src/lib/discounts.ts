import type { PrismaClient, Prisma } from '@prisma/client';

export type DiscountType = 'PERCENT' | 'FIXED' | 'FREE_SHIPPING' | 'BXGY' | 'FIRST_ORDER';

export type DiscountContext = {
  items: Array<{ productId: string; size: string; qty: number; price: number }>;
  subtotal: number;
  shipping: number;
  customerId?: string | null;
  phone?: string | null;
  isFirstOrder?: boolean;
  dropId?: string | null;
  now?: Date;
};

export type DiscountWithRelations = {
  id: string;
  code?: string;
  type: string;
  value: number;
  minOrderValue?: number | null;
  maxDiscount?: number | null;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  startsAt?: Date | string | null;
  expiresAt?: Date | string | null;
  active?: boolean;
  automatic?: boolean;
  buyQuantity?: number | null;
  getQuantity?: number | null;
  dropId?: string | null;
  products?: Array<{ productId: string }>;
  collections?: Array<{ collectionId: string }>;
  collectionProductIds?: string[];
  dropProductIds?: string[];
  customers?: Array<{ customerId: string }>;
};

export type DiscountLike = DiscountWithRelations;

const DISCOUNT_TYPES: DiscountType[] = ['PERCENT', 'FIXED', 'FREE_SHIPPING', 'BXGY', 'FIRST_ORDER'];

function maxCap(discount: DiscountWithRelations) {
  return discount.maxDiscount && discount.maxDiscount > 0 ? discount.maxDiscount : Number.POSITIVE_INFINITY;
}

function hasCustomerScope(discount: DiscountWithRelations) {
  return Boolean(discount.customers && discount.customers.length > 0);
}

function hasProductScope(discount: DiscountWithRelations) {
  return Boolean(
    (discount.products && discount.products.length > 0) ||
      (discount.collections && discount.collections.length > 0) ||
      discount.dropId,
  );
}

function scopedProductIds(discount: DiscountWithRelations) {
  if (!hasProductScope(discount)) return null;
  const ids = new Set<string>();
  for (const p of discount.products || []) ids.add(p.productId);
  for (const id of discount.collectionProductIds || []) ids.add(id);
  if (discount.dropId) {
    for (const id of discount.dropProductIds || []) ids.add(id);
  }
  return ids;
}

/** Legacy helper retained for PERCENT/FIXED callers. */
export function discountValue(discount: DiscountLike, eligibleSubtotal: number): number {
  if (eligibleSubtotal <= 0) return 0;
  let amount = 0;
  if (discount.type === 'PERCENT') {
    amount = Math.round((eligibleSubtotal * discount.value) / 100);
  } else if (discount.type === 'FIXED') {
    amount = Math.round(discount.value);
  }
  if (discount.maxDiscount && discount.maxDiscount > 0) {
    amount = Math.min(amount, discount.maxDiscount);
  }
  return Math.max(0, Math.min(amount, eligibleSubtotal));
}

export function discountEligibility(
  discount: DiscountLike,
  context: DiscountContext,
): { ok: boolean; reason?: string } {
  const now = context.now ?? new Date();
  if (discount.active === false) return { ok: false, reason: 'الكوبون غير فعّال حاليًا' };
  if (discount.startsAt && new Date(discount.startsAt).getTime() > now.getTime()) {
    return { ok: false, reason: 'الكوبون لم يبدأ بعد' };
  }
  if (discount.expiresAt && new Date(discount.expiresAt).getTime() < now.getTime()) {
    return { ok: false, reason: 'انتهت صلاحية الكوبون' };
  }
  if (!DISCOUNT_TYPES.includes(discount.type as DiscountType)) {
    return { ok: false, reason: 'نوع الكوبون غير صالح' };
  }
  if (discount.minOrderValue && context.subtotal < discount.minOrderValue) {
    return { ok: false, reason: `الحد الأدنى للكوبون ${discount.minOrderValue} EGP` };
  }
  if (hasCustomerScope(discount)) {
    const customerId = context.customerId || null;
    if (!customerId || !discount.customers!.some((c) => c.customerId === customerId)) {
      return { ok: false, reason: 'هذا الكوبون مخصص لعملاء محددين' };
    }
  }
  if (discount.dropId && context.dropId && context.dropId !== discount.dropId) {
    return { ok: false, reason: 'هذا الكوبون مخصص لدروب آخر' };
  }
  if (discount.type === 'PERCENT' && (discount.value <= 0 || discount.value > 100)) {
    return { ok: false, reason: 'نسبة الخصم غير صالحة' };
  }
  if (discount.type === 'FIXED' && discount.value <= 0) {
    return { ok: false, reason: 'قيمة الخصم غير صالحة' };
  }
  if (discount.type === 'FIRST_ORDER') {
    if (discount.value <= 0 || discount.value > 100) {
      return { ok: false, reason: 'نسبة خصم الطلب الأول غير صالحة' };
    }
    if (context.isFirstOrder !== true) {
      return { ok: false, reason: 'هذا الخصم متاح للطلب الأول فقط' };
    }
  }
  if (discount.type === 'BXGY') {
    const buy = Math.floor(Number(discount.buyQuantity) || 0);
    const get = Math.floor(Number(discount.getQuantity) || 0);
    if (buy < 1 || get < 1) {
      return { ok: false, reason: 'إعدادات عرض اشترِ واحصل غير صالحة' };
    }
  }
  return { ok: true };
}

export function calculateDiscount(input: {
  discount: DiscountWithRelations;
  context: DiscountContext;
}): { applicable: boolean; discountAmount: number; shippingDiscount: number; reason?: string } {
  const { discount, context } = input;
  const eligibility = discountEligibility(discount, context);
  if (!eligibility.ok) {
    return { applicable: false, discountAmount: 0, shippingDiscount: 0, reason: eligibility.reason };
  }

  const scope = scopedProductIds(discount);
  const eligibleItems = context.items.filter((item) => {
    if (!Number.isFinite(item.qty) || item.qty <= 0) return false;
    if (!Number.isFinite(item.price) || item.price < 0) return false;
    return !scope || scope.has(item.productId);
  });
  if (!eligibleItems.length) {
    return { applicable: false, discountAmount: 0, shippingDiscount: 0, reason: 'الكوبون لا ينطبق على المنتجات المختارة' };
  }

  const eligibleSubtotal = eligibleItems.reduce((sum, item) => sum + item.price * item.qty, 0);
  if (eligibleSubtotal <= 0) {
    return { applicable: false, discountAmount: 0, shippingDiscount: 0, reason: 'قيمة المنتجات المؤهلة غير صالحة' };
  }
  const cap = maxCap(discount);
  let discountAmount = 0;
  let shippingDiscount = 0;

  if (discount.type === 'PERCENT' || discount.type === 'FIRST_ORDER') {
    discountAmount = Math.round((eligibleSubtotal * discount.value) / 100);
    if (Number.isFinite(cap)) discountAmount = Math.min(discountAmount, cap);
  } else if (discount.type === 'FIXED') {
    discountAmount = Math.round(discount.value);
    if (Number.isFinite(cap)) discountAmount = Math.min(discountAmount, cap);
  } else if (discount.type === 'FREE_SHIPPING') {
    const shipping = Math.max(0, Math.round(Number(context.shipping) || 0));
    shippingDiscount = Number.isFinite(cap) ? Math.min(shipping, cap) : shipping;
    if (shippingDiscount <= 0) {
      return { applicable: false, discountAmount: 0, shippingDiscount: 0, reason: 'لا توجد قيمة شحن لخصمها' };
    }
  } else if (discount.type === 'BXGY') {
    const buy = Math.floor(Number(discount.buyQuantity) || 0);
    const get = Math.floor(Number(discount.getQuantity) || 0);
    if (buy < 1 || get < 1) {
      return { applicable: false, discountAmount: 0, shippingDiscount: 0, reason: 'إعدادات عرض اشترِ واحصل غير صالحة' };
    }
    const unitPrices: number[] = [];
    for (const item of eligibleItems) {
      const qty = Math.floor(item.qty);
      for (let i = 0; i < qty; i += 1) unitPrices.push(item.price);
    }
    const groups = Math.floor(unitPrices.length / (buy + get));
    if (groups < 1) {
      return {
        applicable: false,
        discountAmount: 0,
        shippingDiscount: 0,
        reason: `أضف ${buy + get - unitPrices.length} قطعة إضافية على الأقل لتفعيل العرض`,
      };
    }
    const freeUnits = groups * get;
    unitPrices.sort((a, b) => a - b);
    const freeValue = unitPrices.slice(0, freeUnits).reduce((sum, price) => sum + price, 0);
    discountAmount = Math.round(freeValue);
    if (Number.isFinite(cap)) discountAmount = Math.min(discountAmount, cap);
  }

  discountAmount = Math.max(0, Math.min(discountAmount, eligibleSubtotal));
  shippingDiscount = Math.max(0, Math.min(shippingDiscount, Math.max(0, Math.round(context.shipping))));
  if (discountAmount <= 0 && shippingDiscount <= 0) {
    return { applicable: false, discountAmount: 0, shippingDiscount: 0, reason: 'الكوبون لا يمنح أي خصم على السلة الحالية' };
  }
  return { applicable: true, discountAmount, shippingDiscount };
}

type RawDiscountWithDrop = DiscountWithRelations & {
  drop?: { id?: string; products?: Array<{ productId: string }> } | null;
};

/**
 * Enrich discounts with collection and drop product ids so the pure calculator
 * can compute scoped eligible subtotals without doing DB work.
 */
export async function hydrateDiscountScopes<T extends RawDiscountWithDrop>(
  discounts: T[],
  prismaClient?: PrismaClient,
): Promise<Array<T & DiscountWithRelations>> {
  const client = prismaClient ?? (await import('@/lib/db')).prisma;
  const collectionIds = [...new Set(discounts.flatMap((d) => (d.collections || []).map((c) => c.collectionId)))];
  const dropIds = [
    ...new Set(
      discounts
        .filter((d) => d.dropId && !d.drop?.products)
        .map((d) => d.dropId!)
        .filter(Boolean),
    ),
  ];

  const [collectionRows, dropRows] = await Promise.all([
    collectionIds.length
      ? client.collectionProduct.findMany({
          where: { collectionId: { in: collectionIds } },
          select: { collectionId: true, productId: true },
        })
      : Promise.resolve([] as Array<{ collectionId: string; productId: string }>),
    dropIds.length
      ? client.dropProduct.findMany({
          where: { dropId: { in: dropIds } },
          select: { dropId: true, productId: true },
        })
      : Promise.resolve([] as Array<{ dropId: string; productId: string }>),
  ]);

  const collectionMap = new Map<string, string[]>();
  for (const row of collectionRows) {
    const list = collectionMap.get(row.collectionId) || [];
    list.push(row.productId);
    collectionMap.set(row.collectionId, list);
  }
  const dropMap = new Map<string, string[]>();
  for (const row of dropRows) {
    const list = dropMap.get(row.dropId) || [];
    list.push(row.productId);
    dropMap.set(row.dropId, list);
  }

  return discounts.map((d) => {
    const collectionProductIds = [
      ...new Set((d.collections || []).flatMap((c) => collectionMap.get(c.collectionId) || [])),
    ];
    const dropProductIds = d.drop?.products
      ? d.drop.products.map((p) => p.productId)
      : d.dropId
        ? dropMap.get(d.dropId) || []
        : [];
    return { ...d, collectionProductIds, dropProductIds };
  });
}

/**
 * Query active automatic discounts and return the deterministic best applicable
 * one: highest total calculated benefit, then lowest id.
 */
export async function resolveBestAutomaticDiscount(
  context: DiscountContext,
  prismaClient?: PrismaClient,
): Promise<DiscountWithRelations | null> {
  const client = prismaClient ?? (await import('@/lib/db')).prisma;
  const now = context.now ?? new Date();
  const rows = await client.discount.findMany({
    where: {
      automatic: true,
      active: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
      ],
    },
    include: {
      products: { select: { productId: true } },
      collections: { select: { collectionId: true } },
      customers: { select: { customerId: true } },
      drop: { include: { products: { select: { productId: true } } } },
    },
  });
  const hydrated = await hydrateDiscountScopes(rows, client);
  let best: { discount: DiscountWithRelations; benefit: number } | null = null;
  for (const discount of hydrated) {
    const result = calculateDiscount({ discount, context });
    if (!result.applicable) continue;
    const benefit = result.discountAmount + result.shippingDiscount;
    if (benefit <= 0) continue;
    if (
      !best ||
      benefit > best.benefit ||
      (benefit === best.benefit && String(discount.id) < String(best.discount.id))
    ) {
      best = { discount, benefit };
    }
  }
  return best?.discount ?? null;
}

/** Delete a discount redemption when an order is cancelled (idempotent). */
export async function releaseDiscountRedemption(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  await tx.discountRedemption.deleteMany({ where: { orderId } });
}
