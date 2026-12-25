import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CartView from '@/components/CartView';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getCommerceConfig } from '@/server/commerce';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'السلة — SNAKE' };

export default async function CartPage() {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const commerce = await getCommerceConfig();

  return (
    <div className="st st-dark-page">
      <StoreHeader commerce={commerce} />
      <main id="main-content" className="st-wrap">
        <div className="st-section" style={{ paddingBottom: 0 }}>
          <div className="st-kicker">CART / DROP 01</div>
          <h1 className="st-h1">سلة المشتريات.</h1>
        </div>
        <CartView commerce={commerce} />
      </main>
      <SiteFooter />
    </div>
  );
}
