import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ShopList from '@/components/ShopList';
import { getProducts } from '@/lib/products';
import { getActiveCollections, getCurrentDrop } from '@/server/cms';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'SHOP — SNAKE DROP 01',
  description:
    'SNAKE DROP 01 — أربع قطع: هودي زيپ وطقمان كاملان. الدفع عبر InstaPay والتوصيل لكل مصر.',
};

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string }>;
}) {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const { collection } = await searchParams;
  const [collections, drop] = await Promise.all([getActiveCollections(), getCurrentDrop()]);
  const requested = (collection || '').trim();
  const activeCollection = requested ? collections.find((c) => c.slug === requested) : null;
  const products = await getProducts(activeCollection ? activeCollection.slug : undefined);

  return (
    <div className="st st-shop st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
        <header className="shop-intro">
          <div className="shop-intro-meta">
            <span>{drop ? drop.name : 'DROP 01'} — CAIRO</span>
            <span>{String(products.length).padStart(2, '0')} PIECES</span>
          </div>
          <h1>{activeCollection ? activeCollection.name.toUpperCase() : 'THE COLLECTION'}</h1>
          <p lang="ar" dir="rtl">
            {activeCollection?.description ||
              (drop?.description
                ? drop.description
                : 'أربع قطع من إصدار DROP 01: هودي زيب بسوستة واحدة بثلاثة ألوان (أسود، رمادي، برجندي)، هودي زيب برجندي بسوستتين، وطقمان كاملان. كل قطعة معروضة بشكل مستقل بصورة وتفاصيل واضحة، والكميات محدودة.')}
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

        {products.length === 0 ? (
          <div className="st-empty">
            <h2>لا توجد قطع في هذه المجموعة حاليًا</h2>
            <p>استعرض كل المجموعة أو عد لاحقًا.</p>
            <Link className="st-btn" href="/shop">
              كل المنتجات
            </Link>
          </div>
        ) : (
          <ShopList products={products} />
        )}

        <div className="shop-service">
          <span>INSTAPAY</span>
          <span>24—48H DELIVERY</span>
          <span>14 DAY EXCHANGE</span>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
