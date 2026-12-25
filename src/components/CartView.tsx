'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  cartSubtotal,
  getCart,
  removeFromCart,
  setLineQty,
  subscribeCart,
  type CartLine,
} from '@/lib/cart-client';
import { cartLineKey } from '@/lib/cart-validate';
import { useValidatedCart } from '@/lib/use-validated-cart';
import { EGP, egp } from '@/lib/money';
import { colorName } from '@/lib/colors';
import { freeShippingState, paymentSummary, shippingSummary, type CommerceConfig } from '@/lib/commerce';

const FALLBACK_IMAGE = '/img/brand/snake-logo-white-mark.png';

export default function CartView({ commerce }: { commerce: CommerceConfig }) {
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const { issues, limits, unavailableKeys, validating, error, clearIssues } = useValidatedCart(lines);

  useEffect(() => {
    setLines(getCart());
    return subscribeCart((next) => setLines(next));
  }, []);

  if (lines === null) return <div className="st-empty">جاري التحميل…</div>;

  if (!lines.length) {
    return (
      <div className="st-empty">
        <h2>السلة فارغة</h2>
        <p>لم تقم بإضافة أي قطعة بعد. استعرض المجموعة واختر القطعة المناسبة.</p>
        <Link className="st-btn" href="/shop">
          استعرض المجموعة
        </Link>
      </div>
    );
  }

  const subtotal = cartSubtotal(lines);
  const freeShip = freeShippingState(subtotal, commerce.shipping);
  const blocking = unavailableKeys.size > 0;
  const notices = issues.filter((i) => i.kind !== 'unavailable');

  return (
    <div className="st-two" aria-busy={validating || undefined}>
      <div>
        {error && (
          <p className="cart-warn" role="status">
            {error}
          </p>
        )}
        {notices.length > 0 && (
          <div className="cart-notices" role="status" aria-live="polite">
            <div className="cart-notices-head">
              <span>تم تحديث السلة</span>
              <button type="button" onClick={clearIssues}>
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
        <div className="st-lines">
          {lines.map((l) => {
            const key = cartLineKey(l);
            const limit = limits[key];
            const unavailable = unavailableKeys.has(key) || Boolean(limit && !limit.ok);
            const reason =
              issues.find((i) => i.key === key && i.kind === 'unavailable')?.message || limit?.reason || '';
            const stockMax = Math.max(1, Math.min(9, limit?.maxQty ?? 9));

            return (
              <div className={`st-line${unavailable ? ' is-unavailable' : ''}`} key={`${l.productId}|${l.size}|${l.color || ''}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="st-line-img"
                  src={l.image || FALLBACK_IMAGE}
                  alt={l.name}
                  loading="eager"
                  decoding="async"
                  onError={(e) => {
                    if (e.currentTarget.src.endsWith(FALLBACK_IMAGE)) return;
                    e.currentTarget.src = FALLBACK_IMAGE;
                    e.currentTarget.style.objectFit = 'contain';
                    e.currentTarget.style.padding = '8px';
                    e.currentTarget.style.background = '#111';
                  }}
                />
                <div>
                  <Link href={`/product/${l.slug}`} className="st-line-name" style={{ color: 'inherit', textDecoration: 'none' }}>
                    {l.name}
                  </Link>
                  <div className="st-line-sub">
                    {l.nameAr} · SIZE {l.size}
                    {l.color ? (
                      <>
                        {' '}
                        · <span className="cart-color-dot" style={{ background: l.color }} /> {colorName(l.color)}
                      </>
                    ) : (
                      ''
                    )}{' '}
                    · {egp(l.price)}
                  </div>
                  {unavailable && (
                    <p className="cart-line-issue" role="alert">
                      {reason || 'المنتج غير متاح حاليًا'}
                    </p>
                  )}
                  <div className="st-line-actions">
                    {!unavailable && (
                      <div className="st-qty" role="group" aria-label={`كمية ${l.name}`}>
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
                      className="st-remove"
                      onClick={() => setLines(removeFromCart(l.productId, l.size, l.color))}
                    >
                      حذف
                    </button>
                  </div>
                </div>
                <div className="st-line-price">{egp(l.price * l.qty)}</div>
              </div>
            );
          })}
        </div>
        <p className="st-note">{shippingSummary(commerce.shipping)}</p>
      </div>

      <aside className="st-summary" aria-label="الملخص">
        <h2 className="st-h2">الملخص</h2>
        <div
          className="ship-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(freeShip.progress)}
          aria-label="التقدم نحو الشحن المجاني"
        >
          <span style={{ width: `${freeShip.progress}%` }} />
        </div>
        <p className="st-note" style={{ marginTop: 0 }}>
          {freeShip.message}
        </p>
        <div className="st-sum-row">
          <span>الإجمالي الفرعي</span>
          <b>{egp(subtotal)}</b>
        </div>
        <div className="st-sum-row">
          <span>الشحن</span>
          <b>{freeShip.free ? 'FREE' : 'يُحدد في الدفع'}</b>
        </div>
        <div className="st-sum-total">
          <span>{EGP.format(subtotal)}</span>
          <small>EGP</small>
        </div>
        {blocking && (
          <p className="cart-block-msg" role="alert">
            بعض القطع في السلة غير متاحة حاليًا — احذفها لمتابعة الدفع.
          </p>
        )}
        {blocking ? (
          <button type="button" className="st-btn st-btn--block" disabled>
            متابعة الدفع →
          </button>
        ) : (
          <Link className="st-btn st-btn--block" href="/checkout">
            متابعة الدفع →
          </Link>
        )}
        <p className="st-note">{paymentSummary(commerce)}</p>
        <Link className="st-link" href="/shop" style={{ display: 'inline-block', marginTop: 14 }}>
          ← متابعة التسوق
        </Link>
      </aside>
    </div>
  );
}
