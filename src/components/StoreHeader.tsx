'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cartCount, openCartDrawer, subscribeCart, subscribeCartOpen } from '@/lib/cart-client';
import { paymentShortEn, type CommerceConfig } from '@/lib/commerce';
import CartDrawer from '@/components/CartDrawer';

export type HeaderNavItem = {
  id: string;
  label: string;
  labelAr: string | null;
  href: string;
};

export type HeaderSettings = {
  announcementEnabled?: boolean;
  announcementText?: string;
  announcementHref?: string;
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

function isSafeAnnouncementHref(href: string) {
  const value = href.trim();
  if (!value) return false;
  if (value.startsWith('//')) return false;
  return value.startsWith('/') || isExternal(value) || value.startsWith('#');
}

function NavLink({
  href,
  className,
  children,
  onClick,
  current,
  dialog,
  tabIndex,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  current?: boolean;
  dialog?: boolean;
  tabIndex?: number;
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
        tabIndex={tabIndex}
      >
        {children}
      </a>
    );
  }
  return (
    <Link
      href={href}
      className={className}
      onClick={onClick}
      aria-current={current ? 'page' : undefined}
      aria-haspopup={dialog ? 'dialog' : undefined}
      tabIndex={tabIndex}
    >
      {children}
    </Link>
  );
}

export default function StoreHeader({
  initialNav,
  initialSettings,
  commerce,
}: {
  overlay?: boolean;
  initialNav?: HeaderNavItem[];
  initialSettings?: HeaderSettings;
  commerce?: CommerceConfig;
}) {
  const path = usePathname();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [nav, setNav] = useState<HeaderNavItem[]>(initialNav && initialNav.length ? initialNav : DEFAULT_NAV);
  const [settings, setSettings] = useState<HeaderSettings>(initialSettings || {});
  const [commerceData, setCommerceData] = useState<CommerceConfig | undefined>(commerce);
  const headerRef = useRef<HTMLElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  useEffect(() => {
    setCount(cartCount());
    return subscribeCart((lines) => setCount(cartCount(lines)));
  }, []);

  useEffect(() => subscribeCartOpen(() => setDrawerOpen(true)), []);

  useEffect(() => {
    if (initialNav && initialNav.length && initialSettings && commerce) return;
    let cancelled = false;
    fetch('/api/public/site', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok) return;
        if (Array.isArray(data.nav?.header) && data.nav.header.length) setNav(data.nav.header);
        if (data.settings) setSettings(data.settings);
        if (data.commerce) setCommerceData(data.commerce as CommerceConfig);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [initialNav, initialSettings, commerce]);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.querySelector<HTMLElement>('a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        menuBtnRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        const root = headerRef.current;
        if (!root) return;
        const focusables = Array.from(root.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')).filter(
          (el) => el.getClientRects().length > 0,
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (active === first || !root.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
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

  const onCartLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Preserve open-in-new-tab / modified clicks; a normal click opens the mini-cart.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    close();
    openCartDrawer();
  };

  const waNum = String(settings.whatsappNumber || '').replace(/\D/g, '');
  const waHref =
    waNum.length >= 10
      ? `https://wa.me/${waNum}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`
      : null;
  const ig = String(settings.instagramUrl || '').trim();
  const instagramHref = /^https?:\/\//.test(ig) ? ig : null;

  const hasCart = nav.some((n) => n.href === '/cart');

  const annText = String(settings.announcementText || '').trim();
  const annRawHref = String(settings.announcementHref || '').trim();
  const annHref = isSafeAnnouncementHref(annRawHref) ? annRawHref : '';

  return (
    <>
      <a className="st-skip" href="#main-content">
        تخطَّ إلى المحتوى
      </a>
      {settings.announcementEnabled && annText ? (
        <div className="ann" dir="ltr" role="region" aria-label="إعلان المتجر">
          <div className="ann-viewport">
            <div className="ann-track">
              {[0, 1, 2, 3].map((i) => (
                <span className="ann-item" key={i} aria-hidden={i > 0 ? 'true' : undefined}>
                  {annHref ? (
                    <NavLink href={annHref} tabIndex={i > 0 ? -1 : undefined}>
                      {annText}
                      <span className="ann-cta" aria-hidden="true">
                        ↗
                      </span>
                    </NavLink>
                  ) : (
                    annText
                  )}
                  <i className="ann-dot" aria-hidden="true" />
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      <header ref={headerRef} className={`st-top${open ? ' st-top--menu-open' : ''}`}>
        <div className="st-wrap st-top-in">
          <nav className="st-nav st-nav-desktop" aria-label="Main navigation">
            {nav.map((item) => (
              <NavLink
                key={item.id}
                href={item.href}
                current={path === item.href}
                dialog={item.href === '/cart'}
                onClick={item.href === '/cart' ? onCartLinkClick : undefined}
              >
                {item.label}
                {item.href === '/cart' && count > 0 && <span className="st-cart-count">{count}</span>}
              </NavLink>
            ))}
            {!hasCart && (
              <NavLink href="/cart" dialog current={path === '/cart'} onClick={onCartLinkClick}>
                CART
                {count > 0 && <span className="st-cart-count">{count}</span>}
              </NavLink>
            )}
          </nav>

          <button
            ref={menuBtnRef}
            type="button"
            className="st-menu-btn"
            aria-expanded={open}
            aria-controls="st-menu-panel"
            aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="st-menu-icon" aria-hidden="true">
              <i />
              <i />
            </span>
            <span>{open ? 'CLOSE' : 'MENU'}</span>
          </button>

          <Link href="/" className="st-brand" aria-label="SNAKE — الرئيسية" onClick={close}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="st-brand-img" src="/img/brand/snake-logo-black-mark.png" alt="SNAKE" width={1200} height={582} />
          </Link>

          <Link href="/shop" className="hd-search" aria-label="البحث في المتجر">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="M15.5 15.5 21 21" strokeLinecap="round" />
            </svg>
            <span>SEARCH</span>
          </Link>

          <div className="st-mobile-bar">
            <Link
              href="/cart"
              className="st-mobile-cart"
              aria-label="السلة"
              aria-haspopup="dialog"
              onClick={onCartLinkClick}
            >
              <span>CART</span>
              {count > 0 && <span className="st-cart-count">{count}</span>}
            </Link>
          </div>
        </div>

        {open && (
          <nav ref={panelRef} id="st-menu-panel" className="st-menu-panel" aria-label="Mobile navigation">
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
                <span>{commerceData ? paymentShortEn(commerceData) : 'INSTAPAY ONLY'}</span>
                <span>DELIVERY ACROSS EGYPT</span>
              </div>
            </div>
          </nav>
        )}
      </header>
      <CartDrawer open={drawerOpen} onClose={closeDrawer} commerce={commerceData} />
    </>
  );
}
