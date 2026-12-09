import StoreHeader from '@/components/StoreHeader';
import CartView from '@/components/CartView';

export const metadata = { title: 'السلة — SNAKE' };

export default function CartPage() {
  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="st-section" style={{ paddingBottom: 0 }}>
          <div className="st-kicker">CART / DROP 01</div>
          <h1 className="st-h1">السلة.</h1>
        </div>
        <CartView />
      </div>
    </div>
  );
}
