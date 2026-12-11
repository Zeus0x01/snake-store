import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'LOOKBOOK — SNAKE DROP 01',
  description: 'لوكبوك DROP 01 — القطع الستة في صور تحريرية. SNAKE القاهرة.',
};

export default async function LookbookPage() {
  const products = await getProducts();
  const shots = products.flatMap((p) =>
    (p.images || []).filter(Boolean).map((src, i) => ({ src, product: p, view: ['FRONT', 'BACK', 'DETAIL'][i] || 'VIEW' })),
  );

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">LOOKBOOK — DROP 01 / CAIRO</div>
          <h1 className="lb-title">اللوكبوك.</h1>
          <p className="lb-lead">
            القطع الستة في ستوري تحريري واحد. دوس على أي صورة وهتروح لصفحة القطعة على طول.
          </p>
        </div>

        <div className="lb-grid">
          {shots.map((s, i) => (
            <Link key={s.src + i} href={`/product/${s.product.slug}`} className={'lb-cell' + (i % 3 === 0 ? ' lb-cell--wide' : '')}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.src} alt={`${s.product.name} — ${s.view}`} loading={i < 4 ? 'eager' : 'lazy'} />
              <figcaption>
                <b>{s.product.name}</b>
                <span>
                  {s.view} · {s.product.code}
                </span>
              </figcaption>
            </Link>
          ))}
        </div>

        <div className="st-section">
          <Link className="st-btn" href="/shop">
            شوف كل القطع
          </Link>
        </div>
      </div>
          <SiteFooter />
    </div>
  );
}
