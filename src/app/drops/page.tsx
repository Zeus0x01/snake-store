import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { getProducts } from '@/lib/products';
import { egp } from '@/lib/money';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'DROPS — SNAKE ARCHIVE',
  description: 'أرشيف دروبات SNAKE — DROP 01 CAIRO الحالي.',
};

export default async function DropsPage() {
  const products = await getProducts();

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">DROP ARCHIVE</div>
          <h1 className="lb-title">الدروبات.</h1>
          <p className="lb-lead">كل دروب ست قطع. اللي يخلص بيخش الأرشيف هنا ومش بيرجع يتطلب تاني.</p>
        </div>

        <section className="drop-archive" data-reveal>
          <div className="drop-head">
            <span className="mono">DROP 01 — CAIRO</span>
            <span className="drop-live">متاح دلوقتي</span>
          </div>
          <h2>المدينة التقيلة</h2>
          <p>أول دروب من SNAKE: ٦ قطع أوفرسايز بوزن قطن تقيل. الدفع عند الاستلام وتوصيل لكل مصر.</p>
          <div className="more-list">
            {products.map((p, i) => (
              <Link className="more-item" href={`/product/${p.slug}`} key={p.id}>
                <span className="more-idx">{String(i + 1).padStart(2, '0')}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="more-img" src={p.images[0] || p.frames[0]} alt={p.name} loading="lazy" />
                <span className="more-info">
                  <b>{p.name}</b>
                  <em>
                    {p.nameAr} · {p.sub}
                  </em>
                </span>
                <span className="more-price">{egp(p.price)}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="drop-archive drop-archive--soon">
          <div className="drop-head">
            <span className="mono">DROP 02</span>
            <span className="drop-live">قريبًا</span>
          </div>
          <h2>لسه ما نزلش.</h2>
          <p>الدروب الجاي في الطريق. اشترك في النشرة البريدية من الصفحة الرئيسية عشان توصلك أول ما ينزل.</p>
        </section>
      </div>
          <SiteFooter />
    </div>
  );
}
