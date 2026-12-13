import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';

export default function NotFound() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <div className="st-wrap">
        <div className="st-section">
          <div className="st-kicker">404 / NOT FOUND</div>
          <h1 className="st-h1">القطعة دي مش هنا.</h1>
          <p className="st-lead">
            الرابط غلط أو القطعة اتشالت. الدروب الحالي فيه قطعتين — ابدأ من الشوب.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link className="st-btn" href="/shop">
              شوف الدروب
            </Link>
            <Link className="st-btn st-btn--ghost" href="/">
              الرئيسية
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
