import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'CAMPAIGNS — SNAKE',
  description: 'حملات ودروبات SNAKE — DROP 01 CAIRO.',
};

export default async function CampaignsPage() {
  const products = await getProducts();
  const cover = products[0]?.images[0] || '/img/viper-hero.webp';

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">CAMPAIGNS — EDITORIAL</div>
          <h1 className="lb-title">الحملات.</h1>
        </div>

        <article className="camp-feature" data-reveal>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt="حملة DROP 01 — القاهرة" />
          <div className="camp-body">
            <span className="mono">DROP 01 — CAIRO</span>
            <h2>المدينة التقيلة.</h2>
            <p>
              أول حملة لـSNAKE: ست قطع، قطن تقيل، وقصة أوفرسايز من شوارع القاهرة. مفيش لوجو كبير — القطعة
              نفسها هي العلامة.
            </p>
            <div className="camp-links">
              <Link className="st-btn" href="/lookbook">
                شوف اللوكبوك
              </Link>
              <Link className="st-btn st-btn--ghost" href="/drops">
                أرشيف الدروبات
              </Link>
            </div>
          </div>
        </article>

        <div className="st-section">
          <p className="st-note">الحملات الجاية هتظهر هنا مع كل دروب جديد.</p>
        </div>
      </div>
    </div>
  );
}
