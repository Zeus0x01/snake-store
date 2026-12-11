'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cartCount, subscribeCart } from '@/lib/cart-client';
import { getWishIds, subscribeWish } from '@/lib/wishlist-client';

export default function StoreHeader() {
  const path = usePathname();
  const [count, setCount] = useState(0);
  const [wishCount, setWishCount] = useState(0);

  useEffect(() => {
    setCount(cartCount());
    setWishCount(getWishIds().length);
    const unsubCart = subscribeCart((lines) => setCount(cartCount(lines)));
    const unsubWish = subscribeWish((ids) => setWishCount(ids.length));
    return () => {
      unsubCart();
      unsubWish();
    };
  }, []);

  return (
    <header className="st-top">
      <div className="st-wrap st-top-in">
        <Link href="/" className="st-brand" aria-label="SNAKE — الرئيسية">
          SNAKE<sup>®</sup>
        </Link>
        <nav className="st-nav" aria-label="المتجر">
          <Link href="/shop" aria-current={path === '/shop' ? 'page' : undefined}>
            SHOP
          </Link>
          <Link
            href="/lookbook"
            className="st-nav-extra"
            aria-current={path?.startsWith('/lookbook') ? 'page' : undefined}
          >
            LOOKBOOK
          </Link>
          <Link href="/about" className="st-nav-extra" aria-current={path === '/about' ? 'page' : undefined}>
            ABOUT
          </Link>
          <Link href="/track-order" aria-current={path === '/track-order' ? 'page' : undefined}>
            TRACK
          </Link>
          <Link href="/wishlist" aria-current={path === '/wishlist' ? 'page' : undefined}>
            WISHLIST
            {wishCount > 0 && <span className="st-cart-count">{wishCount}</span>}
          </Link>
          <Link href="/cart" aria-current={path === '/cart' ? 'page' : undefined}>
            CART
            {count > 0 && <span className="st-cart-count">{count}</span>}
          </Link>
        </nav>
      </div>
    </header>
  );
}
