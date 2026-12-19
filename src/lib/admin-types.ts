export type AdminSize = {
  size: string;
  stock: number;
  sku?: string | null;
  priceOverride?: number | null;
  costOverride?: number | null;
  image?: string | null;
  active?: boolean;
};

export type AdminProduct = {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  price: number;
  cost?: number | null;
  compareAtPrice?: number | null;
  sku?: string | null;
  color: string;
  accent: string;
  badge: string;
  hot: boolean;
  active: boolean;
  status?: string;
  care: string;
  details?: Record<string, unknown> | null;
  lowStockLimit?: number | null;
  image: string;
  images: string[];
  variants: string[];
  sizes: AdminSize[];
  updatedAt?: string;
  collections?: { id: string; name: string }[];
};

export type AdminOrderItem = {
  id: number;
  productId: string;
  name: string;
  sku?: string | null;
  size: string;
  color: string;
  price: number;
  qty: number;
  image: string | null;
};

export type AdminOrder = {
  id: string;
  number: string;
  status: string;
  fulfillmentStatus?: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentRef: string | null;
  subtotal: number;
  shipping: number;
  total: number;
  discountAmount?: number;
  couponCode?: string | null;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  notes: string | null;
  orderSource?: string;
  shippingProvider?: string | null;
  trackingNumber?: string | null;
  shippingCost?: number | null;
  dispatchDate?: string | null;
  estimatedDelivery?: string | null;
  deliveryNotes?: string | null;
  accessToken?: string | null;
  createdAt: string;
  updatedAt: string;
  items: AdminOrderItem[];
};

export type AdminSubscriber = {
  id: string;
  email: string;
  createdAt: string;
};

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL'];

export function sortSizes<T extends { size: string }>(sizes: T[]): T[] {
  return sizes.slice().sort((a, b) => {
    const ai = SIZE_ORDER.indexOf(a.size.toUpperCase());
    const bi = SIZE_ORDER.indexOf(b.size.toUpperCase());
    if (ai === -1 && bi === -1) return a.size.localeCompare(b.size);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

function parseArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  price: number;
  cost?: { toString(): string } | number | null;
  color: string;
  accent: string;
  badge: string | null;
  hot: boolean;
  active: boolean;
  care: string;
  images: string;
  variants: string;
  sizes: {
    size: string;
    stock: number;
    sku?: string | null;
    priceOverride?: number | null;
    costOverride?: { toString(): string } | number | null;
    image?: string | null;
    active?: boolean;
  }[];
  compareAtPrice?: number | null;
  sku?: string | null;
  status?: string;
  details?: unknown;
  lowStockLimit?: number | null;
  updatedAt?: Date;
};

export function toAdminProduct(p: ProductRow): AdminProduct {
  const images = parseArray(p.images);
  const variants = parseArray(p.variants);
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    nameAr: p.nameAr,
    type: p.type,
    code: p.code,
    sizeLabel: p.sizeLabel,
    sub: p.sub,
    blurb: p.blurb,
    price: p.price,
    cost: p.cost == null ? null : Number(p.cost.toString()),
    compareAtPrice: p.compareAtPrice ?? null,
    sku: p.sku ?? null,
    color: p.color,
    accent: p.accent,
    badge: p.badge || '',
    hot: p.hot,
    active: p.active,
    status: p.status || (p.active ? 'ACTIVE' : 'ARCHIVED'),
    care: p.care,
    details: (p.details as Record<string, unknown> | null) ?? null,
    lowStockLimit: p.lowStockLimit ?? null,
    image: images[0] || '',
    images,
    variants,
    sizes: sortSizes(p.sizes).map((s) => ({
      size: s.size,
      stock: s.stock,
      sku: s.sku ?? null,
      priceOverride: s.priceOverride ?? null,
      costOverride: s.costOverride == null ? null : Number(s.costOverride.toString()),
      image: s.image ?? null,
      active: s.active ?? true,
    })),
    updatedAt: p.updatedAt ? p.updatedAt.toISOString() : undefined,
  };
}
