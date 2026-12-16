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
          <h1 className="lb-title">تتبّع الطلب.</h1>
          <p className="lb-lead">أدخل رقم الطلب ورقم الهاتف المستخدم عند الطلب لعرض حالة الطلب وتفاصيله.</p>
        </div>
        <TrackOrderForm />
      </div>
      <SiteFooter />
    </div>
  );
}
