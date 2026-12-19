import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CheckoutForm from '@/components/CheckoutForm';
import { instapayEnabled } from '@/lib/instapay';
import { DEFAULT_CHECKOUT, DEFAULT_GENERAL, getSetting } from '@/server/settings';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'الدفع — SNAKE' };

export default async function CheckoutPage() {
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
