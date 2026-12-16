import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ShopList from '@/components/ShopList';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'SHOP — SNAKE DROP 01',
  description:
    'SNAKE DROP 01 — أربع قطع: هوديان زيپ وطقمان كاملان. الدفع عبر InstaPay والتوصيل لكل مصر.',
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
          <h1>THE COLLECTION</h1>
          <p lang="ar" dir="rtl">
            أربع قطع من إصدار DROP 01: هودي زيب بسوستة واحدة بثلاثة ألوان (أسود، رمادي، برجندي)، هودي زيب برجندي
            بسوستتين، وطقمان كاملان. كل قطعة معروضة بشكل مستقل بصورة وتفاصيل واضحة، والكميات محدودة.
          </p>
        </header>

        <ShopList products={products} />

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
