import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';

export default function NotFound() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main id="main-content" className="st-wrap">
        <div className="st-section">
          <div className="st-kicker">404 / NOT FOUND</div>
          <h1 className="st-h1">الصفحة غير موجودة.</h1>
          <p className="st-lead">
            ربما كان الرابط غير صحيح أو أن المنتج لم يعد متاحًا. يمكنك استعراض المجموعة الحالية من صفحة المتجر.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link className="st-btn" href="/shop">
              استعرض المجموعة
            </Link>
            <Link className="st-btn st-btn--ghost" href="/">
              الصفحة الرئيسية
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
