'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  cartCount,
  cartSubtotal,
  getCart,
  removeFromCart,
  setLineQty,
  subscribeCart,
  type CartLine,
} from '@/lib/cart-client';
import { cartLineKey } from '@/lib/cart-validate';
import { useValidatedCart } from '@/lib/use-validated-cart';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';
import { freeShippingState, paymentSummary, type CommerceConfig } from '@/lib/commerce';

const FALLBACK_IMAGE = '/img/brand/snake-logo-white-mark.png';

export default function CartDrawer({
  open,
  onClose,
  commerce,
}: {
  open: boolean;
  onClose: () => void;
  commerce?: CommerceConfig;
}) {
  const [mounted, setMounted] = useState(false);
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const { issues, limits, unavailableKeys, validating, error, clearIssues } = useValidatedCart(lines, open);

  useEffect(() => {
    setMounted(true);
    setLines(getCart());
    return subscribeCart((next) => setLines(next));
  }, []);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 30);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = panelRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true');
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      const target = previousFocus.current;
      if (target && target.isConnected) target.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) clearIssues();
  }, [open, clearIssues]);

  if (!mounted || !open) return null;

  const hasLines = Boolean(lines && lines.length);
  const subtotal = lines ? cartSubtotal(lines) : 0;
  const freeShip = commerce ? freeShippingState(subtotal, commerce.shipping) : null;
  const blocking = unavailableKeys.size > 0;
  const notices = issues.filter((i) => i.kind !== 'unavailable');

  return createPortal(
    <div className="cd-root" dir="rtl">
      <div className="cd-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        id="cart-drawer"
        className="cd-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-title"
        aria-busy={validating || undefined}
      >
        <header className="cd-head">
          <div>
            <span className="cd-kicker">SNAKE / CART</span>
            <h2 id="cart-drawer-title" className="cd-title">
              السلة <span className="cd-title-count">{String(lines ? cartCount(lines) : 0).padStart(2, '0')}</span>
            </h2>
          </div>
          <button ref={closeRef} type="button" className="cd-close" aria-label="إغلاق السلة" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="cd-body">
          {lines === null ? (
            <div className="cd-empty">جاري التحميل…</div>
          ) : !lines.length ? (
            <div className="cd-empty">
              <span className="cd-empty-mark" aria-hidden="true">
                SNAKE
              </span>
              <h3>السلة فاضية.</h3>
              <p>لسه مضفتش أي قطعة. استعرض المجموعة واختر القطعة المناسبة.</p>
              <Link href="/shop" className="cd-btn cd-btn--primary" onClick={onClose}>
                استعرض المجموعة
              </Link>
            </div>
          ) : (
            <>
              {error && (
                <p className="cd-warn" role="status">
                  {error}
                </p>
              )}
              {validating && !error && (
                <p className="cd-validating" aria-live="polite">
                  جاري التحقق من المخزون…
                </p>
              )}
              {notices.length > 0 && (
                <div className="cd-notices" role="status" aria-live="polite">
                  <div className="cd-notices-head">
                    <span>تم تحديث السلة</span>
                    <button type="button" className="cd-notices-dismiss" onClick={clearIssues}>
                      إخفاء
                    </button>
                  </div>
                  <ul>
                    {notices.map((notice, i) => (
                      <li key={`${notice.key}-${notice.kind}-${i}`}>{notice.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              <ul className="cd-lines">
                {lines.map((l) => {
                  const key = cartLineKey(l);
                  const limit = limits[key];
                  const unavailable = unavailableKeys.has(key) || Boolean(limit && !limit.ok);
                  const reason =
                    issues.find((i) => i.key === key && i.kind === 'unavailable')?.message || limit?.reason || '';
                  const stockMax = Math.max(1, Math.min(9, limit?.maxQty ?? 9));
                  const lineKey = `${l.productId}|${l.size}|${l.color || ''}`;

                  return (
                    <li className={`cd-line${unavailable ? ' is-unavailable' : ''}`} key={lineKey}>
                      <Link href={`/product/${l.slug}`} className="cd-line-media" onClick={onClose} tabIndex={-1}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={l.image || FALLBACK_IMAGE}
                          alt=""
                          onError={(e) => {
                            if (e.currentTarget.src.endsWith(FALLBACK_IMAGE)) return;
                            e.currentTarget.src = FALLBACK_IMAGE;
                            e.currentTarget.style.objectFit = 'contain';
                            e.currentTarget.style.padding = '8px';
                          }}
                        />
                      </Link>
                      <div className="cd-line-main">
                        <div className="cd-line-top">
                          <Link href={`/product/${l.slug}`} className="cd-line-name" onClick={onClose}>
                            {l.name}
                          </Link>
                          <b className="cd-line-price">{egp(l.price * l.qty)}</b>
                        </div>
                        <div className="cd-line-sub">
                          {l.nameAr} · SIZE {l.size}
                          {l.color ? (
                            <>
                              {' '}
                              · <i className="cd-color-dot" style={{ background: l.color }} /> {colorName(l.color)}
                            </>
                          ) : (
                            ''
                          )}{' '}
                          · {egp(l.price)}
                        </div>
                        {unavailable && (
                          <p className="cd-line-issue" role="alert">
                            {reason || 'المنتج غير متاح حاليًا'}
                          </p>
                        )}
                        <div className="cd-line-actions">
                          {!unavailable && (
                            <div className="cd-qty" role="group" aria-label={`كمية ${l.name}`}>
                              <button
                                type="button"
                                aria-label={`تقليل كمية ${l.name}`}
                                disabled={l.qty <= 1}
                                onClick={() => setLines(setLineQty(l.productId, l.size, l.qty - 1, l.color))}
                              >
                                −
                              </button>
                              <span aria-live="polite">{l.qty}</span>
                              <button
                                type="button"
                                aria-label={`زيادة كمية ${l.name}`}
                                disabled={l.qty >= stockMax}
                                onClick={() => setLines(setLineQty(l.productId, l.size, l.qty + 1, l.color))}
                              >
                                +
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            className="cd-remove"
                            onClick={() => setLines(removeFromCart(l.productId, l.size, l.color))}
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        {hasLines && (
          <footer className="cd-foot">
            {freeShip && commerce && (
              <div className="cd-ship">
                <div
                  className="ship-progress cd-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(freeShip.progress)}
                  aria-label="التقدم نحو الشحن المجاني"
                >
                  <span style={{ width: `${freeShip.progress}%` }} />
                </div>
                <p>{freeShip.message}</p>
              </div>
            )}
            <div className="cd-subtotal">
              <span>الإجمالي الفرعي</span>
              <b>{egp(subtotal)}</b>
            </div>
            {commerce && <p className="cd-pay-note">{paymentSummary(commerce)}</p>}
            {blocking && (
              <p className="cd-block-msg" role="alert">
                بعض القطع في السلة غير متاحة حاليًا — احذفها لمتابعة الدفع.
              </p>
            )}
            {blocking ? (
              <button type="button" className="cd-btn cd-btn--primary" disabled>
                متابعة الدفع →
              </button>
            ) : (
              <Link href="/checkout" className="cd-btn cd-btn--primary" onClick={onClose}>
                متابعة الدفع →
              </Link>
            )}
            <div className="cd-foot-row">
              <Link href="/cart" className="cd-btn cd-btn--ghost" onClick={onClose}>
                عرض السلة
              </Link>
              <button type="button" className="cd-btn cd-btn--ghost" onClick={onClose}>
                متابعة التسوق
              </button>
            </div>
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}
