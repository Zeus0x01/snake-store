import { prisma } from '@/lib/db';
import { isDropPubliclyVisible } from '@/lib/drop-access';
import { toPublic } from '@/lib/products';
import { publicProductWithDropsSelect } from '@/lib/product-select';
import { pickRecommendations, type RecommendationSource } from '@/lib/recommendations';
import type { PublicProduct } from '@/lib/product-types';
import { getDropAccessForRequest, getDropAccessStateForProducts } from '@/server/drops';

export type ProductDiscovery = {
  curated: PublicProduct[];
  related: PublicProduct[];
  relatedKind: RecommendationSource | null;
  dropName: string | null;
  drop: { name: string; slug: string } | null;
};

const EMPTY: ProductDiscovery = {
  curated: [],
  related: [],
  relatedKind: null,
  dropName: null,
  drop: null,
};

/**
 * Resolves PDP discovery from live catalog data only:
 * admin-curated Complete the Look rows (active + accessible), then real related
 * products from the visible drop / active collection / remaining catalog.
 */
export async function getProductDiscovery(productId: string): Promise<ProductDiscovery> {
  const current = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      collections: {
        select: {
          collection: {
            select: {
              id: true,
              name: true,
              active: true,
              position: true,
              createdAt: true,
              products: { orderBy: { position: 'asc' }, select: { productId: true } },
            },
          },
        },
      },
      drops: {
        select: {
          dropId: true,
          drop: {
            select: {
              id: true,
              name: true,
              slug: true,
              number: true,
              isCurrent: true,
              status: true,
              releaseDate: true,
              earlyAccessAt: true,
              closeAt: true,
              requireAccessCode: true,
              products: { orderBy: { position: 'asc' }, select: { productId: true } },
            },
          },
        },
      },
      recommendations: {
        where: { kind: 'COMPLETE_THE_LOOK' },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { recommendedProductId: true },
      },
    },
  });
  if (!current) return EMPTY;

  const allRows = await prisma.product.findMany({
    where: { active: true, status: { not: 'SCHEDULED' } },
    orderBy: [{ hot: 'desc' }, { createdAt: 'asc' }],
    select: publicProductWithDropsSelect,
  });
  const ids = [...new Set([...allRows.map((r) => r.id), current.id])];
  const preloadedLinks = [
    ...allRows.flatMap((row) =>
      row.drops.map((link) => ({ productId: row.id, dropId: link.dropId, drop: link.drop })),
    ),
    ...current.drops.map((link) => ({ productId: current.id, dropId: link.dropId, drop: link.drop })),
  ];
  const states = await getDropAccessStateForProducts(ids, undefined, preloadedLinks);
  if (states[current.id]?.accessible === false) return EMPTY;

  const accessible = new Map<string, PublicProduct>();
  for (const row of allRows) {
    if (!row.active || row.status === 'SCHEDULED') continue;
    if (states[row.id]?.accessible === false) continue;
    accessible.set(row.id, {
      ...toPublic(row),
      ...(states[row.id]?.dropIds?.length ? { dropIds: states[row.id].dropIds } : {}),
    });
  }
  // If the current product itself wasn't returned by the list query (e.g. it
  // just became inactive), it cannot have accessible relations to recommend.
  if (states[current.id]?.accessible === false) return EMPTY;

  // Visible drops for this product, used for the primary "MORE FROM" rail and
  // the breadcrumb link. The visitor's drop-access cookie is honoured exactly
  // as on the drop landing page.
  const now = new Date();
  const grants = new Map<string, boolean>();
  for (const link of current.drops) {
    if (grants.has(link.dropId)) continue;
    grants.set(link.dropId, await getDropAccessForRequest(link.dropId));
  }
  const visibleDrops = current.drops
    .filter((link) =>
      isDropPubliclyVisible(
        {
          status: link.drop.status,
          releaseDate: link.drop.releaseDate,
          earlyAccessAt: link.drop.earlyAccessAt,
          closeAt: link.drop.closeAt,
          requireAccessCode: link.drop.requireAccessCode,
        },
        now,
        grants.get(link.dropId) || false,
      ).visible,
    )
    .sort(
      (a, b) =>
        Number(b.drop.isCurrent) - Number(a.drop.isCurrent) ||
        b.drop.number - a.drop.number ||
        a.drop.name.localeCompare(b.drop.name),
    );
  const primaryDrop = visibleDrops[0] || null;
  const dropProducts = primaryDrop
    ? primaryDrop.drop.products
        .map((link) => accessible.get(link.productId))
        .filter((p): p is PublicProduct => Boolean(p))
    : [];

  // Active collections, ordered the same way the storefront orders them.
  const activeCollections = current.collections
    .map((link) => link.collection)
    .filter((collection) => collection.active)
    .sort(
      (a, b) =>
        a.position - b.position || b.createdAt.getTime() - a.createdAt.getTime() || a.name.localeCompare(b.name),
    );
  const collectionProducts: PublicProduct[] = [];
  for (const collection of activeCollections) {
    for (const link of collection.products) {
      const product = accessible.get(link.productId);
      if (product) collectionProducts.push(product);
    }
  }

  const curatedProducts: PublicProduct[] = [];
  for (const rec of current.recommendations) {
    const product = accessible.get(rec.recommendedProductId);
    if (product) curatedProducts.push(product);
  }

  const allProducts = allRows
    .map((row) => accessible.get(row.id))
    .filter((p): p is PublicProduct => Boolean(p));

  const picked = pickRecommendations({
    currentId: current.id,
    curated: curatedProducts,
    drop: primaryDrop ? { name: primaryDrop.drop.name, products: dropProducts } : null,
    collection: collectionProducts,
    all: allProducts,
    curatedLimit: 8,
    relatedLimit: 4,
  });

  return {
    curated: picked.curated,
    related: picked.related,
    relatedKind: picked.relatedKind,
    dropName: picked.dropName,
    drop: primaryDrop ? { name: primaryDrop.drop.name, slug: primaryDrop.drop.slug } : null,
  };
}
