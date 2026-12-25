import type { CartLine } from './cart-client';

export const MAX_LINE_QTY = 9;

export type CartValidationInput = {
  productId: string;
  size: string;
  color?: string;
  qty: number;
};

export type CartSizeInput = {
  size: string;
  stock: number;
  active?: boolean | null;
  priceOverride?: number | null;
  image?: string | null;
};

export type ValidationProduct = {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  price: number;
  status?: string | null;
  active?: boolean | null;
  images: string[];
  frames: string[];
  variants: string[];
  sizes: CartSizeInput[];
};

export type CartValidationItem = {
  productId: string;
  size: string;
  color: string;
  ok: boolean;
  reason: string | null;
  name: string | null;
  nameAr: string | null;
  slug: string | null;
  image: string | null;
  price: number | null;
  stock: number;
  maxQty: number;
  sizeAvailable: boolean;
  priced: boolean;
};

export type CartSyncIssue = {
  key: string;
  productId: string;
  size: string;
  kind: 'qty_clamped' | 'price_updated' | 'unavailable';
  message: string;
  from?: number;
  to?: number;
};

export type CartValidationResponse = {
  ok: true;
  lines: CartValidationItem[];
  subtotal: number;
  count: number;
};

export function normalizeCartColor(color?: string | null) {
  return typeof color === 'string' ? color.trim().toLowerCase() : '';
}

export function cartLineKey(item: { productId: string; size: string; color?: string | null }) {
  return `${item.productId}|${String(item.size || '').toUpperCase()}|${normalizeCartColor(item.color)}`;
}

function emptyItem(
  input: Pick<CartValidationInput, 'productId' | 'size'> & { color?: string },
  reason: string,
  patch: Partial<CartValidationItem> = {},
): CartValidationItem {
  return {
    productId: input.productId,
    size: String(input.size || '').toUpperCase(),
    color: input.color || '',
    ok: false,
    reason,
    name: null,
    nameAr: null,
    slug: null,
    image: null,
    price: null,
    stock: 0,
    maxQty: 0,
    sizeAvailable: false,
    priced: false,
    ...patch,
  };
}

/**
 * Authoritative evaluation of one cart line against an already-loaded product.
 * Mirrors the validation rules used by `createOrder`: active/non-scheduled
 * product, drop purchasability, active size row, positive price, stock.
 */
export function evaluateCartLine(
  product: ValidationProduct | null | undefined,
  input: CartValidationInput,
  opts: { dropPurchasable?: boolean } = {},
): CartValidationItem {
  const size = String(input.size || '').trim().toUpperCase();
  const rawColor = typeof input.color === 'string' ? input.color : '';
  if (!product) return emptyItem({ ...input, size }, 'المنتج غير متاح حاليًا');
  if (product.active === false || product.status === 'SCHEDULED') {
    return emptyItem({ ...input, size, color: rawColor }, 'المنتج غير متاح حاليًا', {
      name: product.name,
      nameAr: product.nameAr,
      slug: product.slug,
    });
  }
  if (opts.dropPurchasable === false) {
    return emptyItem({ ...input, size, color: rawColor }, `${product.name} غير متاح للشراء حاليًا`, {
      name: product.name,
      nameAr: product.nameAr,
      slug: product.slug,
      sizeAvailable: true,
    });
  }
  const sizeRow = product.sizes.find((s) => s.size.toUpperCase() === size);
  if (!sizeRow || sizeRow.active === false) {
    return emptyItem({ ...input, size, color: rawColor }, `المقاس ${size} غير متاح لـ ${product.name}`, {
      name: product.name,
      nameAr: product.nameAr,
      slug: product.slug,
      sizeAvailable: false,
    });
  }

  const price = sizeRow.priceOverride ?? product.price;
  const validColor = /^#[0-9a-fA-F]{6}$/.test(rawColor.trim()) ? rawColor.trim() : '';
  const colorIndex = validColor
    ? product.variants.findIndex((v) => v.toLowerCase() === validColor.toLowerCase())
    : -1;
  const image =
    sizeRow.image || (colorIndex >= 0 && product.images[colorIndex]) || product.images[0] || product.frames[0] || null;
  const base = {
    productId: product.id,
    size: sizeRow.size.toUpperCase(),
    color: rawColor,
    name: product.name,
    nameAr: product.nameAr,
    slug: product.slug,
    image,
  };

  if (price <= 0) {
    return {
      ...base,
      ok: false,
      reason: `${product.name} — السعر غير محدد حاليًا`,
      price: null,
      stock: Math.max(0, sizeRow.stock),
      maxQty: 0,
      sizeAvailable: true,
      priced: false,
    };
  }
  if (sizeRow.stock <= 0) {
    return {
      ...base,
      ok: false,
      reason: `المقاس ${size} غير متوفر حاليًا`,
      price,
      stock: 0,
      maxQty: 0,
      sizeAvailable: false,
      priced: true,
    };
  }
  const maxQty = Math.max(1, Math.min(MAX_LINE_QTY, Math.floor(sizeRow.stock)));
  return {
    ...base,
    ok: true,
    reason: null,
    price,
    stock: Math.floor(sizeRow.stock),
    maxQty,
    sizeAvailable: true,
    priced: true,
  };
}

