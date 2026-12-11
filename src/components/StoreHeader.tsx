'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cartCount, subscribeCart } from '@/lib/cart-client';
import { getWishIds, subscribeWish } from '@/lib/wishlist-client';

const JOURNAL_PATHS = ['/journal', '/lookbook', '/campaigns'];

export default function StoreHeader() {
  const path = usePathname();
  const [count, setCount] = useState(0);
  const [wishCount, setWishCount] = useState(0);
  const [open, setOpen] = useState(false);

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

  useEffect(() => {
    setOpen(false);
  }, [path]);

  const journalActive = JOURNAL_PATHS.some((p) => path?.startsWith(p));

  return (
    <header className="st-top">
      <div className="st-wrap st-top-in">
        <Link href="/" className="st-brand" aria-label="SNAKE — الرئيسية">
          SNAKE<sup>®</sup>
        </Link>

        <nav className="st-nav st-nav-desktop" aria-label="المتجر">
          <Link href="/shop" aria-current={path === '/shop' ? 'page' : undefined}>
            SHOP
          </Link>
          <Link href="/drops" aria-current={path === '/drops' ? 'page' : undefined}>
            DROPS
          </Link>
          <Link href="/journal" aria-current={journalActive ? 'page' : undefined}>
            JOURNAL
          </Link>
          <Link href="/about" aria-current={path === '/about' ? 'page' : undefined}>
            ABOUT
          </Link>
          <Link href="/cart" aria-current={path === '/cart' ? 'page' : undefined}>
            CART
            {count > 0 && <span className="st-cart-count">{count}</span>}
          </Link>
        </nav>

        <div className="st-mobile-bar">
          <Link href="/cart" className="st-mobile-cart" aria-label="السلة">
            CART
            {count > 0 && <span className="st-cart-count">{count}</span>}
          </Link>
          <button
            type="button"
            className="st-menu-btn"
            aria-expanded={open}
            aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? '✕' : '☰'} MENU
          </button>
        </div>
      </div>

      {open && (
        <nav className="st-menu-panel" aria-label="قائمة الموقع">
          <Link href="/shop">SHOP</Link>
          <Link href="/drops">DROPS</Link>
          <Link href="/journal">JOURNAL</Link>
          <Link href="/lookbook">LOOKBOOK</Link>
          <Link href="/campaigns">CAMPAIGNS</Link>
          <Link href="/about">ABOUT</Link>
          <Link href="/wishlist">
            WISHLIST{wishCount > 0 && <span className="st-cart-count">{wishCount}</span>}
          </Link>
          <Link href="/track-order">TRACK ORDER</Link>
          <Link href="/size-guide">SIZE GUIDE</Link>
          <Link href="/cart">
            CART{count > 0 && <span className="st-cart-count">{count}</span>}
          </Link>
        </nav>
      )}
    </header>
  );
}
