'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, Modal, useDebounced, egp, fmtDateTime } from '@/components/admin/AdminUI';

type SizeRow = {
  size: string;
  stock: number;
  sku?: string | null;
  priceOverride?: number | null;
  costOverride?: number | null;
  image?: string | null;
  active?: boolean;
};
type ProductRow = {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  badge: string;
  care: string;
  price: number;
  cost: number | null;
  compareAtPrice: number | null;
  sku: string | null;
  status: string;
  active: boolean;
  hot: boolean;
  color: string;
  variants: string[];
  images: string[];
  image: string;
  sizes: SizeRow[];
  lowStockLimit: number | null;
  details: Record<string, unknown> | null;
  updatedAt?: string;
  collections?: { id: string; name: string }[];
};
type CollectionOpt = { id: string; name: string };

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'نشط',
  DRAFT: 'مسودة',
  ARCHIVED: 'مؤرشف',
  SCHEDULED: 'مجدول',
};

const SIZE_PRESETS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', 'ONE SIZE', 'FREE'];

type EditorState = {
  id?: string;
  name: string;
  nameAr: string;
  slug: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  badge: string;
  care: string;
  price: string;
  cost: string;
  compareAtPrice: string;
  sku: string;
  status: string;
  hot: boolean;
  lowStockLimit: string;
  variants: string[];
  images: string[];
  sizes: SizeRow[];
  collectionIds: string[];
  detailsText: string;
};

function emptyEditor(): EditorState {
  return {
    name: '',
    nameAr: '',
    slug: '',
    type: 'piece',
    code: '',
    sizeLabel: 'PIECE',
    sub: '',
    blurb: '',
    badge: '',
    care: 'غسيل بارد / عدم استخدام مجفف',
    price: '',
    cost: '',
    compareAtPrice: '',
    sku: '',
    status: 'ACTIVE',
    hot: false,
    lowStockLimit: '3',
    variants: ['#111111'],
    images: [],
    sizes: [{ size: 'M', stock: 5, sku: '', priceOverride: null, costOverride: null, image: '', active: true }],
    collectionIds: [],
    detailsText: '',
  };
}

function toEditor(p: ProductRow, collectionIds: string[]): EditorState {
  return {
    id: p.id,
    name: p.name,
    nameAr: p.nameAr || '',
    slug: p.slug,
    type: p.type || 'piece',
    code: p.code || '',
    sizeLabel: p.sizeLabel || 'PIECE',
    sub: p.sub || '',
    blurb: p.blurb || '',
    badge: p.badge || '',
    care: p.care || '',
    price: String(p.price ?? 0),
    cost: p.cost != null ? String(p.cost) : '',
    compareAtPrice: p.compareAtPrice != null ? String(p.compareAtPrice) : '',
    sku: p.sku || '',
    status: p.status || (p.active ? 'ACTIVE' : 'ARCHIVED'),
    hot: Boolean(p.hot),
    lowStockLimit: p.lowStockLimit != null ? String(p.lowStockLimit) : '',
    variants: p.variants?.length ? p.variants : [p.color || '#111111'],
    images: p.images || [],
    sizes: (p.sizes || []).map((s) => ({ ...s })),
    collectionIds,
    detailsText: p.details ? JSON.stringify(p.details, null, 2) : '',
  };
}

