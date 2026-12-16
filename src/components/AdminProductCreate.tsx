'use client';

import { useEffect, useState } from 'react';
import type { AdminProduct } from '@/lib/admin-types';

type SizeRow = { key: string; size: string; stock: string };

let sizeRowId = 0;
function nextSizeRow(size = '', stock = '0'): SizeRow {
  sizeRowId += 1;
  return { key: `new-size-${sizeRowId}`, size, stock };
}

export default function AdminProductCreate({
  onCreated,
  onClose,
  onFlash,
}: {
  onCreated: (product: AdminProduct) => void;
  onClose: () => void;
  onFlash: (message: string) => void;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [type, setType] = useState('piece');
  const [code, setCode] = useState('');
  const [sizeLabel, setSizeLabel] = useState('PIECE');
  const [sub, setSub] = useState('');
  const [blurb, setBlurb] = useState('');
  const [care, setCare] = useState('');
  const [badge, setBadge] = useState('DROP 01');
  const [price, setPrice] = useState('0');
  const [variants, setVariants] = useState('#111111');
  const [images, setImages] = useState('');
  const [active, setActive] = useState(true);
  const [hot, setHot] = useState(false);
  const [sizes, setSizes] = useState<SizeRow[]>(() => [
    nextSizeRow('M', '0'),
    nextSizeRow('L', '0'),
    nextSizeRow('XL', '0'),
  ]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  function updateSize(index: number, field: 'size' | 'stock', value: string) {
    setSizes((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  }

  function addSize() {
    setSizes((prev) => [...prev, nextSizeRow('', '0')]);
  }

  function removeSize(index: number) {
    if (sizes.length <= 1) {
      setError('يجب أن يبقى مقاس واحد على الأقل');
      return;
    }
    setSizes((prev) => prev.filter((_, i) => i !== index));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('اسم المنتج مطلوب (حرفان على الأقل)');
      return;
    }
    const priceNumber = Number(price.trim() === '' ? 0 : price);
    if (!Number.isInteger(priceNumber) || priceNumber < 0 || priceNumber > 10_000_000) {
      setError('السعر يجب أن يكون رقمًا صحيحًا من 0 إلى 10,000,000');
      return;
    }
    const variantList = variants
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
    if (!variantList.length || variantList.some((v) => !/^#[0-9a-f]{6}$/.test(v))) {
      setError('الألوان يجب أن تكون بصيغة HEX مثل #111111 (مفصولة بفاصلة)');
      return;
    }
    if (new Set(variantList).size !== variantList.length) {
      setError('لا يمكن تكرار نفس اللون');
      return;
    }
    const imageList = images
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean);
    if (!imageList.length) {
      setError('أضف صورة واحدة على الأقل للمنتج');
      return;
    }
    if (imageList.some((src) => !src.startsWith('/img/') && !/^https?:\/\//i.test(src))) {
      setError('مسار كل صورة يجب أن يبدأ بـ /img/ أو يكون رابطًا مباشرًا http(s)');
      return;
    }
    const parsedSizes = sizes.map((row) => ({
      size: row.size.trim().toUpperCase(),
      stock: Number(row.stock.trim() === '' ? NaN : row.stock),
    }));
    if (parsedSizes.some((s) => !/^[A-Z0-9]{1,6}$/.test(s.size))) {
      setError('المقاس يجب أن يكون حروفًا أو أرقامًا إنجليزية (مثل S أو M أو XL)');
      return;
    }
    if (parsedSizes.some((s) => !Number.isInteger(s.stock) || s.stock < 0 || s.stock > 999)) {
      setError('المخزون يجب أن يكون رقمًا صحيحًا من 0 إلى 999');
      return;
    }
    if (new Set(parsedSizes.map((s) => s.size)).size !== parsedSizes.length) {
      setError('لا يمكن تكرار نفس المقاس');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          slug: slug.trim(),
          nameAr: nameAr.trim(),
          type: type.trim() || 'piece',
          code: code.trim(),
          sizeLabel: sizeLabel.trim() || 'PIECE',
          sub: sub.trim(),
          blurb: blurb.trim(),
          care: care.trim(),
          badge: badge.trim() || null,
          price: priceNumber,
          active,
          hot,
          variants: variantList,
          images: imageList,
          sizes: parsedSizes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.product) {
        throw new Error(typeof data.error === 'string' ? data.error : 'تعذّر إضافة المنتج');
      }
      const product = data.product as AdminProduct;
      onCreated(product);
      onFlash('تمت إضافة المنتج ونشره على الموقع فورًا');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إضافة المنتج');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="ap-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="ap-modal ap-modal--wide ap-product-create" role="dialog" aria-modal="true" aria-label="إضافة منتج جديد">
        <div className="ap-modal-head">
          <div>
            <span className="ap-kicker">NEW PRODUCT</span>
            <h2>إضافة منتج جديد</h2>
          </div>
          <button type="button" className="ap-close" onClick={onClose} aria-label="إغلاق" disabled={busy}>
            ×
          </button>
        </div>
        <form onSubmit={(e) => void submit(e)} noValidate>
          <div className="ap-modal-body">
            <div className="ap-details-grid">
              <div className="ap-field">
                <label htmlFor="new-name">الاسم على الموقع (EN) *</label>
                <input
                  id="new-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                  placeholder="New Snake Hoodie"
                />
              </div>
              <div className="ap-field">
                <label htmlFor="new-nameAr">الاسم بالعربية</label>
                <input
                  id="new-nameAr"
                  dir="rtl"
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  maxLength={100}
                  placeholder="هودي جديد"
                />
              </div>
              <div className="ap-field">
                <label htmlFor="new-slug">الرابط المختصر (slug)</label>
                <input
                  id="new-slug"
                  dir="ltr"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  maxLength={80}
                  placeholder="يتولّد تلقائيًا من الاسم"
                />
              </div>
              <div className="ap-field">
                <label htmlFor="new-code">كود المنتج</label>
                <input
                  id="new-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={40}
                  placeholder="يتولّد تلقائيًا"
                />
              </div>
              <div className="ap-field">
                <label htmlFor="new-type">التصنيف (TYPE)</label>
                <input id="new-type" value={type} onChange={(e) => setType(e.target.value)} maxLength={30} />
              </div>
              <div className="ap-field">
                <label htmlFor="new-sizeLabel">نوع المقاس (SIZE LABEL)</label>
                <input
                  id="new-sizeLabel"
                  value={sizeLabel}
                  onChange={(e) => setSizeLabel(e.target.value)}
                  maxLength={40}
                  placeholder="ZIP HOODIE / SET"
                />
              </div>
              <div className="ap-field">
                <label htmlFor="new-price">السعر (EGP)</label>
                <input
                  id="new-price"
                  type="number"
                  min={0}
                  max={10000000}
                  step={1}
                  inputMode="numeric"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
                <p className="ap-hint">القيمة 0 تعني ظهور «السعر قريبًا» وإيقاف الشراء مؤقتًا.</p>
              </div>
              <div className="ap-field">
                <label htmlFor="new-badge">الشارة</label>
                <input
                  id="new-badge"
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  maxLength={60}
                  placeholder="DROP 01"
                />
              </div>
              <div className="ap-field ap-field--full">
                <label htmlFor="new-variants">ألوان المنتج (HEX مفصولة بفاصلة)</label>
                <input
                  id="new-variants"
                  value={variants}
                  onChange={(e) => setVariants(e.target.value)}
                  maxLength={140}
                  placeholder="#111111"
                  dir="ltr"
                />
              </div>
              <div className="ap-field ap-field--full">
                <label htmlFor="new-images">صور المنتج (رابط صورة في كل سطر) *</label>
                <textarea
                  id="new-images"
                  rows={3}
                  className="st-textarea"
                  value={images}
                  onChange={(e) => setImages(e.target.value)}
                  placeholder={'/img/shed/black.webp\n/img/shed/gray.webp'}
                  dir="ltr"
                />
                <p className="ap-hint">أول صورة هي الأساسية وتظهر في قوائم المتجر.</p>
              </div>
              <div className="ap-field ap-field--full">
                <label htmlFor="new-sub">الوصف المختصر</label>
                <input id="new-sub" dir="rtl" value={sub} onChange={(e) => setSub(e.target.value)} maxLength={200} />
              </div>
              <div className="ap-field ap-field--full">
                <label htmlFor="new-blurb">الوصف الكامل</label>
                <textarea
                  id="new-blurb"
                  dir="rtl"
                  rows={3}
                  className="st-textarea"
                  value={blurb}
                  onChange={(e) => setBlurb(e.target.value)}
                  maxLength={2000}
                />
              </div>
              <div className="ap-field ap-field--full">
                <label htmlFor="new-care">تعليمات العناية</label>
                <input id="new-care" dir="rtl" value={care} onChange={(e) => setCare(e.target.value)} maxLength={300} />
              </div>

              <div className="ap-field ap-field--full">
                <div className="ap-sizes-head">
                  <span>المقاسات والمخزون *</span>
                  <button type="button" className="ap-mini-btn" onClick={addSize}>
                    + إضافة مقاس
                  </button>
                </div>
                <div className="ap-size-list">
                  {sizes.map((row, i) => (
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
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="ap-field ap-field--full">
                <div className="ap-check-row">
                  <label className="ap-check">
                    <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                    نشر المنتج على الموقع
                  </label>
                  <label className="ap-check">
                    <input type="checkbox" checked={hot} onChange={(e) => setHot(e.target.checked)} />
                    تمييز المنتج في المقدمة
                  </label>
                </div>
              </div>
            </div>

            {error && (
              <div className="st-error" role="alert">
                {error}
              </div>
            )}
          </div>
          <div className="ap-modal-foot">
            <button className="st-btn st-btn--ghost st-btn--sm" type="button" onClick={onClose} disabled={busy}>
              إلغاء
            </button>
            <button className="st-btn st-btn--sm ap-create-submit" type="submit" disabled={busy}>
              {busy ? 'جاري الإضافة…' : 'إضافة المنتج'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
