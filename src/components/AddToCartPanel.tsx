'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addToCart, openCartDrawer } from '@/lib/cart-client';
import { colorName } from '@/lib/colors';
import { egp } from '@/lib/money';
import { paymentSummary, shippingSummary, type CommerceConfig } from '@/lib/commerce';
import { SIZE_GUIDE } from '@/lib/size-guide';
import { trackMetaEvent } from '@/lib/meta-client';
import SizeGuideDialog from './SizeGuideDialog';
import type { PublicProduct } from '@/lib/product-types';

const FALLBACK_IMAGE = '/img/shed/burgundy.webp';

export default function AddToCartPanel({
  product,
  color,
  onColorChange,
  commerce,
}: {
  product: PublicProduct;
  color: string;
  onColorChange: (color: string) => void;
  commerce: CommerceConfig;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const fromUrl = params.get('size');
  const initial =
    fromUrl && product.sizes.includes(fromUrl) && (product.stock[fromUrl] ?? 0) > 0 ? fromUrl : null;
  const [size, setSize] = useState<string | null>(initial);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);
  const buyRef = useRef<HTMLDivElement>(null);
  const sizesRef = useRef<HTMLDivElement>(null);
  const [showBar, setShowBar] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => setMounted(true), []);

  const sizePrice = size && product.sizePrices && product.sizePrices[size] !== undefined ? product.sizePrices[size] : null;
  const selectedPrice = sizePrice ?? product.effectivePrice ?? product.price;
  const priced = selectedPrice > 0;
  const totalStock = product.sizes.reduce((sum, s) => sum + (product.stock[s] ?? 0), 0);
  const canBuy = priced && totalStock > 0;

  // Mobile sticky buy bar: shown while the in-page buy buttons are off-screen.
  useEffect(() => {
    const el = buyRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setShowBar(!entry.isIntersecting),
      { rootMargin: '0px 0px -96px 0px', threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [canBuy]);
  const guide = SIZE_GUIDE[product.sizeLabel] || {};
  const guideRows = Object.entries(guide);
  const maxQty = size ? Math.max(1, Math.min(9, product.stock[size] ?? 0)) : 9;
  const shipCopy = shippingSummary(commerce.shipping);
  const payCopy = paymentSummary(commerce);

  function add(go: boolean) {
    if (!priced) {
      setError('السعر غير محدد حاليًا — سيتم الإعلان عنه قريبًا.');
      return;
    }
    if (!size) {
      setError('يرجى اختيار المقاس أولًا.');
      return;
    }
    const stock = product.stock[size] ?? 0;
    if (stock <= 0) {
      setError('هذا المقاس غير متوفر حاليًا.');
      return;
    }
    if (qty > stock) {
      setError(`المتوفر من المقاس ${size} هو ${stock} قطعة فقط.`);
      return;
    }
    setError('');
    const linePrice = size && product.sizePrices && product.sizePrices[size] !== undefined ? product.sizePrices[size] : product.price;
    if (linePrice <= 0) {
      setError('السعر غير محدد حاليًا — سيتم الإعلان عنه قريبًا.');
      return;
    }
    const colorIndex = product.variants.indexOf(color);
    const image =
      (colorIndex >= 0 && product.images[colorIndex]) || product.images[0] || product.frames[0] || FALLBACK_IMAGE;
    addToCart(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        nameAr: product.nameAr,
        size,
        color,
        price: linePrice,
        image,
      },
      qty,
    );
    trackMetaEvent('AddToCart', {
      content_type: 'product',
      content_ids: [product.id],
      content_name: product.name,
      contents: [{ id: product.id, quantity: qty, item_price: Number(linePrice.toFixed(2)) }],
      value: Number((linePrice * qty).toFixed(2)),
      currency: 'EGP',
    });
    setAdded(true);
    setError('');
    if (go) {
      router.push('/checkout');
    } else {
      openCartDrawer();
    }
  }

  function addFromBar() {
    add(false);
    if (!size) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      sizesRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    }
  }

  return (
    <div className="pdp-panel">
      <div className="pdp-price-row">
        <div className="pdp-price">
          {priced ? <span>{egp(selectedPrice)}</span> : <span className="pdp-price-soon">السعر قريبًا</span>}
        </div>
        <span className="pdp-availability">
          {!priced ? 'PRICE SOON' : totalStock > 0 ? `${totalStock} PIECES AVAILABLE` : 'SOLD OUT'}
        </span>
      </div>

      <p className="pdp-blurb" lang="ar" dir="rtl">
        {product.blurb}
      </p>

      {product.variants?.length > 1 && (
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
                onClick={() => onColorChange(c)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="pdp-group" ref={sizesRef}>
        <div className="pdp-label">
          <span>SIZE — {product.sizeLabel}</span>
          <button type="button" className="pdp-label-link" onClick={() => setGuideOpen(true)}>
            SIZE GUIDE ↗
          </button>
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

      {priced && totalStock > 0 && (
        <div className="pdp-group pdp-qty-group">
          <div className="pdp-label">
            <span>QUANTITY</span>
            <span className="pdp-label-value">MAX {String(maxQty).padStart(2, '0')}</span>
          </div>
          <div className="st-qty pdp-qty">
            <button
              type="button"
              aria-label="تقليل الكمية"
              onClick={() => setQty(Math.max(1, qty - 1))}
              disabled={qty <= 1}
            >
              −
            </button>
            <span>{qty}</span>
            <button
              type="button"
              aria-label="زيادة الكمية"
              onClick={() => setQty(Math.min(maxQty, qty + 1))}
              disabled={qty >= maxQty}
            >
              +
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="st-error" role="alert">
          {error}
        </div>
      )}
      {added && (
        <div className="st-ok">
          تمت الإضافة إلى السلة —{' '}
          <Link className="st-link" href="/cart">
            مراجعة السلة
          </Link>{' '}
          <Link className="st-link" href="/checkout">
            متابعة الدفع
          </Link>
        </div>
      )}

      {!priced ? (
        <>
          <button className="st-btn st-btn--block" type="button" disabled>
            السعر قريبًا — PRICE SOON
          </button>
          <p className="pdp-ship-note">
            سيتم الإعلان عن السعر قريبًا. يمكنك حاليًا استعراض التفاصيل والمقاسات المتاحة.
          </p>
        </>
      ) : totalStock > 0 ? (
        <div className="pdp-buy" ref={buyRef}>
          <button className="st-btn pdp-add" type="button" aria-label="أضف إلى السلة" onClick={() => add(false)}>
            ADD TO CART <span>أضف إلى السلة</span>
          </button>
          <button className="st-btn st-btn--ghost pdp-buy-now" type="button" aria-label="اشترِ الآن" onClick={() => add(true)}>
            BUY NOW
          </button>
        </div>
      ) : (
        <button className="st-btn st-btn--block" type="button" disabled>
          SOLD OUT — غير متوفر حاليًا
        </button>
      )}

      <p className="pdp-ship-note">
        {shipCopy} {payCopy} استبدال خلال 14 يومًا.
      </p>

      {mounted &&
        canBuy &&
        createPortal(
          <div className={`pdp-sticky-buy${showBar ? ' is-visible' : ''}`} aria-hidden={!showBar}>
            <div className="pdp-sticky-meta">
              <b>{egp(selectedPrice)}</b>
              <span>{size ? `SIZE ${size}` : 'SELECT SIZE'}</span>
            </div>
            {added ? (
              <button
                className="st-btn pdp-add"
                type="button"
                onClick={() => openCartDrawer()}
                tabIndex={showBar ? 0 : -1}
              >
                CART — مراجعة السلة <span aria-hidden="true">→</span>
              </button>
            ) : (
              <button className="st-btn pdp-add" type="button" onClick={addFromBar} tabIndex={showBar ? 0 : -1}>
                ADD TO CART <span>أضف إلى السلة</span>
              </button>
            )}
          </div>,
          document.body,
        )}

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
                <dt>ABOUT</dt>
                <dd>{product.sub}</dd>
              </div>
              <div>
                <dt>FIT</dt>
                <dd>راجع جدول المقاسات قبل الاختيار، أو افتح دليل المقاسات وأدخل طولك ووزنك لنقترح مقاسك.</dd>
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
            {guideRows.length > 0 ? (
              <>
                <table className="pdp-size-table">
                  <thead>
                    <tr>
                      <th>SIZE</th>
                      <th>CHEST × LENGTH (CM)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {guideRows.map(([s, val]) => (
                      <tr key={s}>
                        <td>{s}</td>
                        <td>{val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>المقاسات بالسنتيمتر (العرض × الطول).</p>
              </>
            ) : (
              <p>جدول مقاسات هذه القطعة غير متاح حاليًا. تواصل معنا لمساعدتك في اختيار المقاس المناسب.</p>
            )}
            <button type="button" className="st-link" onClick={() => setGuideOpen(true)}>
              اقترح مقاسك (الطول + الوزن) ↗
            </button>
          </div>
        </details>

        <details>
          <summary>
            <span>SHIPPING &amp; RETURNS — الشحن</span>
            <i>+</i>
          </summary>
          <div className="pdp-accordion-body">
            <p>{shipCopy}</p>
            <p>تتم التجهيزات خلال 24–48 ساعة، والاستبدال متاح خلال 14 يومًا بشرط أن تكون القطعة بحالتها الأصلية.</p>
            <p>{payCopy}</p>
          </div>
        </details>
      </div>

      <SizeGuideDialog
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        product={product}
        onSelect={(s) => {
          if (!product.sizes.includes(s)) return;
          setSize(s);
          setQty((q) => Math.max(1, Math.min(q, product.stock[s] ?? 1)));
          setError('');
          setAdded(false);
        }}
      />
    </div>
  );
}
