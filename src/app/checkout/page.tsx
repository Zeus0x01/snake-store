import StoreHeader from '@/components/StoreHeader';
import CheckoutForm from '@/components/CheckoutForm';
import { paymobEnabled } from '@/lib/paymob';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'الدفع — SNAKE' };

export default function CheckoutPage() {
  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <CheckoutForm cardEnabled={paymobEnabled()} />
      </div>
    </div>
  );
}
