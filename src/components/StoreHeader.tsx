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

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onResize = () => {
      if (window.matchMedia('(min-width: 900px)').matches) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const close = () => setOpen(false);

  const waNum = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  const waHref =
    waNum.length >= 10
      ? `https://wa.me/${waNum}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`
      : null;
  const ig = (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim();
  const instagramHref = /^https?:\/\//.test(ig) ? ig : null;

  return (
    <header className={`st-top${overlay ? ' st-top--overlay' : ''}${open ? ' st-top--menu-open' : ''}`}>
      <div className="st-wrap st-top-in">
        <Link href="/" className="st-brand" aria-label="SNAKE — الرئيسية" onClick={close}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="st-brand-img" src="/img/brand/snake-logo-white-mark.png" alt="SNAKE" width={1200} height={582} />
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
          <Link href="/cart" className="st-mobile-cart" aria-label="السلة" onClick={close}>
            <span>CART</span>
            {count > 0 && <span className="st-cart-count">{count}</span>}
          </Link>
          <button
            type="button"
            className="st-menu-btn"
            aria-expanded={open}
            aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="st-menu-icon" aria-hidden="true">
              <i />
              <i />
            </span>
            <span>{open ? 'CLOSE' : 'MENU'}</span>
          </button>
        </div>
      </div>

      {open && (
        <nav className="st-menu-panel" aria-label="Mobile navigation">
          <div className="st-menu-head">
            <span>MENU — SNAKE</span>
            <span>DROP 01 / CAIRO</span>
          </div>

          <div className="st-menu-links">
            <Link
              href="/shop"
              className="st-menu-link"
              aria-current={path === '/shop' ? 'page' : undefined}
              onClick={close}
            >
              <span className="st-menu-index">01</span>
              <span className="st-menu-copy">
                <span className="st-menu-label">SHOP</span>
                <span className="st-menu-sub" lang="ar" dir="rtl">
                  المجموعة
                </span>
              </span>
              <span className="st-menu-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>

            <Link
              href="/about"
              className="st-menu-link"
              aria-current={path === '/about' ? 'page' : undefined}
              onClick={close}
            >
              <span className="st-menu-index">02</span>
              <span className="st-menu-copy">
                <span className="st-menu-label">ABOUT</span>
                <span className="st-menu-sub" lang="ar" dir="rtl">
                  العلامة
                </span>
              </span>
              <span className="st-menu-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>

            <Link
              href="/cart"
              className="st-menu-link"
              aria-current={path === '/cart' ? 'page' : undefined}
              onClick={close}
            >
              <span className="st-menu-index">03</span>
              <span className="st-menu-copy">
                <span className="st-menu-label">
                  CART
                  {count > 0 && <span className="st-cart-count st-menu-count">{count}</span>}
                </span>
                <span className="st-menu-sub" lang="ar" dir="rtl">
                  السلة
                </span>
              </span>
              <span className="st-menu-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
          </div>

          <div className="st-menu-foot">
            <div className="st-menu-secondary">
              <Link href="/track-order" onClick={close}>
                TRACK ORDER
              </Link>
              <Link href="/size-guide" onClick={close}>
                SIZE GUIDE
              </Link>
              <Link href="/policies" onClick={close}>
                POLICIES
              </Link>
              {waHref && (
                <a href={waHref} target="_blank" rel="noreferrer" onClick={close}>
                  CONTACT
                </a>
              )}
              {instagramHref && (
                <a href={instagramHref} target="_blank" rel="noreferrer" onClick={close}>
                  INSTAGRAM
                </a>
              )}
            </div>

            <div className="st-menu-word" aria-hidden="true">
              SNAKE
            </div>

            <div className="st-menu-meta">
              <span>INSTAPAY ONLY</span>
              <span>DELIVERY ACROSS EGYPT</span>
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
