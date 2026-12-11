import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import WishlistView from '@/components/WishlistView';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'المفضلة — SNAKE' };

export default async function WishlistPage() {
  const products = await getProducts();
  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="st-section" style={{ paddingBottom: 0 }}>
          <div className="st-kicker">WISHLIST / DROP 01</div>
          <h1 className="st-h1">المفضلة.</h1>
        </div>
        <WishlistView products={products} />
      </div>
          <SiteFooter />
    </div>
  );
}
