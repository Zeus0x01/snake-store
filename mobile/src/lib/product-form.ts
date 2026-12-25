// Pure product form validation and payload builders (testable with tsx).

export type ProductSizeInput = { size: string; stock: string; priceOverride: string };

export type ProductFormValues = {
  name: string;
  price: string;
  compareAtPrice: string;
  cost: string;
  blurb: string;
  status: string;
  lowStockLimit: string;
  image: string;
  sizes: ProductSizeInput[];
};

export type ProductFormErrors = Record<string, string>;

export function emptyProductForm(): ProductFormValues {
  return {
    name: '',
    price: '',
    compareAtPrice: '',
    cost: '',
    blurb: '',
    status: 'DRAFT',
    lowStockLimit: '',
    image: '',
    sizes: [{ size: 'M', stock: '0', priceOverride: '' }],
  };
}

function parseOptionalNumber(value: string): number | null {
  const raw = value.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function validateProductForm(values: ProductFormValues): { ok: boolean; errors: ProductFormErrors } {
  const errors: ProductFormErrors = {};
  const name = values.name.trim();
  if (name.length < 2) errors.name = 'اسم المنتج قصير جدًا (حرفان على الأقل)';
  if (name.length > 100) errors.name = 'اسم المنتج طويل جدًا';

  const price = Number(values.price);
  if (!values.price.trim() || !Number.isFinite(price) || price < 0 || !Number.isInteger(price)) {
    errors.price = 'أدخل سعرًا صحيحًا (جنيه بدون كسور)';
  }
  if (values.compareAtPrice.trim()) {
    const compare = Number(values.compareAtPrice);
    if (!Number.isFinite(compare) || compare < 0 || !Number.isInteger(compare)) errors.compareAtPrice = 'سعر المقارنة غير صالح';
  }
  if (values.cost.trim()) {
    const cost = Number(values.cost);
    if (!Number.isFinite(cost) || cost < 0) errors.cost = 'التكلفة غير صالحة';
  }
  if (values.lowStockLimit.trim()) {
    const limit = Number(values.lowStockLimit);
    if (!Number.isFinite(limit) || limit < 0 || !Number.isInteger(limit)) errors.lowStockLimit = 'حد المخزون المنخفض غير صالح';
  }
  if (!values.image.trim()) errors.image = 'أضف صورة واحدة على الأقل للمنتج';

  const seen = new Set<string>();
  if (values.sizes.length === 0) errors.sizes = 'أضف مقاسًا واحدًا على الأقل';
  values.sizes.forEach((row, index) => {
    const size = row.size.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,6}$/.test(size)) errors[`size-${index}`] = 'المقاس غير صالح (أحرف وأرقام فقط)';
    else if (seen.has(size)) errors[`size-${index}`] = 'مقاس مكرر';
    seen.add(size);
    const stock = Number(row.stock);
    if (!row.stock.trim() || !Number.isFinite(stock) || stock < 0 || !Number.isInteger(stock)) {
      errors[`stock-${index}`] = 'المخزون يجب أن يكون رقمًا صحيحًا ≥ 0';
    }
    if (row.priceOverride.trim()) {
      const override = Number(row.priceOverride);
      if (!Number.isFinite(override) || override < 0 || !Number.isInteger(override)) errors[`price-${index}`] = 'سعر المقاس غير صالح';
    }
  });

  return { ok: Object.keys(errors).length === 0, errors };
}

export function normalizeSizesInput(rows: ProductSizeInput[]) {
  return rows.map((row) => ({
    size: row.size.trim().toUpperCase(),
    stock: Math.max(0, Math.floor(Number(row.stock) || 0)),
    priceOverride: parseOptionalNumber(row.priceOverride),
  }));
}

export function buildProductCreatePayload(values: ProductFormValues) {
  const name = values.name.trim();
  const images = values.image.trim() ? [values.image.trim()] : [];
  return {
    name,
    slug: '',
    type: 'piece',
    code: '',
    sizeLabel: 'PIECE',
    sub: '',
    blurb: values.blurb.trim(),
    care: '',
    price: Math.floor(Number(values.price) || 0),
    cost: parseOptionalNumber(values.cost),
    compareAtPrice: parseOptionalNumber(values.compareAtPrice),
    status: values.status,
    active: values.status === 'ACTIVE' || values.status === 'SCHEDULED',
    variants: ['#1f1f1d'],
    images,
    sizes: normalizeSizesInput(values.sizes),
    lowStockLimit: values.lowStockLimit.trim() ? Math.floor(Number(values.lowStockLimit)) : null,
  };
}

/** PATCH payload containing only changed fields (keeps server validation strict). */
export function buildProductPatchPayload(values: ProductFormValues, original: {
  name: string;
  price: number;
  cost?: number | null;
  compareAtPrice?: number | null;
  blurb: string;
  status?: string;
  lowStockLimit?: number | null;
  image: string;
  sizes: { size: string; stock: number; priceOverride?: number | null }[];
}) {
  const payload: Record<string, unknown> = {};
  const name = values.name.trim();
  if (name !== original.name) payload.name = name;
  const price = Math.floor(Number(values.price) || 0);
  if (price !== original.price) payload.price = price;
  const cost = parseOptionalNumber(values.cost);
  if (cost !== (original.cost ?? null)) payload.cost = cost;
  const compare = parseOptionalNumber(values.compareAtPrice);
  if (compare !== (original.compareAtPrice ?? null)) payload.compareAtPrice = compare;
  const blurb = values.blurb.trim();
  if (blurb !== original.blurb) payload.blurb = blurb;
  const originalStatus = original.status || 'ACTIVE';
  if (values.status !== originalStatus) {
    payload.status = values.status;
    payload.active = values.status === 'ACTIVE' || values.status === 'SCHEDULED';
  }
  const limit = values.lowStockLimit.trim() ? Math.floor(Number(values.lowStockLimit)) : null;
  if (limit !== (original.lowStockLimit ?? null)) payload.lowStockLimit = limit;
  if (values.image.trim() && values.image.trim() !== original.image) {
    payload.image = values.image.trim();
    payload.images = [values.image.trim()];
  }
  const nextSizes = normalizeSizesInput(values.sizes);
  const changedSizes = nextSizes.some((row) => {
    const prev = original.sizes.find((s) => s.size.toUpperCase() === row.size);
    if (!prev) return true;
    return prev.stock !== row.stock || (prev.priceOverride ?? null) !== row.priceOverride;
  });
  if (changedSizes) payload.sizes = nextSizes;
  return payload;
}
