import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CheckoutForm from '@/components/CheckoutForm';
import { instapayEnabled } from '@/lib/instapay';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'الدفع — SNAKE' };

export default function CheckoutPage() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <div className="st-wrap">
        <CheckoutForm instapayEnabled={instapayEnabled()} />
      </div>
      <SiteFooter />
    </div>
  );
}
