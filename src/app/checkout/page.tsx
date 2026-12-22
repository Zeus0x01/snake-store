import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CheckoutForm from '@/components/CheckoutForm';
import StoreStatusPage from '@/components/StoreStatusPage';
import { instapayEnabled } from '@/lib/instapay';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { DEFAULT_CHECKOUT, DEFAULT_GENERAL, getSetting } from '@/server/settings';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'الدفع — SNAKE' };

export default async function CheckoutPage() {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  if (!gate.checkoutAllowed) {
    return (
      <div className="st st-dark-page">
        <StoreHeader />
        <div className="st-wrap">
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
        </div>
        <SiteFooter />
      </div>
    );
  }

  const [general, checkout] = await Promise.all([
    getSetting<typeof DEFAULT_GENERAL>('general'),
    getSetting<typeof DEFAULT_CHECKOUT>('checkout'),
  ]);
  const instapayOk = Boolean(checkout.instapayEnabled) && instapayEnabled();
  const codOk = Boolean(checkout.codEnabled);

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <div className="st-wrap">
        <CheckoutForm
          instapayEnabled={instapayOk}
          codEnabled={codOk}
          shipping={{
            cairo: Number(general.defaultShippingCairo) || 60,
            other: Number(general.defaultShippingOther) || 90,
            freeOver: Number(general.freeShippingOver) || 2500,
          }}
          checkoutNote={String(checkout.checkoutNote || '')}
          shippingInfo={String(checkout.shippingInfo || '')}
        />
      </div>
      <SiteFooter />
    </div>
  );
}
