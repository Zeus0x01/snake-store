import { prisma } from './db';
import type { PublicProduct } from './product-types';

function parse<T>(raw: string, fallback: T): T {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(fallback) ? ((Array.isArray(v) ? v : fallback) as T) : ((v ?? fallback) as T);
  } catch {
    return fallback;
  }
}

type DbProduct = Awaited<ReturnType<typeof prisma.product.findFirst>>;

export function toPublic(
  p: NonNullable<DbProduct> & { sizes?: { size: string; stock: number; priceOverride?: number | null }[] },
): PublicProduct {
  const sizes = (p.sizes || []).slice().sort((a, b) => {
    const order = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
    return order.indexOf(a.size) - order.indexOf(b.size);
  });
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
    care: p.care,
    images: parse<string[]>(p.images, []),
    frames: parse<string[]>(p.frames, []),
    variants: parse<string[]>(p.variants, []),
    sizes: sizes.map((s) => s.size),
    stock: Object.fromEntries(sizes.map((s) => [s.size, s.stock])),
    sizePrices: Object.fromEntries(sizes.map((s) => [s.size, s.priceOverride ?? p.price])),
    priceOverrides: Object.fromEntries(sizes.map((s) => [s.size, s.priceOverride ?? null])),
    soldOut: sizes.length > 0 && sizes.every((s) => s.stock <= 0),
    effectivePrice: sizes.length ? Math.min(...sizes.map((s) => s.priceOverride ?? p.price)) : p.price,
  };
}

export async function getProducts(collectionSlug?: string): Promise<PublicProduct[]> {
  const rows = await prisma.product.findMany({
    where: {
      active: true,
      ...(collectionSlug
        ? { collections: { some: { collection: { slug: collectionSlug, active: true } } } }
        : {}),
    },
    orderBy: [{ hot: 'desc' }, { createdAt: 'asc' }],
    include: { sizes: true },
  });
  const { getDropAccessStateForProducts } = await import('@/server/drops');
  const states = await getDropAccessStateForProducts(rows.map((row) => row.id));
  return rows
    .filter((row) => states[row.id]?.accessible !== false)
    .map((row) => ({
      ...toPublic(row),
      ...(states[row.id]?.dropIds?.length ? { dropIds: states[row.id].dropIds } : {}),
    }));
}

export async function getProductBySlug(slug: string): Promise<PublicProduct | null> {
  const row = await prisma.product.findFirst({
    where: { slug, active: true },
    include: { sizes: true },
  });
  if (!row) return null;
  const { getDropAccessStateForProducts } = await import('@/server/drops');
  const states = await getDropAccessStateForProducts([row.id]);
  if (states[row.id]?.accessible === false) return null;
  return {
    ...toPublic(row),
    ...(states[row.id]?.dropIds?.length ? { dropIds: states[row.id].dropIds } : {}),
  };
}
