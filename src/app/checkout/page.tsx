import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CheckoutForm from '@/components/CheckoutForm';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getCommerceConfig } from '@/server/commerce';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'الدفع — SNAKE' };

export default async function CheckoutPage() {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const commerce = await getCommerceConfig();

  if (!gate.checkoutAllowed) {
    return (
      <div className="st st-dark-page">
        <StoreHeader commerce={commerce} />
        <main id="main-content" className="st-wrap">
          <div className="st-empty">
            <h2>الطلبات متوقفة حاليًا</h2>
            <p>لا يمكن إتمام الطلب الآن. يمكنك تصفّح المجموعة وحفظ منتجاتك في السلة، وسنفتح الطلبات قريبًا.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Link className="st-btn" href="/shop">
                استعرض المجموعة
              </Link>
              <Link className="st-btn st-btn--ghost" href="/cart">
                العودة إلى السلة
              </Link>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="st st-dark-page">
      <StoreHeader commerce={commerce} />
      <main id="main-content" className="st-wrap">
        <CheckoutForm
          instapayEnabled={commerce.instapayEnabled}
          codEnabled={commerce.codEnabled}
          shipping={commerce.shipping}
          checkoutNote={commerce.checkoutNote}
          shippingInfo={commerce.shippingInfo}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
