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
import { EGP, egp } from '@/lib/money';
import { colorName } from '@/lib/colors';

const FALLBACK_IMAGE = '/img/brand/snake-logo-white-mark.png';

export default function CartView() {
  const [lines, setLines] = useState<CartLine[] | null>(null);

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
  const freeOver = Number(process.env.NEXT_PUBLIC_FREE_SHIPPING_OVER || 2500);
  const free = subtotal >= freeOver;

  return (
    <div className="st-two">
      <div>
        <div className="st-lines">
          {lines.map((l) => (
            <div className="st-line" key={`${l.productId}|${l.size}|${l.color || ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="st-line-img"
                src={l.image || FALLBACK_IMAGE}
                alt={l.name}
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
                <div className="st-line-actions">
                  <div className="st-qty">
                    <button
                      type="button"
                      aria-label="تقليل الكمية"
                      onClick={() => setLines(setLineQty(l.productId, l.size, l.qty - 1, l.color))}
                    >
                      −
                    </button>
                    <span>{l.qty}</span>
                    <button
                      type="button"
                      aria-label="زيادة الكمية"
                      onClick={() => setLines(setLineQty(l.productId, l.size, l.qty + 1, l.color))}
                    >
                      +
                    </button>
                  </div>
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
          ))}
        </div>
        <p className="st-note">
          يُحدد الشحن في صفحة الدفع حسب المحافظة. {free ? 'الشحن مجاني على هذا الطلب.' : 'الشحن مجاني للطلبات من 2,500 جنيه.'}
        </p>
      </div>

      <aside className="st-summary">
        <h2 className="st-h2">الملخص</h2>
        <div className="ship-progress" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (subtotal / freeOver) * 100)}%` }} />
        </div>
        <p className="st-note" style={{ marginTop: 0 }}>
          {free ? 'الشحن مجاني على هذا الطلب.' : `متبقٍ ${egp(freeOver - subtotal)} للحصول على شحن مجاني.`}
        </p>
        <div className="st-sum-row">
          <span>الإجمالي الفرعي</span>
          <b>{egp(subtotal)}</b>
        </div>
        <div className="st-sum-row">
          <span>الشحن</span>
          <b>{free ? 'FREE' : 'يُحدد في الدفع'}</b>
        </div>
        <div className="st-sum-total">
          <span>{EGP.format(subtotal)}</span>
          <small>EGP</small>
        </div>
        <Link className="st-btn st-btn--block" href="/checkout">
          متابعة الدفع →
        </Link>
        <p className="st-note">
          الدفع عبر InstaPay فقط. يبقى الطلب بحالة «بانتظار الدفع» حتى نراجع التحويل ونؤكده يدويًا.
        </p>
        <Link className="st-link" href="/shop" style={{ display: 'inline-block', marginTop: 14 }}>
          ← متابعة التسوق
        </Link>
      </aside>
    </div>
  );
}
