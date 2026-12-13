import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import TrackOrderForm from '@/components/TrackOrderForm';

export const metadata = {
  title: 'تتبع الطلب — SNAKE',
  description: 'تتبّع حالة طلبك في SNAKE برقم الطلب ورقم الموبايل.',
};

export default function TrackOrderPage() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <div className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">TRACK ORDER</div>
          <h1 className="lb-title">طلبك فين؟</h1>
          <p className="lb-lead">اكتب رقم الطلب اللي جالك في رسالة التأكيد مع رقم الموبايل اللي طلبت بيه.</p>
        </div>
        <TrackOrderForm />
      </div>
          <SiteFooter />
    </div>
  );
}
