'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MEASUREMENT_LIMITS,
  SIZE_GUIDE,
  SIZE_GUIDE_LABELS,
  SIZE_RANK,
  SIZE_TIPS,
  nearestAvailableSize,
  recommendSize,
} from '@/lib/size-guide';
import type { PublicProduct } from '@/lib/product-types';

/**
 * Size guide quick view: the product's own measurement table plus a live
 * height/weight size recommendation. Portal dialog with the same a11y
 * contract as the cart drawer (focus trap, Escape, return focus, body lock).
 */
export default function SizeGuideDialog({
  open,
  onClose,
  product,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  product: PublicProduct;
  onSelect?: (size: string) => void;
}) {
  const dialogId = useId();
  const [mounted, setMounted] = useState(false);
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const chosenTimer = useRef<number | null>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) setChosen(null);
  }, [open]);

  useEffect(() => {
    return () => {
      if (chosenTimer.current) window.clearTimeout(chosenTimer.current);
    };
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

  if (!mounted || !open) return null;

  const guide = SIZE_GUIDE[product.sizeLabel] || {};
  const guideRows = Object.entries(guide);
  const sizeInfo = product.sizes.map((s) => {
    const stock = product.stock[s] ?? 0;
    const price =
      product.sizePrices && product.sizePrices[s] !== undefined ? product.sizePrices[s] : product.price;
    return { size: s, stock, price, purchasable: stock > 0 && price > 0 };
  });
  const letteredSizes = product.sizes.filter((s) => SIZE_RANK[s.trim().toUpperCase()] !== undefined);
  const oneSize = letteredSizes.length === 0;

  const hasBoth = height.trim() !== '' && weight.trim() !== '';
  const rec = hasBoth ? recommendSize(Number(height), Number(weight)) : null;
  const rangeError =
    hasBoth && !rec
      ? `أدخل قيمًا داخل النطاق: الطول ${MEASUREMENT_LIMITS.heightMin}–${MEASUREMENT_LIMITS.heightMax} سم والوزن ${MEASUREMENT_LIMITS.weightMin}–${MEASUREMENT_LIMITS.weightMax} كجم.`
      : '';

  // Fit mapping onto what this product actually carries.
  const fitSize = rec ? nearestAvailableSize(rec, product.sizes) : null;
  const fitPurchasable = fitSize ? Boolean(sizeInfo.find((i) => i.size === fitSize)?.purchasable) : false;
  const purchasableSizes = sizeInfo.filter((i) => i.purchasable).map((i) => i.size);
  const altSize = rec && !fitPurchasable ? nearestAvailableSize(rec, purchasableSizes) : null;
  const chooseSize = fitPurchasable ? fitSize : altSize;

  const snapNote =
    rec && fitSize && fitSize.trim().toUpperCase() !== rec
      ? `القطعة لا تتوفر بمقاس ${rec} — الأقرب لقياسك هو ${fitSize}.`
      : '';
  const soldNote =
    rec && fitSize && !fitPurchasable
      ? altSize
        ? `مقاس ${fitSize} نفد حاليًا. أقرب مقاس متاح هو ${altSize}.`
        : 'نفدت الكمية حاليًا من هذه القطعة.'
      : '';

  function choose(size: string) {
    if (chosen) return;
    setChosen(size);
    onSelect?.(size);
    chosenTimer.current = window.setTimeout(() => {
      setChosen(null);
      onClose();
    }, 560);
  }

  return createPortal(
    <div className="sgq-root" dir="rtl">
      <div className="sgq-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        id={dialogId}
        className="sgq-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${dialogId}-title`}
      >
        <header className="sgq-head">
          <div>
            <span className="sgq-kicker">SNAKE / SIZE GUIDE</span>
            <h2 id={`${dialogId}-title`} className="sgq-title">
              دليل المقاسات — {product.name}
            </h2>
          </div>
          <button ref={closeRef} type="button" className="sgq-close" aria-label="إغلاق دليل المقاسات" onClick={onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="sgq-body">
          {oneSize ? (
            <p className="sgq-note">هذه القطعة متاحة بمقاس واحد (ONE SIZE) — لا حاجة لاختيار مقاس.</p>
          ) : (
            <section className="sgq-section" aria-label="اقتراح المقاس">
              <div className="sgq-section-head">
                <span className="sgq-label">اقتراح المقاس</span>
                <span className="sgq-label-hint">بدون مغادرة الصفحة</span>
              </div>
              <div className="sgq-fields">
                <label className="sgq-field">
                  <span>الطول (سم)</span>
                  <input
                    className="sgq-input"
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    min={MEASUREMENT_LIMITS.heightMin}
                    max={MEASUREMENT_LIMITS.heightMax}
                    placeholder="175"
                    value={height}
                    onChange={(e) => setHeight(e.target.value)}
                    aria-describedby={rangeError ? `${dialogId}-range` : undefined}
                    aria-invalid={rangeError ? true : undefined}
                  />
                </label>
                <label className="sgq-field">
                  <span>الوزن (كجم)</span>
                  <input
                    className="sgq-input"
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    min={MEASUREMENT_LIMITS.weightMin}
                    max={MEASUREMENT_LIMITS.weightMax}
                    placeholder="78"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    aria-describedby={rangeError ? `${dialogId}-range` : undefined}
                    aria-invalid={rangeError ? true : undefined}
                  />
                </label>
              </div>
              {rangeError && (
                <p className="sgq-range-error" id={`${dialogId}-range`} role="alert">
                  {rangeError}
                </p>
              )}

              <div
                key={rec ? chooseSize || fitSize || rec : 'empty'}
                className={`sgq-result${rec ? ' is-ready' : ''}`}
                aria-live="polite"
              >
                {rec ? (
                  <>
                    <div className="sgq-result-size">
                      <span className="sgq-result-label">مقاسك المتوقع</span>
                      <b>{fitSize || rec}</b>
                    </div>
                    {snapNote && <p className="sgq-result-note">{snapNote}</p>}
                    {soldNote && <p className="sgq-result-note">{soldNote}</p>}
                    {chooseSize && onSelect ? (
                      <button
                        type="button"
                        className={`sgq-apply${chosen ? ' is-chosen' : ''}`}
                        disabled={Boolean(chosen)}
                        onClick={() => choose(chooseSize)}
                      >
                        {chosen ? 'تم اختيار المقاس ✓' : `اختيار المقاس ${chooseSize}`}
                        {!chosen && chooseSize !== fitSize && fitSize ? ` بدلًا من ${fitSize} (نفد)` : ''}
                      </button>
                    ) : null}
                    <p className="sgq-result-fine">
                      اقتراح تقديري (الوزن له الأثر الأكبر في القصّات الواسعة). راجع الجدول أدناه قبل التأكيد.
                    </p>
                  </>
                ) : (
                  <p className="sgq-result-empty">اكتب طولك ووزنك لنقترح المقاس المناسب فورًا.</p>
                )}
              </div>
            </section>
          )}

          {guideRows.length > 0 ? (
            <section className="sgq-section" aria-label="جدول مقاسات القطعة">
              <div className="sgq-section-head">
                <span className="sgq-label">
                  {SIZE_GUIDE_LABELS[product.sizeLabel] || product.sizeLabel} — {product.sizeLabel}
                </span>
                <span className="sgq-label-hint">العرض × الطول (سم)</span>
              </div>
              <table className="pdp-size-table sgq-table">
                <thead>
                  <tr>
                    <th>SIZE</th>
                    <th>WIDTH × LENGTH (CM)</th>
                  </tr>
                </thead>
                <tbody>
                  {guideRows.map(([s, val]) => (
                    <tr key={s} className={fitSize && s === fitSize ? 'sgq-is-rec' : undefined}>
                      <td>{s}</td>
                      <td>{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : (
            <section className="sgq-section" aria-label="جدول مقاسات القطعة">
              <div className="sgq-section-head">
                <span className="sgq-label">{SIZE_GUIDE_LABELS[product.sizeLabel] || product.sizeLabel}</span>
              </div>
              <p className="sgq-note">
                لم يُنشر جدول قياس منفصل لهذه القطعة بعد — استخدم الاقتراح بالطول والوزن، أو تواصل معنا قبل الطلب.
              </p>
            </section>
          )}

          <section className="sgq-section sgq-section--last" aria-label="طريقة القياس">
            <div className="sgq-section-head">
              <span className="sgq-label">طريقة القياس</span>
            </div>
            <ul className="sgq-tips">
              {SIZE_TIPS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <Link className="st-link sgq-all-link" href="/size-guide">
              كل جداول المقاسات ↗
            </Link>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
