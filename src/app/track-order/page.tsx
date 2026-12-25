import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import TrackOrderForm from '@/components/TrackOrderForm';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'تتبع الطلب — SNAKE',
  description: 'تتبّع حالة طلبك في SNAKE بكود الطلب.',
};

export default async function TrackOrderPage() {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main id="main-content" className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">TRACK ORDER</div>
          <h1 className="lb-title">تتبّع الطلب.</h1>
          <p className="lb-lead">أدخل كود الطلب لعرض حالته وخطوات التوصيل. رقم الهاتف اختياري إذا أردت تأكيدًا إضافيًا.</p>
        </div>
        <TrackOrderForm />
      </main>
      <SiteFooter />
    </div>
  );
}
