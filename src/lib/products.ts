import { cache } from 'react';
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import type { PublicProduct } from './product-types';
import { normalizeProductSort, normalizeSearchQuery, searchTokens } from './catalog-query';
import {
  publicProductWithDropsSelect,
  type PublicProductRow,
} from './product-select';

function parse<T>(raw: string, fallback: T): T {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(fallback) ? ((Array.isArray(v) ? v : fallback) as T) : ((v ?? fallback) as T);
  } catch {
    return fallback;
  }
}

type PublicProductSource = PublicProductRow & {
  sizes?: { size: string; stock: number; priceOverride?: number | null; active?: boolean | null }[];
};

export function toPublic(p: PublicProductSource): PublicProduct {
  const sourceSizes = (p.sizes || []).filter((s) => s.active !== false);
  const sizes = sourceSizes.slice().sort((a, b) => {
    const order = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL'];
    const ai = order.indexOf(a.size);
    const bi = order.indexOf(b.size);
    if (ai === -1 && bi === -1) return a.size.localeCompare(b.size);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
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

export type ProductQuery = {
  collectionSlug?: string | null;
  q?: string | null;
  sort?: string | null;
};

function productOrderBy(sort: ReturnType<typeof normalizeProductSort>): Prisma.ProductOrderByWithRelationInput[] {
  if (sort === 'price-asc') return [{ price: 'asc' }, { name: 'asc' }];
  if (sort === 'price-desc') return [{ price: 'desc' }, { name: 'asc' }];
  if (sort === 'newest') return [{ createdAt: 'desc' }, { id: 'asc' }];
  return [{ hot: 'desc' }, { createdAt: 'asc' }];
}

export const getProducts = cache(async (query?: string | ProductQuery): Promise<PublicProduct[]> => {
  const opts: ProductQuery = typeof query === 'string' ? { collectionSlug: query } : query || {};
  const collectionSlug = String(opts.collectionSlug || '').trim();
  const q = normalizeSearchQuery(opts.q);
  const tokens = searchTokens(q);
  const sort = normalizeProductSort(opts.sort);

  const where: Prisma.ProductWhereInput = {
    active: true,
    status: { not: 'SCHEDULED' },
    ...(collectionSlug
      ? { collections: { some: { collection: { slug: collectionSlug, active: true } } } }
      : {}),
    ...(tokens.length
      ? {
          AND: tokens.map((token) => ({
            OR: [
              { name: { contains: token, mode: 'insensitive' as const } },
              { nameAr: { contains: token, mode: 'insensitive' as const } },
              { code: { contains: token, mode: 'insensitive' as const } },
              { sub: { contains: token, mode: 'insensitive' as const } },
              { blurb: { contains: token, mode: 'insensitive' as const } },
              { badge: { contains: token, mode: 'insensitive' as const } },
              { slug: { contains: token, mode: 'insensitive' as const } },
            ],
          })),
        }
      : {}),
  };

  const rows = await prisma.product.findMany({
    where,
    orderBy: productOrderBy(sort),
    select: publicProductWithDropsSelect,
  });
  const { getDropAccessStateForProducts } = await import('@/server/drops');
  const preloadedLinks = rows.flatMap((row) =>
    row.drops.map((link) => ({ productId: row.id, dropId: link.dropId, drop: link.drop })),
  );
  const states = await getDropAccessStateForProducts(
    rows.map((row) => row.id),
    undefined,
    preloadedLinks,
  );
  return rows
    .filter((row) => states[row.id]?.accessible !== false)
    .map((row) => ({
      ...toPublic(row),
      ...(states[row.id]?.dropIds?.length ? { dropIds: states[row.id].dropIds } : {}),
    }));
});

export const getProductBySlug = cache(async (slug: string): Promise<PublicProduct | null> => {
  const row = await prisma.product.findFirst({
    where: { slug, active: true, status: { not: 'SCHEDULED' } },
    select: publicProductWithDropsSelect,
  });
  if (!row) return null;
  const { getDropAccessStateForProducts } = await import('@/server/drops');
  const states = await getDropAccessStateForProducts(
    [row.id],
    undefined,
    row.drops.map((link) => ({ productId: row.id, dropId: link.dropId, drop: link.drop })),
  );
  if (states[row.id]?.accessible === false) return null;
  return {
    ...toPublic(row),
    ...(states[row.id]?.dropIds?.length ? { dropIds: states[row.id].dropIds } : {}),
  };
});
