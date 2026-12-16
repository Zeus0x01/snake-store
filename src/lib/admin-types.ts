export type AdminSize = { size: string; stock: number };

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
  color: string;
  accent: string;
  badge: string;
  hot: boolean;
  active: boolean;
  care: string;
  image: string;
  images: string[];
  variants: string[];
  sizes: AdminSize[];
};

export type AdminOrderItem = {
  id: number;
  productId: string;
  name: string;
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
  paymentMethod: string;
  paymentStatus: string;
  paymentRef: string | null;
  subtotal: number;
  shipping: number;
  total: number;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  notes: string | null;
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
  color: string;
  accent: string;
  badge: string | null;
  hot: boolean;
  active: boolean;
  care: string;
  images: string;
  variants: string;
  sizes: { size: string; stock: number }[];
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
    color: p.color,
    accent: p.accent,
    badge: p.badge || '',
    hot: p.hot,
    active: p.active,
    care: p.care,
    image: images[0] || '',
    images,
    variants,
    sizes: sortSizes(p.sizes).map((s) => ({ size: s.size, stock: s.stock })),
  };
}
