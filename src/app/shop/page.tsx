import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ShopList from '@/components/ShopList';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'SHOP — SNAKE DROP 01',
  description: 'كل قطع DROP 01 — 6 قطع أوفرسايز، 450 GSM. دفع عند الاستلام وتوصيل لكل مصر.',
};

export default async function ShopPage() {
  const products = await getProducts();

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="cat-intro">
          <div className="st-kicker">DROP 01 / CAIRO — {String(products.length).padStart(2, '0')} PIECES</div>
          <h1 className="st-h1">كل القطع.</h1>
          <p className="st-lead" style={{ marginBottom: 0 }}>
            نفس ترتيب صفحة الدروب: قطعة واحدة في كل شاشة، الصورة على ناحية والبيانات على الناحية.
            اضغط على الصورة أو الاسم للتفاصيل، أو اختار مقاسك على طول.
          </p>
        </div>

        <ShopList products={products} />

        <div className="st-section">
          <p className="st-note" style={{ margin: 0 }}>
            الدفع عند الاستلام على كل القطع · توصيل 24–48 ساعة · استبدال 14 يوم.
          </p>
          <Link className="st-link" href="/" style={{ display: 'inline-block', marginTop: 14 }}>
            ← صفحة الدروب الأصلية
          </Link>
        </div>
      </div>
          <SiteFooter />
    </div>
  );
}
