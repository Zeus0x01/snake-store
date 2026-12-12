'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { addToCart } from '@/lib/cart-client';
import { colorName } from '@/lib/colors';
import { egp } from '@/lib/money';
import { SIZE_GUIDE } from '@/lib/size-guide';
import type { PublicProduct } from '@/lib/product-types';

export default function AddToCartPanel({ product }: { product: PublicProduct }) {
  const router = useRouter();
  const params = useSearchParams();
  const fromUrl = params.get('size');
  const initial =
    fromUrl && product.sizes.includes(fromUrl) && (product.stock[fromUrl] ?? 0) > 0 ? fromUrl : null;
  const [size, setSize] = useState<string | null>(initial);
  const [color, setColor] = useState(product.variants?.[0] || '');
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);

  const totalStock = product.sizes.reduce((sum, s) => sum + (product.stock[s] ?? 0), 0);
  const guide = SIZE_GUIDE[product.sizeLabel] || {};
  const maxQty = size ? Math.max(1, Math.min(9, product.stock[size] ?? 0)) : 9;

  function add(go: boolean) {
    if (!size) {
      setError('اختار المقاس الأول.');
      return;
    }
    const stock = product.stock[size] ?? 0;
    if (stock <= 0) {
      setError('المقاس ده خلص.');
      return;
    }
    if (qty > stock) {
      setError(`المتاح من المقاس ${size} هو ${stock} قطع بس.`);
      return;
    }
    setError('');
    addToCart(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        nameAr: product.nameAr,
        size,
        color,
        price: product.price,
        image: product.images[0] || product.frames[0] || '/img/viper-hero.webp',
      },
      qty,
    );
    setAdded(true);
    if (go) {
      router.push('/checkout');
    }
  }

  return (
    <div className="pdp-panel">
      <div className="pdp-price-row">
        <div className="pdp-price">
          <span>{egp(product.price)}</span>
        </div>
        <span className="pdp-availability">
          {totalStock > 0 ? `${totalStock} PIECES LEFT` : 'SOLD OUT'}
        </span>
      </div>

      <p className="pdp-blurb" lang="ar" dir="rtl">
        {product.blurb}
      </p>

      {product.variants?.length > 0 && (
        <div className="pdp-group">
          <div className="pdp-label">
            <span>COLOUR — اللون</span>
            <span className="pdp-label-value">{colorName(color)}</span>
          </div>
          <div className="st-colors" role="group" aria-label="اللون">
            {product.variants.map((c) => (
              <button
                key={c}
                type="button"
                className="st-color"
                style={{ background: c }}
                aria-pressed={color === c}
                aria-label={colorName(c)}
                title={colorName(c)}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="pdp-group">
        <div className="pdp-label">
          <span>SIZE — {product.sizeLabel}</span>
          <a className="pdp-label-link" href="/size-guide">
            SIZE GUIDE ↗
          </a>
        </div>
        <div className="st-sizes" role="group" aria-label="المقاس">
          {product.sizes.map((s) => {
            const stock = product.stock[s] ?? 0;
            return (
              <button
                key={s}
                type="button"
                className="st-size"
                aria-pressed={size === s}
                disabled={stock <= 0}
                onClick={() => {
                  const next = size === s ? null : s;
                  setSize(next);
                  if (next) setQty((q) => Math.max(1, Math.min(q, product.stock[next] ?? 1)));
                  setError('');
                  setAdded(false);
                }}
              >
                {s}
                <span>{stock <= 0 ? 'SOLD' : stock <= 3 ? `${stock} LEFT` : 'IN STOCK'}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="pdp-group pdp-qty-group">
        <div className="pdp-label">
          <span>QUANTITY</span>
          <span className="pdp-label-value">MAX {String(maxQty).padStart(2, '0')}</span>
        </div>
        <div className="st-qty pdp-qty">
          <button
            type="button"
            aria-label="قلل الكمية"
            onClick={() => setQty(Math.max(1, qty - 1))}
            disabled={qty <= 1}
          >
            −
          </button>
          <span>{qty}</span>
          <button
            type="button"
            aria-label="زود الكمية"
            onClick={() => setQty(Math.min(maxQty, qty + 1))}
            disabled={qty >= maxQty}
          >
            +
          </button>
        </div>
      </div>

      {error && (
        <div className="st-error" role="alert">
          {error}
        </div>
      )}
      {added && (
        <div className="st-ok">
          اتضافت للسلة —{' '}
          <a className="st-link" href="/cart">
            راجع السلة
          </a>{' '}
          <a className="st-link" href="/checkout">
            كمّل الدفع
          </a>
        </div>
      )}

      {totalStock > 0 ? (
        <div className="pdp-buy">
          <button className="st-btn pdp-add" type="button" aria-label="ضيف للسلة" onClick={() => add(false)}>
            ADD TO CART <span>ضيف للسلة</span>
          </button>
          <button className="st-btn st-btn--ghost pdp-buy-now" type="button" aria-label="اشتري دلوقتي" onClick={() => add(true)}>
            BUY NOW
          </button>
        </div>
      ) : (
        <button className="st-btn st-btn--block" type="button" disabled>
          SOLD OUT
        </button>
      )}

      <p className="pdp-ship-note">
        دفع عند الاستلام · توصيل القاهرة والجيزة 60 جنيه · باقي المحافظات 90 جنيه · استبدال 14 يوم.
      </p>

      <div className="pdp-accordions">
        <details open>
          <summary>
            <span>DETAILS — التفاصيل</span>
            <i>+</i>
          </summary>
          <div className="pdp-accordion-body">
            <dl>
              <div>
                <dt>CODE</dt>
                <dd>{product.code}</dd>
              </div>
              <div>
                <dt>FABRIC</dt>
                <dd>{product.sub}</dd>
              </div>
              <div>
                <dt>FIT</dt>
                <dd>OVERSIZE — لو بين مقاسين اختار الأكبر</dd>
              </div>
              <div>
                <dt>CARE</dt>
                <dd>{product.care}</dd>
              </div>
            </dl>
          </div>
        </details>

        <details>
          <summary>
            <span>SIZE GUIDE — المقاسات</span>
            <i>+</i>
          </summary>
          <div className="pdp-accordion-body">
            <table className="pdp-size-table">
              <thead>
                <tr>
                  <th>SIZE</th>
                  <th>CHEST × LENGTH (CM)</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(guide).map(([s, val]) => (
                  <tr key={s}>
                    <td>{s}</td>
                    <td>{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>المقاسات بالسنتيمتر (العرض × الطول). القطع أوفرسايز — لو بين مقاسين اختار الأكبر.</p>
            <a className="st-link" href="/size-guide">
              جدول المقاسات الكامل ↗
            </a>
          </div>
        </details>

        <details>
          <summary>
            <span>SHIPPING &amp; RETURNS — الشحن</span>
            <i>+</i>
          </summary>
          <div className="pdp-accordion-body">
            <p>توصيل القاهرة والجيزة 60 جنيه، باقي المحافظات 90 جنيه. الشحن مجاني فوق 2,500 جنيه.</p>
            <p>توصيل خلال 24–48 ساعة. استبدال خلال 14 يوم بشرط القطعة ما اتلبستش واللزقة موجودة.</p>
            <p>الدفع عند الاستلام متاح على كل الطلبات.</p>
          </div>
        </details>
      </div>
    </div>
  );
}
