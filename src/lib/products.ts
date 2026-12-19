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

export function toPublic(p: NonNullable<DbProduct> & { sizes?: { size: string; stock: number }[] }): PublicProduct {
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
  return rows.map(toPublic);
}

export async function getProductBySlug(slug: string): Promise<PublicProduct | null> {
  const row = await prisma.product.findFirst({
    where: { slug, active: true },
    include: { sizes: true },
  });
  return row ? toPublic(row) : null;
}