export default function ProductsClient({ canEdit }: { canEdit: boolean }) {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [status, setStatus] = useState('');
  const [stock, setStock] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [page, setPage] = useState(1);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [collections, setCollections] = useState<CollectionOpt[]>([]);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [formError, setFormError] = useState('');

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dq.trim()) p.set('q', dq.trim());
    if (status) p.set('status', status);
    if (stock) p.set('stock', stock);
    if (collectionFilter) p.set('collectionId', collectionFilter);
    p.set('page', String(page));
    p.set('pageSize', '20');
    return p.toString();
  }, [dq, status, stock, collectionFilter, page]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ products?: ProductRow[]; total?: number; totalPages?: number }>(`/api/admin/products?${query}`);
    if (res.ok) {
      setProducts(res.data.products || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } else {
      toast(res.data.error || 'تعذّر تحميل المنتجات', true);
    }
    setLoading(false);
  }, [query, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [dq, status, stock, collectionFilter]);

  useEffect(() => {
    adminFetch<{ collections?: CollectionOpt[] }>('/api/admin/collections').then((res) => {
      if (res.ok && res.data.collections) setCollections(res.data.collections);
    });
  }, []);

  function openCreate() {
    setFormError('');
    setUrlInput('');
    setEditor(emptyEditor());
  }

  function openEdit(p: ProductRow) {
    setFormError('');
    setUrlInput('');
    const ids = p.collections?.map((c) => c.id) || [];
    setEditor(toEditor(p, ids));
  }

  function update<K extends keyof EditorState>(key: K, value: EditorState[K]) {
    setEditor((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function updateSize(index: number, patch: Partial<SizeRow>) {
    setEditor((prev) => {
      if (!prev) return prev;
      const sizes = prev.sizes.map((s, i) => (i === index ? { ...s, ...patch } : s));
      return { ...prev, sizes };
    });
  }

  async function uploadImage(file: File, target: 'product' | number) {
    setUploading(true);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('folder', 'products');
    const res = await adminFetch<{ asset?: { url: string }; error?: string }>('/api/admin/media', { method: 'POST', body: fd });
    setUploading(false);
    if (!res.ok || !res.data.asset?.url) {
      toast(res.data.error || 'تعذّر رفع الصورة', true);
      return;
    }
    const url = res.data.asset.url;
    setEditor((prev) => {
      if (!prev) return prev;
      if (target === 'product') return { ...prev, images: [...prev.images, url] };
      return { ...prev, sizes: prev.sizes.map((s, i) => (i === target ? { ...s, image: url } : s)) };
    });
    toast('تم رفع الصورة');
  }

  function addImageUrl() {
    const url = urlInput.trim();
    if (!url) return;
    if (!url.startsWith('/img/') && !/^https?:\/\//i.test(url)) {
      toast('الرابط يجب أن يبدأ بـ /img/ أو http(s)://', true);
      return;
    }
    setEditor((prev) => (prev ? { ...prev, images: [...prev.images, url] } : prev));
    setUrlInput('');
  }

  function addSize() {
    setEditor((prev) => {
      if (!prev) return prev;
      const used = new Set(prev.sizes.map((s) => s.size.toUpperCase()));
      const next = SIZE_PRESETS.find((s) => !used.has(s)) || '';
      return { ...prev, sizes: [...prev.sizes, { size: next, stock: 0, sku: '', priceOverride: null, costOverride: null, image: '', active: true }] };
    });
  }

  async function save() {
    if (!editor) return;
    setFormError('');
    const price = Number(editor.price);
    if (!editor.name.trim() || editor.name.trim().length < 2) {
      setFormError('اسم المنتج مطلوب (حرفان على الأقل)');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setFormError('السعر غير صالح');
      return;
    }
    const cost = editor.cost.trim() === '' ? null : Number(editor.cost);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      setFormError('تكلفة المنتج غير صالحة — يجب أن تكون رقمًا غير سالب أو فارغة');
      return;
    }
    if (!editor.images.length) {
      setFormError('أضف صورة واحدة على الأقل للمنتج');
      return;
    }
    if (!editor.sizes.length) {
      setFormError('أضف مقاسًا واحدًا على الأقل');
      return;
    }
    const sizes: SizeRow[] = [];
    for (const s of editor.sizes) {
      const size = s.size.trim().toUpperCase();
      if (!size) {
        setFormError('يوجد صف مقاس فارغ — اكتب المقاس أو احذف الصف');
        return;
      }
      const stockNum = Number(s.stock);
      if (!Number.isFinite(stockNum) || stockNum < 0) {
        setFormError(`مخزون المقاس ${size} غير صالح`);
        return;
      }
      const costOverride = s.costOverride != null && String(s.costOverride) !== '' ? Number(s.costOverride) : null;
      if (costOverride !== null && (!Number.isFinite(costOverride) || costOverride < 0)) {
        setFormError(`تكلفة المقاس ${size} غير صالحة`);
        return;
      }
      sizes.push({
        size,
        stock: Math.floor(stockNum),
        sku: s.sku?.trim() || null,
        priceOverride: s.priceOverride != null && String(s.priceOverride) !== '' && Number.isFinite(Number(s.priceOverride)) ? Math.floor(Number(s.priceOverride)) : null,
        costOverride: costOverride !== null ? Math.round(costOverride * 100) / 100 : null,
        image: s.image?.trim() || null,
        active: s.active !== false,
      });
    }
    let details: Record<string, unknown> | null = null;
    if (editor.detailsText.trim()) {
      try {
        const parsed = JSON.parse(editor.detailsText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object');
        details = parsed as Record<string, unknown>;
      } catch {
        setFormError('التفاصيل الإضافية يجب أن تكون JSON صالحًا (كائن) أو اتركها فارغة');
        return;
      }
    }
    const payload = {
      ...(editor.id ? { id: editor.id } : {}),
      name: editor.name.trim(),
      nameAr: editor.nameAr.trim(),
      slug: editor.slug.trim(),
      type: editor.type.trim() || 'piece',
      code: editor.code.trim(),
      sizeLabel: editor.sizeLabel.trim() || 'PIECE',
      sub: editor.sub.trim(),
      blurb: editor.blurb.trim(),
      badge: editor.badge.trim() || null,
      care: editor.care.trim(),
      price: Math.round(price),
      cost,
      compareAtPrice: editor.compareAtPrice.trim() ? Math.round(Number(editor.compareAtPrice)) : null,
      sku: editor.sku.trim() || null,
      status: editor.status,
      hot: editor.hot,
      lowStockLimit: editor.lowStockLimit.trim() === '' ? null : Math.floor(Number(editor.lowStockLimit)),
      variants: editor.variants.filter(Boolean),
      images: editor.images,
      sizes,
      details,
      collectionIds: editor.collectionIds,
    };
    if (payload.compareAtPrice !== null && (!Number.isFinite(payload.compareAtPrice) || payload.compareAtPrice < 0)) {
      setFormError('سعر المقارنة غير صالح');
      return;
    }
    setSaving(true);
    const res = editor.id
      ? await adminFetch('/api/admin/products', { method: 'PATCH', json: payload })
      : await adminFetch('/api/admin/products', { method: 'POST', json: payload });
    setSaving(false);
    if (!res.ok) {
      setFormError(res.data.error || 'تعذّر حفظ المنتج');
      return;
    }
    toast(editor.id ? 'تم حفظ تعديلات المنتج' : 'تمت إضافة المنتج بنجاح');
    setEditor(null);
    void load();
  }

  async function removeProduct(p: ProductRow) {
    if (!window.confirm(`حذف «${p.name}»؟ المنتجات المرتبطة بطلبات سابقة سيتم أرشفتها بدل الحذف.`)) return;
    const res = await adminFetch<{ archived?: boolean; message?: string }>(`/api/admin/products?id=${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف المنتج', true);
      return;
    }
    toast(res.data.message || (res.data.archived ? 'تم أرشفة المنتج' : 'تم حذف المنتج'));
    void load();
  }

  const hasFilters = Boolean(q || status || stock || collectionFilter);

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>المنتجات</h1>
          <p>إدارة القطع والألوان والمقاسات والأسعار والمخزون والصور وحالات النشر.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <a className="ad-btn" href={`/api/admin/products?format=csv${dq.trim() ? `&q=${encodeURIComponent(dq.trim())}` : ''}`}>↓ CSV</a>
          {canEdit && <button type="button" className="ad-btn ad-btn--dark" onClick={openCreate}>+ منتج جديد</button>}
        </div>
      </div>

      <div className="ad-filters">
        <input className="ad-input ad-search" placeholder="بحث بالاسم، SKU، الكود، الرابط…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="ad-select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">كل الحالات</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (<option key={k} value={k}>{v}</option>))}
        </select>
        <select className="ad-select" value={stock} onChange={(e) => setStock(e.target.value)}>
          <option value="">كل المخزون</option>
          <option value="LOW">مخزون منخفض (1–3)</option>
          <option value="OUT">نفد المخزون</option>
        </select>
        <select className="ad-select" value={collectionFilter} onChange={(e) => setCollectionFilter(e.target.value)}>
          <option value="">كل المجموعات</option>
          {collections.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
        </select>
        {hasFilters && (
          <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => { setQ(''); setStatus(''); setStock(''); setCollectionFilter(''); }}>
            مسح الفلاتر
          </button>
        )}
      </div>

      <div className="ad-card">
        <div className="ad-card-head">
          <div>
            <h2>قائمة المنتجات</h2>
            <p>{total} منتج</p>
          </div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل المنتجات…</div>
          ) : products.length === 0 ? (
            <div className="ad-empty"><b>لا توجد منتجات</b>جرّب مسح الفلاتر أو أضف منتجًا جديدًا.</div>
          ) : (
            <div className="ad-table-wrap ad-table-wrap--cards">
              <table className="ad-table ad-table--cards">
                <thead>
                  <tr>
                    <th>المنتج</th>
                    <th>الحالة</th>
                    <th>السعر / التكلفة</th>
                    <th>المقاسات والمخزون</th>
                    <th>الألوان</th>
                    <th>المجموعات</th>
                    <th>آخر تحديث</th>
                    {canEdit && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const totalStock = p.sizes.reduce((s, x) => s + (x.stock || 0), 0);
                    return (
                      <tr key={p.id}>
                        <td data-label="المنتج">
                          <div className="ad-product-cell">
                            {p.image ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img className="ad-thumb" src={p.image} alt={p.name} />
                            ) : <div className="ad-thumb" />}
                            <div>
                              <span className="ad-strong">{p.name}</span>
                              {p.hot && <span className="ad-badge ad-badge--amber" style={{ marginRight: 6 }}>HOT</span>}
                              <div className="ad-muted ad-small">{p.nameAr || p.sub || '—'}</div>
                              <div className="ad-code">{p.sku || p.id}</div>
                            </div>
                          </div>
                        </td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${p.status === 'ACTIVE' ? 'ad-badge--green' : p.status === 'DRAFT' ? 'ad-badge--amber' : 'ad-badge--muted'}`}>
                            {STATUS_LABELS[p.status] || p.status}
                          </span>
                        </td>
                        <td data-label="السعر / التكلفة" className="ad-num">
                          <b>{egp(p.price)}</b>
                          {p.compareAtPrice ? <div className="ad-muted" style={{ textDecoration: 'line-through' }}>{egp(p.compareAtPrice)}</div> : null}
                          <div className="ad-muted ad-small">التكلفة: {p.cost != null ? egp(p.cost) : 'غير محددة'}</div>
                        </td>
                        <td data-label="المقاسات والمخزون">
                          <div className="ad-row" style={{ gap: 4 }}>
                            {p.sizes.map((s) => (
                              <span
                                key={s.size}
                                className={`ad-badge ${s.stock <= 0 ? 'ad-badge--red' : s.stock <= 3 ? 'ad-badge--amber' : ''}`}
                                title={s.priceOverride ? `سعر خاص: ${egp(s.priceOverride)}` : undefined}
                              >
                                {s.size}: {s.stock}
                              </span>
                            ))}
                          </div>
                          <div className="ad-muted ad-small" style={{ marginTop: 3 }}>الإجمالي: {totalStock} قطعة</div>
                        </td>
                        <td data-label="الألوان">
                          <div className="ad-row" style={{ gap: 4 }}>
                            {(p.variants.length ? p.variants : [p.color]).map((c, i) => (
                              <span key={`${c}-${i}`} className="ad-color-dot" style={{ background: c }} title={c} />
                            ))}
                          </div>
                        </td>
                        <td data-label="المجموعات">
                          {p.collections?.length ? (
                            <div className="ad-row" style={{ gap: 4 }}>
                              {p.collections.map((c) => (<span key={c.id} className="ad-badge ad-badge--muted">{c.name}</span>))}
                            </div>
                          ) : <span className="ad-muted">—</span>}
                        </td>
                        <td data-label="آخر تحديث" className="ad-muted ad-small" style={{ whiteSpace: 'nowrap' }}>{p.updatedAt ? fmtDateTime(p.updatedAt) : '—'}</td>
                        {canEdit && (
                          <td data-label="">
                            <div className="ad-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                              <button type="button" className="ad-btn ad-btn--sm" onClick={() => openEdit(p)}>تعديل</button>
                              <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => removeProduct(p)}>حذف</button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="ad-pagination">
            <span>صفحة {page} من {totalPages}</span>
            <div className="ad-pagination-btns">
              <button type="button" className="ad-btn ad-btn--sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>السابق</button>
              <button type="button" className="ad-btn ad-btn--sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>التالي</button>
            </div>
          </div>
        </div>
      </div>

      {editor && (
        <Modal
          title={editor.id ? `تعديل المنتج — ${editor.name || editor.id}` : 'إضافة منتج جديد'}
          size="ad-modal--lg"
          onClose={() => { if (!saving) setEditor(null); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setEditor(null)} disabled={saving || uploading}>إلغاء</button>
              <button type="button" className="ad-btn ad-btn--dark" onClick={save} disabled={saving || uploading}>
                {saving ? 'جاري الحفظ…' : editor.id ? 'حفظ التعديلات' : 'إضافة المنتج'}
              </button>
            </>
          }
        >
          {formError && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{formError}</div>}
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field">
                <span>الاسم (English) *</span>
                <input className="ad-input" value={editor.name} onChange={(e) => update('name', e.target.value)} placeholder="Burgundy Zip Hoodie" />
              </label>
              <label className="ad-field">
                <span>الاسم بالعربية</span>
                <input className="ad-input" value={editor.nameAr} onChange={(e) => update('nameAr', e.target.value)} placeholder="هودي زيبر برجندي" />
              </label>
              <label className="ad-field">
                <span>الرابط المختصر (slug) {editor.id ? '' : '— اتركه فارغًا للتوليد التلقائي'}</span>
                <input className="ad-input ad-input-ltr" value={editor.slug} onChange={(e) => update('slug', e.target.value)} placeholder="burgundy-zip-hoodie" disabled={Boolean(editor.id)} />
              </label>
              <label className="ad-field">
                <span>الحالة</span>
                <select className="ad-select" value={editor.status} onChange={(e) => update('status', e.target.value)}>
                  {Object.entries(STATUS_LABELS).map(([k, v]) => (<option key={k} value={k}>{v}</option>))}
                </select>
              </label>
              <label className="ad-field">
                <span>السعر (EGP) *</span>
                <input className="ad-input" type="number" min={0} value={editor.price} onChange={(e) => update('price', e.target.value)} placeholder="1450" />
              </label>
              <label className="ad-field">
                <span>تكلفة المنتج (EGP)</span>
                <input className="ad-input ad-input-ltr" type="number" min={0} step="0.01" value={editor.cost} onChange={(e) => update('cost', e.target.value)} placeholder="مثال: 450.00 — تُستخدم لتقييم المخزون وحساب COGS" />
                <small>تكلفة الوحدة الفعلية. تُجمد لقطة منها على الطلب وقت الإنشاء؛ لا تُستبدل بسعر البيع أبدًا.</small>
              </label>
              <label className="ad-field">
                <span>سعر المقارنة (قبل الخصم)</span>
                <input className="ad-input" type="number" min={0} value={editor.compareAtPrice} onChange={(e) => update('compareAtPrice', e.target.value)} placeholder="اختياري" />
              </label>
              <label className="ad-field">
                <span>SKU الرئيسي</span>
                <input className="ad-input ad-input-ltr" value={editor.sku} onChange={(e) => update('sku', e.target.value)} placeholder="SNK-HOOD-01" />
              </label>
              <label className="ad-field">
                <span>الكود الداخلي</span>
                <input className="ad-input ad-input-ltr" value={editor.code} onChange={(e) => update('code', e.target.value)} placeholder="SNK-01" />
              </label>
              <label className="ad-field">
                <span>النوع</span>
                <input className="ad-input ad-input-ltr" value={editor.type} onChange={(e) => update('type', e.target.value)} placeholder="piece / set" />
              </label>
              <label className="ad-field">
                <span>تسمية المقاس</span>
                <input className="ad-input ad-input-ltr" value={editor.sizeLabel} onChange={(e) => update('sizeLabel', e.target.value)} placeholder="PIECE" />
              </label>
              <label className="ad-field ad-span-2">
                <span>الوصف المختصر (sub)</span>
                <input className="ad-input" value={editor.sub} onChange={(e) => update('sub', e.target.value)} placeholder="وصف قصير يظهر في صفحة المنتج" />
              </label>
              <label className="ad-field ad-span-2">
                <span>الوصف الكامل (blurb)</span>
                <textarea className="ad-textarea" value={editor.blurb} onChange={(e) => update('blurb', e.target.value)} placeholder="تفاصيل المنتج والقصة…" />
              </label>
              <label className="ad-field">
                <span>شارة المنتج (badge)</span>
                <input className="ad-input" value={editor.badge} onChange={(e) => update('badge', e.target.value)} placeholder="DROP 01 / NEW" />
              </label>
              <label className="ad-field">
                <span>تعليمات العناية</span>
                <input className="ad-input" value={editor.care} onChange={(e) => update('care', e.target.value)} />
              </label>
              <label className="ad-field">
                <span>حد تنبيه المخزون المنخفض</span>
                <input className="ad-input" type="number" min={0} value={editor.lowStockLimit} onChange={(e) => update('lowStockLimit', e.target.value)} placeholder="3" />
              </label>
              <div className="ad-field">
                <span>خيارات</span>
                <div className="ad-row" style={{ minHeight: 38 }}>
                  <label className="ad-check"><input type="checkbox" checked={editor.hot} onChange={(e) => update('hot', e.target.checked)} /> منتج مميز (HOT)</label>
                </div>
              </div>
            </div>

            {collections.length > 0 && (
              <div className="ad-field">
                <span>المجموعات</span>
                <div className="ad-chips">
                  {collections.map((c) => {
                    const active = editor.collectionIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`ad-chip${active ? ' is-active' : ''}`}
                        onClick={() => update('collectionIds', active ? editor.collectionIds.filter((id) => id !== c.id) : [...editor.collectionIds, c.id])}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="ad-field">
              <span>الألوان والصور المرتبطة بها</span>
              <div className="ad-row">
                {editor.variants.map((color, i) => (
                  <div key={i} className="ad-row" style={{ gap: 4, border: '1px solid var(--ad-line)', borderRadius: 10, padding: '4px 8px' }}>
                    <input type="color" value={color} onChange={(e) => update('variants', editor.variants.map((v, vi) => (vi === i ? e.target.value : v)))} aria-label={`لون ${i + 1}`} />
                    <span className="ad-code">{color}</span>
                    {editor.variants.length > 1 && (
                      <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => update('variants', editor.variants.filter((_, vi) => vi !== i))}>×</button>
                    )}
                  </div>
                ))}
                <button type="button" className="ad-btn ad-btn--sm" onClick={() => update('variants', [...editor.variants, '#000000'])}>+ لون</button>
              </div>
            </div>

            <div className="ad-field">
              <span>صور المنتج * (الأولى هي الرئيسية)</span>
              <div className="ad-row">
                <label className="ad-upload-zone" style={{ flex: 1 }}>
                  {uploading ? 'جاري رفع الصورة…' : 'اضغط لرفع صورة (JPG / PNG / WEBP — حتى 4MB)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage(f, 'product'); e.target.value = ''; }}
                  />
                </label>
                <input className="ad-input ad-input--grow" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="أو أضف رابط /img/... أو https://..." />
                <button type="button" className="ad-btn" onClick={addImageUrl}>إضافة رابط</button>
              </div>
              {editor.images.length > 0 && (
                <div className="ad-image-strip">
                  {editor.images.map((img, i) => (
                    <div className="ad-image-tile" key={`${img.slice(0, 40)}-${i}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img} alt={`صورة ${i + 1}`} />
                      <button type="button" onClick={() => update('images', editor.images.filter((_, ii) => ii !== i))} aria-label="حذف الصورة">×</button>
                      <span>{i === 0 ? 'رئيسية' : `#${i + 1}`}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ad-field">
              <div className="ad-row ad-row--between">
                <span>المقاسات والمخزون *</span>
                <button type="button" className="ad-btn ad-btn--sm" onClick={addSize}>+ إضافة مقاس</button>
              </div>
              <div className="ad-sizes-wrap">
                <div className="ad-sizes-grid" style={{ marginTop: 6 }}>
                  <span className="ad-size-head">المقاس</span>
                  <span className="ad-size-head">المخزون</span>
                  <span className="ad-size-head">SKU فرعي</span>
                  <span className="ad-size-head">سعر خاص</span>
                  <span className="ad-size-head">تكلفة خاصة</span>
                  <span className="ad-size-head">صورة (رفع)</span>
                  <span />
                  {editor.sizes.map((s, i) => (
                    <div key={i} style={{ display: 'contents' }}>
                      <input className="ad-input ad-input-ltr" value={s.size} onChange={(e) => updateSize(i, { size: e.target.value.toUpperCase() })} list="snake-size-presets" placeholder="M" />
                      <input className="ad-input" type="number" min={0} value={s.stock} onChange={(e) => updateSize(i, { stock: Number(e.target.value) })} />
                      <input className="ad-input ad-input-ltr" value={s.sku || ''} onChange={(e) => updateSize(i, { sku: e.target.value })} placeholder="اختياري" />
                      <input className="ad-input" type="number" min={0} value={s.priceOverride ?? ''} onChange={(e) => updateSize(i, { priceOverride: e.target.value === '' ? null : Number(e.target.value) })} placeholder="افتراضي" />
                      <input className="ad-input" type="number" min={0} step="0.01" value={s.costOverride ?? ''} onChange={(e) => updateSize(i, { costOverride: e.target.value === '' ? null : Number(e.target.value) })} placeholder="افتراضية" />
                      <label className="ad-btn ad-btn--sm" style={{ cursor: 'pointer', overflow: 'hidden' }}>
                        {s.image ? '✓ صورة' : 'رفع'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          style={{ display: 'none' }}
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage(f, i); e.target.value = ''; }}
                        />
                      </label>
                      <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => update('sizes', editor.sizes.filter((_, ii) => ii !== i))} aria-label="حذف المقاس">×</button>
                    </div>
                  ))}
                </div>
              </div>
              <datalist id="snake-size-presets">
                {SIZE_PRESETS.map((s) => (<option key={s} value={s} />))}
              </datalist>
              <small>المقاس الفريد لكل منتج. يمكن تخصيص SKU وسعر وتكلفة (تتجاوز تكلفة المنتج) وصورة لكل مقاس، وإخفاء المقاس بإلغاء تفعيله لاحقًا من المخزون.</small>
            </div>

            <details>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ad-muted)' }}>تفاصيل إضافية متقدمة (JSON)</summary>
              <textarea
                className="ad-textarea ad-input-ltr"
                value={editor.detailsText}
                onChange={(e) => update('detailsText', e.target.value)}
                placeholder='{"material":"100% cotton","fit":"oversized"}'
                style={{ marginTop: 8 }}
              />
            </details>
          </div>
        </Modal>
      )}
    </div>
  );
}
