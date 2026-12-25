'use client';

import { createPortal } from 'react-dom';
import { useEffect, useId, useRef, useState } from 'react';
import {
  addToCart,
  getCart,
  openCartDrawer,
  type CartLine,
} from '@/lib/cart-client';
import { normalizeCartColor } from '@/lib/cart-validate';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';
import { trackMetaEvent } from '@/lib/meta-client';
import SizeGuideDialog from './SizeGuideDialog';
import type { PublicProduct } from '@/lib/product-types';

const FALLBACK_IMAGE = '/img/shed/burgundy.webp';

function existingQty(productId: string, size: string, color: string) {
  return getCart()
    .filter(
      (l) =>
        l.productId === productId &&
        l.size.toUpperCase() === size.toUpperCase() &&
        normalizeCartColor(l.color) === normalizeCartColor(color),
    )
    .reduce((sum, l) => sum + (Number(l.qty) || 0), 0);
}

function sizeLabel(stock: number) {
  return stock <= 0 ? 'SOLD' : stock <= 3 ? `${stock} LEFT` : 'IN STOCK';
}

export default function QuickAdd({ product }: { product: PublicProduct }) {
  const panelId = useId();
  const variants = product.variants?.length ? product.variants : [''];
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState(variants[0] || '');
  const [size, setSize] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstAvailableRef = useRef<HTMLButtonElement | null>(null);
  const addedTimer = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    return () => {
      if (addedTimer.current) window.clearTimeout(addedTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => firstAvailableRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const sizePrice = (s: string) =>
    product.sizePrices && product.sizePrices[s] !== undefined ? product.sizePrices[s] : product.price;
  const sizeInfo = product.sizes.map((s) => {
    const stock = product.stock[s] ?? 0;
    const price = sizePrice(s);
    return { size: s, stock, price, purchasable: stock > 0 && price > 0 };
  });
  const anyPriced = sizeInfo.some((s) => s.price > 0) || product.price > 0;
  const anyPurchasable = sizeInfo.some((s) => s.purchasable);
  const firstAvailableSize = sizeInfo.find((s) => s.purchasable)?.size;
  const unavailableLabel = !anyPriced ? 'PRICE SOON — السعر قريبًا' : 'SOLD OUT — غير متوفر';

  function toggle() {
    if (!anyPurchasable) return;
    setAdded(false);
    setError('');
    setOpen((v) => !v);
  }

  async function confirmAdd() {
    if (busy) return;
    if (!size) {
      setError('اختر المقاس أولًا.');
      return;
    }
    const info = sizeInfo.find((s) => s.size === size);
    if (!info || !info.purchasable) {
      setError('هذا المقاس غير متوفر حاليًا.');
      return;
    }
    if (existingQty(product.id, size, color) >= 9) {
      setError('الحد الأقصى 9 قطع لكل مقاس.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const desired = existingQty(product.id, size, color) + 1;
      const res = await fetch('/api/cart/validate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: [{ productId: product.id, size, color, qty: desired }],
        }),
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; lines?: Array<Record<string, unknown>> }
        | null;
      if (!res.ok || !data?.ok || !Array.isArray(data.lines)) {
        throw new Error(data?.error || 'تعذّر التحقق من المخزون الآن. حاول مرة أخرى.');
      }
      const result = data.lines.find(
        (l) =>
          l.productId === product.id &&
          String(l.size || '').toUpperCase() === size.toUpperCase() &&
          normalizeCartColor(String(l.color || '')) === normalizeCartColor(color),
      );
      if (!result) throw new Error('تعذّر التحقق من المخزون الآن. حاول مرة أخرى.');
      if (!result.ok) {
        setError(String(result.reason || 'المنتج غير متاح حاليًا.'));
        return;
      }
      if (typeof result.price !== 'number' || result.price <= 0) {
        setError('السعر غير محدد حاليًا — سيتم الإعلان عنه قريبًا.');
        return;
      }
      const stock = Number(result.stock) || 0;
      const maxQty = Math.max(1, Math.min(9, Number(result.maxQty) || 0));
      if (stock <= 0 || maxQty <= 0) {
        setError(`المقاس ${size} غير متوفر حاليًا.`);
        return;
      }
      if (desired > maxQty) {
        setError(
          maxQty >= 9
            ? 'الحد الأقصى 9 قطع لكل مقاس.'
            : `المتوفر من المقاس ${size} هو ${maxQty} قطعة فقط.`,
        );
        return;
      }
      // Re-read the cart in case another surface added to the same line while we awaited.
      const latestExisting = existingQty(product.id, size, color);
      if (latestExisting + 1 > maxQty) {
        setError(`المتوفر من المقاس ${size} هو ${maxQty} قطعة فقط.`);
        return;
      }

      const price = result.price;
      const colorIndex = variants.indexOf(color);
      const image =
        (typeof result.image === 'string' && result.image) ||
        (colorIndex >= 0 && product.images[colorIndex]) ||
        product.images[0] ||
        product.frames[0] ||
        FALLBACK_IMAGE;
      const line: Omit<CartLine, 'qty'> = {
        productId: product.id,
        slug: (typeof result.slug === 'string' && result.slug) || product.slug,
        name: (typeof result.name === 'string' && result.name) || product.name,
        nameAr: (typeof result.nameAr === 'string' && result.nameAr) || product.nameAr,
        size: (typeof result.size === 'string' && result.size) || size,
        color,
        price,
        image,
      };
      addToCart(line, 1);
      trackMetaEvent('AddToCart', {
        content_type: 'product',
        content_ids: [product.id],
        content_name: product.name,
        contents: [{ id: product.id, quantity: 1, item_price: Number(price.toFixed(2)) }],
        value: Number(price.toFixed(2)),
        currency: 'EGP',
      });
      setAdded(true);
      setOpen(false);
      setSize(null);
      openCartDrawer();
      if (addedTimer.current) window.clearTimeout(addedTimer.current);
      addedTimer.current = window.setTimeout(() => setAdded(false), 2200);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'تعذّر التحقق من المخزون الآن. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`qa${open ? ' is-open' : ''}${added ? ' is-added' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          toggleRef.current?.focus();
        }
      }}
    >
      {!anyPurchasable ? (
        <button type="button" className="qa-toggle" disabled aria-disabled="true">
          {unavailableLabel}
        </button>
      ) : (
        <button
          ref={toggleRef}
          type="button"
          className="qa-toggle"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-label={`${added ? 'تمت الإضافة' : 'إضافة سريعة'} — ${product.name}`}
          onClick={toggle}
        >
          <span>{added ? 'ADDED ✓' : 'QUICK ADD'}</span>
          <span lang="ar">{added ? 'تمت الإضافة' : 'إضافة سريعة'}</span>
        </button>
      )}

      {open && anyPurchasable && mounted &&
        createPortal(
          <div className="qa-backdrop" onClick={() => setOpen(false)}>
            <div
              id={panelId}
              className="qa-panel"
              role="dialog"
              aria-modal="true"
              aria-label={`إضافة سريعة — ${product.name}`}
              onClick={(event) => event.stopPropagation()}
            >
          {variants.length > 1 && (
            <div className="qa-row">
              <span className="qa-label">
                COLOUR — اللون <b>{colorName(color)}</b>
              </span>
              <div className="qa-colors" role="group" aria-label={`اللون — ${product.name}`}>
                {variants.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="qa-color"
                    style={{ background: c }}
                    aria-pressed={color === c}
                    aria-label={colorName(c)}
                    title={colorName(c)}
                    onClick={() => {
                      setColor(c);
                      setError('');
                      const colorIndex = variants.indexOf(c);
                      const image =
                        (colorIndex >= 0 && product.images[colorIndex]) ||
                        product.images[0] ||
                        product.frames[0] ||
                        FALLBACK_IMAGE;
                      window.dispatchEvent(
                        new CustomEvent('snake:product-color', {
                          detail: { productId: product.id, image },
                        }),
                      );
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="qa-row">
            <span className="qa-label">
              SIZE — المقاس {size ? <b>{size}</b> : <b className="qa-label-hint">مطلوب</b>}
            </span>
            <div className="qa-sizes" role="group" aria-label={`المقاس — ${product.name}`}>
              {sizeInfo.map((s) => {
                const disabled = !s.purchasable;
                return (
                  <button
                    key={s.size}
                    ref={
                      s.size === firstAvailableSize
                        ? (el) => {
                            firstAvailableRef.current = el;
                          }
                        : undefined
                    }
                    type="button"
                    className={`qa-size${disabled ? ' is-sold' : ''}`}
                    aria-pressed={size === s.size}
                    disabled={disabled}
                    aria-label={`المقاس ${s.size} — ${
                      s.price <= 0 ? 'السعر قريبًا' : sizeLabel(s.stock)
                    }`}
                    onClick={() => {
                      setSize(size === s.size ? null : s.size);
                      setError('');
                    }}
                  >
                    <b>{s.size}</b>
                    <small>{s.price <= 0 ? 'PRICE SOON' : sizeLabel(s.stock)}</small>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="qa-guide">
            <button type="button" className="qa-guide-link" onClick={() => setGuideOpen(true)}>
              SIZE GUIDE — اقترح مقاسك ↗
            </button>
          </div>

          {error && (
            <p className="qa-error" role="alert">
              {error}
            </p>
          )}

          <div className="qa-submit-row">
            <span className="qa-hint">
              {size ? `SIZE ${size} · ${egp(sizeInfo.find((s) => s.size === size)?.price ?? product.price)}` : 'اختر المقاس أولًا'}
            </span>
            <button
              type="button"
              className="qa-confirm"
              disabled={!size || busy}
              aria-label={`أضف ${product.name} إلى السلة`}
              onClick={confirmAdd}
            >
              {busy ? 'Checking…' : 'ADD — أضف'}
            </button>
          </div>
        </div>
        </div>,
        document.body,
      )}

      <SizeGuideDialog
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        product={product}
        onSelect={(s) => {
          if (!product.sizes.includes(s)) return;
          setSize(s);
          setError('');
        }}
      />
    </div>
  );
}
