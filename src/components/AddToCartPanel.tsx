'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { addToCart } from '@/lib/cart-client';
import { colorName } from '@/lib/colors';
import { egp } from '@/lib/money';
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

  function add(go: boolean) {
    if (!size) {
      setError('اختار المقاس الأول');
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
        image: product.frames[0] || product.images[0] || '/img/viper-hero.webp',
      },
      qty
    );
    setAdded(true);
    if (go) {
      router.push('/checkout');
    }
  }

  return (
    <div>
      <div className="pdp-price">
        <span>{egp(product.price)}</span>
      </div>
      <p className="pdp-blurb">{product.blurb}</p>

      {product.variants?.length > 0 && (
        <>
          <div className="pdp-label">
            <span>COLOR — اللون</span>
            <span style={{ color: 'var(--steel)' }}>{colorName(color)}</span>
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
        </>
      )}

      <div className="pdp-label">
        <span>SIZE — {product.sizeLabel}</span>
        <span style={{ color: 'var(--steel)' }}>اختار مقاسك</span>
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
                setSize(size === s ? null : s);
                setError('');
              }}
            >
              {s}
              <span>{stock <= 0 ? 'SOLD' : stock <= 3 ? `${stock} LEFT` : 'IN STOCK'}</span>
            </button>
          );
        })}
      </div>

      <div className="pdp-label">
        <span>QTY — الكمية</span>
        <span style={{ color: 'var(--steel)' }}>
          <a className="st-link" href="/size-guide">
            جدول المقاسات ↗
          </a>
        </span>
      </div>
      <div className="st-qty pdp-qty">
        <button type="button" aria-label="قلل الكمية" onClick={() => setQty(Math.max(1, qty - 1))} disabled={qty <= 1}>
          −
        </button>
        <span>{qty}</span>
        <button type="button" aria-label="زود الكمية" onClick={() => setQty(Math.min(9, qty + 1))}>
          +
        </button>
      </div>

      {error && <div className="st-error">{error}</div>}
      {added && (
        <div className="st-ok">
          اتضافت للسلة — <a className="st-link" href="/cart">راجع السلة</a>{' '}
          <a className="st-link" href="/checkout">كمّل الدفع</a>
        </div>
      )}

      <div className="pdp-buy">
        <button className="st-btn" type="button" onClick={() => add(false)}>
          ضيف للسلة
        </button>
        <button className="st-btn st-btn--ghost" type="button" onClick={() => add(true)}>
          اشتري دلوقتي
        </button>
      </div>

      <div className="pdp-meta">
        <details>
          <summary>الخامة والمقاس</summary>
          <p>{product.sizeLabel} · {product.sub}</p>
          <p>مقاسات أوفرسايز. لو بين مقاسين اختار الأكبر. جدول المقاسات في صفحة كل قطعة على الهوم.</p>
        </details>
        <details>
          <summary>الشحن والاستبدال</summary>
          <p>توصيل القاهرة والجيزة 60 جنيه، باقي المحافظات 90 جنيه. الشحن مجاني فوق 2,500 جنيه.</p>
          <p>استبدال خلال 14 يوم بشرط القطعة ما اتلبستش واللزقة موجودة.</p>
        </details>
        <details>
          <summary>العناية بالقطعة</summary>
          <p>{product.care}</p>
        </details>
      </div>

      <div className="pdp-help">
        <a className="st-link" href="/shop">← كل القطع</a>
        <a className="st-link" href="/">صفحة الدروب</a>
      </div>
    </div>
  );
}
