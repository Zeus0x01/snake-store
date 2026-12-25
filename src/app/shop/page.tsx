import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ShopList from '@/components/ShopList';
import ShopControls from '@/components/ShopControls';
import { getProducts } from '@/lib/products';
import { normalizeProductSort, normalizeSearchQuery } from '@/lib/catalog-query';
import { paymentShortEn } from '@/lib/commerce';
import { getActiveCollections, getCurrentDrop } from '@/server/cms';
import { getCommerceConfig } from '@/server/commerce';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'SHOP — SNAKE DROP 01',
  description:
    'SNAKE DROP 01 — قطع محدودة بتصميم نظيف. استعرض القطع، الألوان والمقاسات المتاحة، والتوصيل لكل مصر.',
};

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string; q?: string; sort?: string }>;
}) {
  const sp = await searchParams;
  const q = normalizeSearchQuery(sp.q);
  const sort = normalizeProductSort(sp.sort);
  const requested = String(sp.collection || '').trim();
  // The normal shop view (no collection filter) loads products in the first
  // wave. A filtered view waits for the collection list to validate the slug.
  const firstProducts = requested ? Promise.resolve(null) : getProducts({ q, sort });
  const [gate, collections, drop, commerce, loadedProducts] = await Promise.all([
    getStorefrontGate(),
    getActiveCollections(),
    getCurrentDrop(),
    getCommerceConfig(),
    firstProducts,
  ]);
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;
  const activeCollection = requested ? collections.find((c) => c.slug === requested) : null;
  const products =
    loadedProducts ??
    (await getProducts({
      collectionSlug: activeCollection ? activeCollection.slug : undefined,
      q,
      sort,
    }));

  const clearHref = activeCollection
    ? `/shop?collection=${encodeURIComponent(activeCollection.slug)}`
    : '/shop';
  const hasQuery = Boolean(q);

  return (
    <div className="st st-shop st-dark-page">
      <StoreHeader commerce={commerce} />
      <main id="main-content" className="st-wrap">
        <header className="shop-intro">
          <div className="shop-intro-meta">
            <span>{drop ? drop.name : 'DROP 01'} — CAIRO</span>
            <span>{String(products.length).padStart(2, '0')} PIECES</span>
          </div>
          <h1>{activeCollection ? activeCollection.name.toUpperCase() : 'THE COLLECTION'}</h1>
          <p lang="ar" dir="rtl">
            {hasQuery
              ? `نتائج البحث عن «${q}»${activeCollection ? ` داخل ${activeCollection.name}` : ''}.`
              : activeCollection?.description ||
                (drop?.description
                  ? drop.description
                  : 'قطع محدودة من إصدار DROP 01: هودي زيبر، طقمان كاملان، وألوان متعددة. كل قطعة معروضة بشكل مستقل بصورة وتفاصيل واضحة، والكميات محدودة.')}
          </p>
        </header>

        {collections.length > 0 && (
          <nav className="shop-collections" aria-label="المجموعات">
            <Link href="/shop" className={!activeCollection ? 'is-active' : undefined}>
              ALL
            </Link>
            {collections.map((c) => (
              <Link
                key={c.id}
                href={`/shop?collection=${encodeURIComponent(c.slug)}`}
                className={activeCollection?.id === c.id ? 'is-active' : undefined}
              >
                {c.name}
              </Link>
            ))}
          </nav>
        )}

        <ShopControls
          q={q}
          sort={sort}
          total={products.length}
          collectionSlug={activeCollection?.slug}
          clearHref={clearHref}
        />

        {products.length === 0 ? (
          <div className="st-empty">
            {hasQuery ? (
              <>
                <h2>لا توجد نتائج مطابقة</h2>
                <p>
                  لم نجد قطعة تطابق «{q}»{activeCollection ? ' في هذه المجموعة' : ''}. جرّب كلمة أخرى أو استعرض كل
                  القطع المتاحة.
                </p>
                <div className="shop-empty-actions">
                  <Link className="st-btn" href={clearHref}>
                    مسح البحث
                  </Link>
                  <Link className="st-btn st-btn--ghost" href="/shop">
                    كل المنتجات
                  </Link>
                </div>
              </>
            ) : (
              <>
                <h2>لا توجد قطع في هذه المجموعة حاليًا</h2>
                <p>استعرض كل المجموعة أو عد لاحقًا.</p>
                <Link className="st-btn" href="/shop">
                  كل المنتجات
                </Link>
              </>
            )}
          </div>
        ) : (
          <ShopList products={products} />
        )}

        <div className="shop-service">
          <span>{paymentShortEn(commerce)}</span>
          <span>24—48H DELIVERY</span>
          <span>14 DAY EXCHANGE</span>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
