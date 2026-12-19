'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cartCount, subscribeCart } from '@/lib/cart-client';

export type HeaderNavItem = {
  id: string;
  label: string;
  labelAr: string | null;
  href: string;
};

export type HeaderSettings = {
  announcementEnabled?: boolean;
  announcementText?: string;
  whatsappNumber?: string;
  instagramUrl?: string;
};

const DEFAULT_NAV: HeaderNavItem[] = [
  { id: 'default-shop', label: 'SHOP', labelAr: 'المجموعة', href: '/shop' },
  { id: 'default-about', label: 'ABOUT', labelAr: 'العلامة', href: '/about' },
  { id: 'default-cart', label: 'CART', labelAr: 'السلة', href: '/cart' },
];

function isExternal(href: string) {
  return /^https?:\/\//i.test(href) || href.startsWith('mailto:') || href.startsWith('tel:');
}

function NavLink({
  href,
  className,
  children,
  onClick,
  current,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  current?: boolean;
}) {
  if (isExternal(href)) {
    return (
      <a
        href={href}
        className={className}
        target="_blank"
        rel="noreferrer"
        onClick={onClick}
        aria-current={current ? 'page' : undefined}
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className} onClick={onClick} aria-current={current ? 'page' : undefined}>
      {children}
    </Link>
  );
}

export default function StoreHeader({
  overlay = false,
  initialNav,
  initialSettings,
}: {
  overlay?: boolean;
  initialNav?: HeaderNavItem[];
  initialSettings?: HeaderSettings;
}) {
  const path = usePathname();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [nav, setNav] = useState<HeaderNavItem[]>(initialNav && initialNav.length ? initialNav : DEFAULT_NAV);
  const [settings, setSettings] = useState<HeaderSettings>(initialSettings || {});

  useEffect(() => {
    setCount(cartCount());
    return subscribeCart((lines) => setCount(cartCount(lines)));
  }, []);

  useEffect(() => {
    if (initialNav && initialNav.length && initialSettings) return;
    let cancelled = false;
    fetch('/api/public/site', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok) return;
        if (Array.isArray(data.nav?.header) && data.nav.header.length) setNav(data.nav.header);
        if (data.settings) setSettings(data.settings);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [initialNav, initialSettings]);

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

  const waNum = String(settings.whatsappNumber || '').replace(/\D/g, '');
  const waHref =
    waNum.length >= 10
      ? `https://wa.me/${waNum}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`
      : null;
  const ig = String(settings.instagramUrl || '').trim();
  const instagramHref = /^https?:\/\//.test(ig) ? ig : null;

  const hasCart = nav.some((n) => n.href === '/cart');

  return (
    <>
      {settings.announcementEnabled && settings.announcementText ? (
        <div className="st-announce" dir="rtl" role="status">
          {settings.announcementText}
        </div>
      ) : null}
      <header className={`st-top${overlay ? ' st-top--overlay' : ''}${open ? ' st-top--menu-open' : ''}`}>
        <div className="st-wrap st-top-in">
          <Link href="/" className="st-brand" aria-label="SNAKE — الرئيسية" onClick={close}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="st-brand-img" src="/img/brand/snake-logo-white-mark.png" alt="SNAKE" width={1200} height={582} />
          </Link>

          <nav className="st-nav st-nav-desktop" aria-label="Main navigation">
            {nav.map((item) => (
              <NavLink key={item.id} href={item.href} current={path === item.href}>
                {item.label}
                {item.href === '/cart' && count > 0 && <span className="st-cart-count">{count}</span>}
              </NavLink>
            ))}
            {!hasCart && (
              <Link href="/cart" aria-current={path === '/cart' ? 'page' : undefined}>
                CART
                {count > 0 && <span className="st-cart-count">{count}</span>}
              </Link>
            )}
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
              {nav.map((item, i) => (
                <NavLink
                  key={item.id}
                  href={item.href}
                  className="st-menu-link"
                  current={path === item.href}
                  onClick={close}
                >
                  <span className="st-menu-index">{String(i + 1).padStart(2, '0')}</span>
                  <span className="st-menu-copy">
                    <span className="st-menu-label">
                      {item.label}
                      {item.href === '/cart' && count > 0 && (
                        <span className="st-cart-count st-menu-count">{count}</span>
                      )}
                    </span>
                    <span className="st-menu-sub" lang="ar" dir="rtl">
                      {item.labelAr || ''}
                    </span>
                  </span>
                  <span className="st-menu-arrow" aria-hidden="true">
                    ↗
                  </span>
                </NavLink>
              ))}
              {!hasCart && (
                <Link href="/cart" className="st-menu-link" onClick={close}>
                  <span className="st-menu-index">{String(nav.length + 1).padStart(2, '0')}</span>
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
              )}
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
    </>
  );
}
