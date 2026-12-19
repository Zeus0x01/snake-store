import Home, { type HomeCollection, type HomeDrop, type HomeLookbook } from '@/components/Home';
import { getProducts } from '@/lib/products';
import { getActiveCollections, getCurrentDrop, getPublicHomeSections, getPublicNav, getPublishedLookbooks } from '@/server/cms';
import { getPublicSettings } from '@/server/settings';

export const dynamic = 'force-dynamic';

function parseImages(raw: string): string[] {
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export default async function HomePage() {
  const [products, sections, rawCollections, rawDrop, rawLookbooks, headerNav, footerNav, settings] = await Promise.all([
    getProducts(),
    getPublicHomeSections(),
    getActiveCollections(),
    getCurrentDrop(),
    getPublishedLookbooks(),
    getPublicNav('header'),
    getPublicNav('footer'),
    getPublicSettings(),
  ]);

  const collections: HomeCollection[] = rawCollections
    .map((c) => {
      const active = c.products.filter((cp) => cp.product && cp.product.active);
      const firstImage = active.length ? parseImages(active[0].product.images)[0] || null : null;
      return {
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        count: active.length,
        image: firstImage,
      };
    })
    .filter((c) => c.count > 0);

  const drop: HomeDrop | null = rawDrop
    ? {
        name: rawDrop.name,
        number: rawDrop.number,
        description: rawDrop.description,
        releaseDate: rawDrop.releaseDate ? rawDrop.releaseDate.toISOString() : null,
        productIds: rawDrop.products.map((p) => p.productId),
      }
    : null;

  const lookbooks: HomeLookbook[] = rawLookbooks.map((lb) => ({
    id: lb.id,
    title: lb.title,
    slug: lb.slug,
    images: lb.images
      .map((im) => ({ url: im.media?.url || im.imageUrl || '', caption: im.caption }))
      .filter((im) => Boolean(im.url)),
  })).filter((lb) => lb.images.length > 0);

  return (
    <Home
      products={products}
      sections={sections}
      collections={collections}
      drop={drop}
      lookbooks={lookbooks}
      headerNav={headerNav}
      footerNav={footerNav.map((n) => ({ label: n.label, href: n.href }))}
      settings={settings}
    />
  );
}
