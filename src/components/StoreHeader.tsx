'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cartCount, subscribeCart } from '@/lib/cart-client';

export default function StoreHeader({ overlay = false }: { overlay?: boolean }) {
  const path = usePathname();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setCount(cartCount());
    return subscribeCart((lines) => setCount(cartCount(lines)));
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  const waNum = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  const waHref =
    waNum.length >= 10
      ? `https://wa.me/${waNum}?text=${encodeURIComponent('أهلًا SNAKE، عندي استفسار')}`
      : null;
  const ig = (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim();
  const instagramHref = /^https?:\/\//.test(ig) ? ig : null;

  return (
    <header className={`st-top${overlay ? ' st-top--overlay' : ''}`}>
      <div className="st-wrap st-top-in">
        <Link href="/" className="st-brand" aria-label="SNAKE — الرئيسية">
          SNAKE<sup>®</sup>
        </Link>

        <nav className="st-nav st-nav-desktop" aria-label="Main navigation">
          <Link href="/shop" aria-current={path === '/shop' ? 'page' : undefined}>
            SHOP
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
        <nav className="st-menu-panel" aria-label="Mobile navigation">
          <Link href="/shop">SHOP</Link>
          <Link href="/about">ABOUT</Link>
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer">
              CONTACT
            </a>
          )}
          {instagramHref && (
            <a href={instagramHref} target="_blank" rel="noreferrer">
              INSTAGRAM
            </a>
          )}
        </nav>
      )}
    </header>
  );
}
