import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ShopList from '@/components/ShopList';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'SHOP — SNAKE DROP 01',
  description: 'DROP 01 — قطعتان أوفرسايز من القاهرة. دفع عند الاستلام وتوصيل 24–48 ساعة.',
};

export default async function ShopPage() {
  const products = await getProducts();

  return (
    <div className="st st-shop st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
        <header className="shop-intro">
          <div className="shop-intro-meta">
            <span>DROP 01 — CAIRO</span>
            <span>{String(products.length).padStart(2, '0')} PIECES</span>
          </div>
          <h1>THE DROP</h1>
          <p lang="ar" dir="rtl">
            قطعتان بس. قطن تقيل، قصة واسعة، وكمية محدودة. اختار القطعة والمقاس، والباقي علينا.
          </p>
        </header>

        <ShopList products={products} />

        <div className="shop-service">
          <span>CASH ON DELIVERY</span>
          <span>24—48H DELIVERY</span>
          <span>14 DAY EXCHANGE</span>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
