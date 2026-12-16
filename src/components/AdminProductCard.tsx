'use client';

import { useState } from 'react';
import type { AdminProduct } from '@/lib/admin-types';

type SizeDraft = { key: string; size: string; stock: string };

type Draft = {
  name: string;
  nameAr: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  price: string;
  variants: string;
  badge: string;
  care: string;
  images: string;
  sizes: SizeDraft[];
};

function draftFromProduct(p: AdminProduct): Draft {
  return {
    name: p.name,
    nameAr: p.nameAr,
    type: p.type,
    code: p.code,
    sizeLabel: p.sizeLabel,
    sub: p.sub,
    blurb: p.blurb,
    price: String(p.price),
    variants: p.variants.join(', '),
    badge: p.badge,
    care: p.care,
    images: (p.images.length ? p.images : p.image ? [p.image] : []).join('\n'),
    sizes: p.sizes.map((s, i) => ({
      key: `${p.id}-${s.size}-${i}`,
      size: s.size,
      stock: String(s.stock),
    })),
  };
}

function parsePrice(raw: string): number | null {
  const trimmed = raw.trim();
  const n = Number(trimmed === '' ? 0 : trimmed);
  if (!Number.isInteger(n) || n < 0 || n > 10_000_000) return null;
  return n;
}

export default function AdminProductCard({
  product,
  onSaved,
  onFlash,
  onDelete,
}: {
  product: AdminProduct;
  onSaved: (product: AdminProduct) => void;
  onFlash: (message: string) => void;
  onDelete: (product: AdminProduct) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromProduct(product));
  const [saving, setSaving] = useState(false);
  const [priceSaving, setPriceSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  async function patch(body: Record<string, unknown>): Promise<AdminProduct> {
    const res = await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.product) {
      throw new Error(typeof data.error === 'string' ? data.error : 'تعذّر حفظ التعديلات');
    }
    return data.product as AdminProduct;
  }

  function markSaved(message: string) {
    setSaved(message);
    onFlash(message);
    window.setTimeout(() => setSaved(''), 2200);
  }

  async function savePrice() {
    if (priceSaving || saving) return;
    const price = parsePrice(draft.price);
    if (price === null) {
      setError('السعر يجب أن يكون رقمًا صحيحًا من 0 إلى 10,000,000');
      return;
    }
    setError('');
    setPriceSaving(true);
    try {
      const updated = await patch({ id: product.id, price });
      setDraft((d) => ({ ...d, price: String(updated.price) }));
      onSaved(updated);
      markSaved(updated.price > 0 ? 'تم حفظ السعر ونشره على الموقع' : 'تم حفظ السعر — المنتج يظهر «السعر قريبًا»');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر حفظ السعر');
    } finally {
      setPriceSaving(false);
    }
  }

  async function toggleActive() {
    if (statusBusy) return;
    setStatusBusy(true);
    setError('');
    try {
      const updated = await patch({ id: product.id, active: !product.active });
      onSaved(updated);
      markSaved(updated.active ? 'تم نشر المنتج على الموقع' : 'تم إخفاء المنتج من الموقع');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحديث حالة النشر');
    } finally {
      setStatusBusy(false);
    }
  }

  async function toggleHot() {
    if (statusBusy) return;
    setStatusBusy(true);
    setError('');
    try {
      const updated = await patch({ id: product.id, hot: !product.hot });
      onSaved(updated);
      markSaved(updated.hot ? 'تم تمييز المنتج في المقدمة' : 'تم إلغاء تمييز المنتج');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحديث حالة التمييز');
    } finally {
      setStatusBusy(false);
    }
  }

  function setField<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    if (saved) setSaved('');
  }

  function updateSize(index: number, field: 'size' | 'stock', value: string) {
    setDraft((d) => ({
      ...d,
      sizes: d.sizes.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }));
    if (saved) setSaved('');
  }

  function addSize() {
    setDraft((d) => ({
      ...d,
      sizes: [
        ...d.sizes,
        { key: `new-${Date.now()}-${Math.random().toString(36).slice(2)}`, size: '', stock: '0' },
      ],
    }));
  }

  function removeSize(index: number) {
    if (draft.sizes.length <= 1) {
      setError('يجب أن يبقى مقاس واحد على الأقل');
      return;
    }
    setError('');
    setDraft((d) => ({ ...d, sizes: d.sizes.filter((_, i) => i !== index) }));
  }

  async function saveAll() {
    if (saving || priceSaving) return;
    setError('');

    const price = parsePrice(draft.price);
    if (price === null) {
      setError('السعر يجب أن يكون رقمًا صحيحًا من 0 إلى 10,000,000');
      return;
    }
    if (!draft.sizes.length) {
      setError('أضف مقاسًا واحدًا على الأقل');
      return;
    }
    const sizes = draft.sizes.map((row) => ({
      size: row.size.trim().toUpperCase(),
      stock: Number(row.stock.trim() === '' ? NaN : row.stock),
    }));
    if (sizes.some((s) => !/^[A-Z0-9]{1,6}$/.test(s.size))) {
      setError('المقاس يجب أن يكون حروفًا أو أرقامًا إنجليزية (مثل S أو M أو XL)');
      return;
    }
    if (sizes.some((s) => !Number.isInteger(s.stock) || s.stock < 0 || s.stock > 999)) {
      setError('المخزون يجب أن يكون رقمًا صحيحًا من 0 إلى 999');
      return;
    }
    if (new Set(sizes.map((s) => s.size)).size !== sizes.length) {
      setError('لا يمكن تكرار نفس المقاس');
      return;
    }
    const variants = draft.variants
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
    if (!variants.length || variants.some((v) => !/^#[0-9a-f]{6}$/.test(v))) {
      setError('الألوان يجب أن تكون بصيغة HEX مثل #111111 (يمكن إضافة أكثر من لون مفصولة بفاصلة)');
      return;
    }
    if (new Set(variants).size !== variants.length) {
      setError('لا يمكن تكرار نفس اللون');
      return;
    }
    const images = draft.images
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean);
    if (!images.length) {
      setError('أضف صورة واحدة على الأقل للمنتج');
      return;
    }
    if (images.length > 12) {
      setError('الحد الأقصى 12 صورة للمنتج');
      return;
    }
    if (images.some((src) => !src.startsWith('/img/') && !/^https?:\/\//i.test(src))) {
      setError('مسار كل صورة يجب أن يبدأ بـ /img/ أو يكون رابطًا مباشرًا http(s)');
      return;
    }
    const required: [string, string][] = [
      [draft.name, 'الاسم على الموقع'],
      [draft.code, 'كود المنتج'],
      [draft.sizeLabel, 'نوع المقاس'],
      [draft.type, 'التصنيف'],
    ];
    const missing = required.find(([value]) => !value.trim());
    if (missing) {
      setError(`حقل «${missing[1]}» مطلوب`);
      return;
    }

    setSaving(true);
    try {
      const updated = await patch({
        id: product.id,
        name: draft.name.trim(),
        nameAr: draft.nameAr.trim(),
        type: draft.type.trim(),
        code: draft.code.trim(),
        sizeLabel: draft.sizeLabel.trim(),
        sub: draft.sub.trim(),
        blurb: draft.blurb.trim(),
        care: draft.care.trim(),
        badge: draft.badge.trim() || null,
        variants,
        images,
        price,
        sizes,
      });
      setDraft(draftFromProduct(updated));
      onSaved(updated);
      markSaved('تم حفظ التعديلات — ظهرت على الموقع فورًا');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر حفظ التعديلات');
    } finally {
      setSaving(false);
    }
  }

  const priceValue = parsePrice(draft.price);
  const priceSoon = priceValue === 0;
  const draftVariants = draft.variants
    .split(',')
    .map((v) => v.trim())
    .filter((v) => /^#[0-9a-fA-F]{6}$/.test(v));
  const draftImages = draft.images
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean);
  const previewImage = draftImages[0] || product.image || '/img/brand/snake-logo-black-mark.png';

  return (
    <article className="ap-card" data-product-id={product.id}>
      <div className="ap-head">
        <div className="ap-thumb">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewImage}
            alt={product.name}
            onError={(e) => {
              e.currentTarget.src = '/img/brand/snake-logo-black-mark.png';
            }}
          />
        </div>

        <div className="ap-title">
          <div className="ap-kicker">
            {product.code} · {product.slug}
          </div>
          <h3>{product.name}</h3>
          <div className="ap-badges">
            <span className={product.active ? 'is-live' : 'is-hidden'}>
              {product.active ? 'منشور على الموقع' : 'مخفي من الموقع'}
            </span>
            {product.hot && <span>مميز في المقدمة</span>}
            {priceSoon && <span className="is-warn">السعر غير محدد</span>}
          </div>
        </div>

        <div className="ap-status-actions">
          <button
            type="button"
            className={product.active ? 'st-btn st-btn--ghost st-btn--sm' : 'st-btn st-btn--sm'}
            onClick={toggleActive}
            disabled={statusBusy}
          >
            {product.active ? 'إخفاء من الموقع' : 'نشر على الموقع'}
          </button>
          <button
            type="button"
            className="st-btn st-btn--ghost st-btn--sm"
            onClick={toggleHot}
            disabled={statusBusy}
          >
            {product.hot ? 'إلغاء التمييز' : 'تمييز في المقدمة'}
          </button>
          <button
            type="button"
            className="st-btn st-btn--danger st-btn--sm ap-delete-product"
            onClick={() => onDelete(product)}
            disabled={statusBusy}
          >
            حذف المنتج
          </button>
          {product.active && (
            <a className="ap-link" href={`/product/${product.slug}`} target="_blank" rel="noreferrer">
              فتح صفحة المنتج ↗
            </a>
          )}
        </div>
      </div>

      <div className="ap-quick">
        <div className="ap-field ap-price-field">
          <label htmlFor={`price-${product.id}`}>السعر (EGP)</label>
          <div className="ap-price-row">
            <input
              id={`price-${product.id}`}
              type="number"
              min={0}
              max={10000000}
              step={1}
              inputMode="numeric"
              value={draft.price}
              onChange={(e) => setField('price', e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void savePrice();
                }
              }}
            />
            <button
              className="st-btn st-btn--sm"
              type="button"
              onClick={() => void savePrice()}
              disabled={priceSaving || saving}
            >
              {priceSaving ? '…' : 'حفظ السعر'}
            </button>
          </div>
          <p className="ap-hint">
            {priceSoon
              ? 'القيمة 0 تعني ظهور «السعر قريبًا» وإيقاف الشراء حتى تحدده.'
              : 'بعد الحفظ يظهر السعر للعملاء فورًا على الموقع.'}
          </p>
        </div>

        <div className="ap-field ap-sizes-field">
          <div className="ap-sizes-head">
            <span>المقاسات والمخزون</span>
            <button type="button" className="ap-mini-btn" onClick={addSize}>
              + إضافة مقاس
            </button>
          </div>
          <div className="ap-size-list">
            {draft.sizes.map((row, i) => (
              <div className="ap-size-item" key={row.key}>
                <input
                  aria-label="المقاس"
                  value={row.size}
                  onChange={(e) => updateSize(i, 'size', e.target.value)}
                  maxLength={6}
                  placeholder="M"
                />
                <input
                  aria-label="المخزون"
                  type="number"
                  min={0}
                  max={999}
                  value={row.stock}
                  onChange={(e) => updateSize(i, 'stock', e.target.value)}
                />
                <button
                  type="button"
                  className="ap-remove-size"
                  onClick={() => removeSize(i)}
                  aria-label={`حذف مقاس ${row.size || i + 1}`}
                  title="حذف المقاس"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <p className="ap-hint">اضغط «حفظ كل التعديلات» بعد تعديل المقاسات أو المخزون.</p>
        </div>
      </div>

      <details className="ap-details">
        <summary>تعديل بيانات المنتج والتفاصيل</summary>
        <div className="ap-details-grid">
          <div className="ap-field">
            <label htmlFor={`name-${product.id}`}>الاسم على الموقع (EN)</label>
            <input
              id={`name-${product.id}`}
              value={draft.name}
              onChange={(e) => setField('name', e.target.value)}
              maxLength={100}
            />
          </div>
          <div className="ap-field">
            <label htmlFor={`nameAr-${product.id}`}>الاسم بالعربية</label>
            <input
              id={`nameAr-${product.id}`}
              dir="rtl"
              value={draft.nameAr}
              onChange={(e) => setField('nameAr', e.target.value)}
              maxLength={100}
            />
          </div>
          <div className="ap-field ap-field--full">
            <label htmlFor={`sub-${product.id}`}>الوصف المختصر</label>
            <input
              id={`sub-${product.id}`}
              dir="rtl"
              value={draft.sub}
              onChange={(e) => setField('sub', e.target.value)}
              maxLength={200}
            />
          </div>
          <div className="ap-field ap-field--full">
            <label htmlFor={`blurb-${product.id}`}>الوصف الكامل</label>
            <textarea
              id={`blurb-${product.id}`}
              dir="rtl"
              rows={4}
              className="st-textarea"
              value={draft.blurb}
              onChange={(e) => setField('blurb', e.target.value)}
              maxLength={2000}
            />
          </div>
          <div className="ap-field">
            <label htmlFor={`code-${product.id}`}>كود المنتج</label>
            <input
              id={`code-${product.id}`}
              value={draft.code}
              onChange={(e) => setField('code', e.target.value)}
              maxLength={40}
            />
          </div>
          <div className="ap-field">
            <label htmlFor={`badge-${product.id}`}>الشارة</label>
            <input
              id={`badge-${product.id}`}
              value={draft.badge}
              onChange={(e) => setField('badge', e.target.value)}
              maxLength={60}
              placeholder="DROP 01"
            />
          </div>
          <div className="ap-field">
            <label htmlFor={`sizeLabel-${product.id}`}>نوع المقاس (SIZE LABEL)</label>
            <input
              id={`sizeLabel-${product.id}`}
              value={draft.sizeLabel}
              onChange={(e) => setField('sizeLabel', e.target.value)}
              maxLength={40}
              placeholder="ZIP HOODIE / SET"
            />
          </div>
          <div className="ap-field">
            <label htmlFor={`type-${product.id}`}>التصنيف (TYPE)</label>
            <input
              id={`type-${product.id}`}
              value={draft.type}
              onChange={(e) => setField('type', e.target.value)}
              maxLength={30}
              placeholder="zip / set"
            />
          </div>
          <div className="ap-field ap-field--full">
            <label htmlFor={`variants-${product.id}`}>ألوان المنتج (HEX مفصولة بفاصلة)</label>
            <div className="ap-color-row">
              {draftVariants.length > 0 && (
                <span className="ap-swatch-list" aria-hidden="true">
                  {draftVariants.map((c, i) => (
                    <span key={`${c}-${i}`} className="ap-swatch" style={{ background: c }} />
                  ))}
                </span>
              )}
              <input
                id={`variants-${product.id}`}
                value={draft.variants}
                onChange={(e) => setField('variants', e.target.value)}
                maxLength={140}
                placeholder="#111111, #b9b9b9, #3B0E19"
                dir="ltr"
              />
            </div>
            <p className="ap-hint">
              اللون الأول هو الأساسي. رتّب الألوان بنفس ترتيب صورها؛ إن كان للمنتج لون واحد اترك القيمة واحدة.
            </p>
          </div>
          <div className="ap-field ap-field--full">
            <label htmlFor={`images-${product.id}`}>صور المنتج (رابط صورة في كل سطر)</label>
            <textarea
              id={`images-${product.id}`}
              rows={Math.max(2, draftImages.length)}
              className="st-textarea"
              value={draft.images}
              onChange={(e) => setField('images', e.target.value)}
              placeholder={'/img/shed/black.webp\n/img/shed/gray.webp'}
              dir="ltr"
            />
            <p className="ap-hint">
              أول صورة هي الأساسية وتظهر في قوائم المتجر. أضف صور كل الألوان بنفس ترتيب الألوان في الأعلى.
            </p>
          </div>
          <div className="ap-field ap-field--full">
            <label htmlFor={`care-${product.id}`}>تعليمات العناية</label>
            <input
              id={`care-${product.id}`}
              dir="rtl"
              value={draft.care}
              onChange={(e) => setField('care', e.target.value)}
              maxLength={300}
            />
          </div>
        </div>
      </details>

      {error && (
        <div className="st-error" role="alert">
          {error}
        </div>
      )}

      <div className="ap-foot">
        <span className="ap-foot-note">{saved || 'التعديلات تظهر على الموقع فور الحفظ'}</span>
        <button className="st-btn" type="button" onClick={() => void saveAll()} disabled={saving || priceSaving}>
          {saving ? 'جاري الحفظ…' : 'حفظ كل التعديلات'}
        </button>
      </div>
    </article>
  );
}
