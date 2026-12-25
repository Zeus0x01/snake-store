import Home, { type HomeCollection, type HomeDrop, type HomeLookbook } from '@/components/Home';
import { getProducts } from '@/lib/products';
import { getCurrentAdmin } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import {
  getActiveCollections,
  getCurrentDrop,
  getPreviewHomeSections,
  getPublicHomeSections,
  getPublicNav,
  getPublishedLookbooks,
} from '@/server/cms';
import { getPreviewSettings, getPublicSettings } from '@/server/settings';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';
import { getCommerceConfig } from '@/server/commerce';

export const dynamic = 'force-dynamic';

function parseImages(raw: string): string[] {
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<{ preview?: string | string[] }>;
}) {
  const params = searchParams ? await searchParams : {};
  const previewParam = Array.isArray(params.preview) ? params.preview[0] : params.preview;
  const wantsPreview = previewParam === '1' || previewParam === 'true';
  // Start the gate check together with the data loads so the store-control
  // query does not sit in front of every other read.
  const gatePromise = getStorefrontGate();
  const admin = wantsPreview ? await getCurrentAdmin() : null;
  const preview = Boolean(admin && hasPermission(admin.role, 'content.view'));

  const [gate, products, sections, rawCollections, rawDrop, rawLookbooks, headerNav, footerNav, settings, commerce] =
    await Promise.all([
      gatePromise,
      getProducts(),
      preview ? getPreviewHomeSections() : getPublicHomeSections(),
      getActiveCollections(),
      getCurrentDrop(),
      getPublishedLookbooks(),
      getPublicNav('header'),
      getPublicNav('footer'),
      preview ? getPreviewSettings() : getPublicSettings(),
      getCommerceConfig(),
    ]);
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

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
        slug: rawDrop.slug,
        status: rawDrop.status,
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
      commerce={commerce}
      preview={preview}
    />
  );
}
