import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CartView from '@/components/CartView';

export const metadata = { title: 'السلة — SNAKE' };

export default function CartPage() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <div className="st-wrap">
        <div className="st-section" style={{ paddingBottom: 0 }}>
          <div className="st-kicker">CART / DROP 01</div>
          <h1 className="st-h1">سلة المشتريات.</h1>
        </div>
        <CartView />
      </div>
      <SiteFooter />
    </div>
  );
}