/**
 * Applies server validation to the locally stored cart.
 * - clamps qty to the available stock (capped at 9) and reports the adjustment
 * - refreshes price/name/slug/image snapshots and reports price moves
 * - keeps unavailable lines visible with a reason so the customer can remove them
 */
export function applyCartValidation(
  lines: CartLine[],
  results: CartValidationItem[],
): { lines: CartLine[]; issues: CartSyncIssue[]; changed: boolean } {
  const byKey = new Map<string, CartValidationItem>();
  for (const r of results) byKey.set(cartLineKey(r), r);
  const issues: CartSyncIssue[] = [];
  let changed = false;

  const nextLines = lines.map((line) => {
    const key = cartLineKey(line);
    const result = byKey.get(key);
    if (!result) {
      issues.push({
        key,
        productId: line.productId,
        size: line.size,
        kind: 'unavailable',
        message: 'المنتج غير متاح حاليًا',
      });
      return line;
    }
    if (!result.ok || result.price === null || result.price <= 0 || result.maxQty <= 0) {
      issues.push({
        key,
        productId: line.productId,
        size: line.size,
        kind: 'unavailable',
        message: result.reason || 'المنتج غير متاح حاليًا',
      });
      return line;
    }

    const next: CartLine = { ...line };
    let lineChanged = false;
    const maxQty = Math.max(1, Math.min(MAX_LINE_QTY, Math.floor(result.maxQty)));
    const nextQty = Math.max(1, Math.min(Math.max(1, Math.floor(line.qty) || 1), maxQty));
    if (nextQty !== line.qty) {
      issues.push({
        key,
        productId: line.productId,
        size: line.size,
        kind: 'qty_clamped',
        message: `تم تعديل الكمية إلى ${nextQty} حسب المخزون المتاح.`,
        from: line.qty,
        to: nextQty,
      });
      next.qty = nextQty;
      lineChanged = true;
    }
    if (result.price !== line.price) {
      issues.push({
        key,
        productId: line.productId,
        size: line.size,
        kind: 'price_updated',
        message: 'تم تحديث السعر حسب السعر الحالي في المتجر.',
      });
      next.price = result.price;
      lineChanged = true;
    }
    if (result.name && result.name !== line.name) {
      next.name = result.name;
      lineChanged = true;
    }
    if (result.nameAr && result.nameAr !== line.nameAr) {
      next.nameAr = result.nameAr;
      lineChanged = true;
    }
    if (result.slug && result.slug !== line.slug) {
      next.slug = result.slug;
      lineChanged = true;
    }
    if (result.image && result.image !== line.image) {
      next.image = result.image;
      lineChanged = true;
    }
    if (lineChanged) changed = true;
    return next;
  });

  return { lines: changed ? nextLines : lines, issues, changed };
}
