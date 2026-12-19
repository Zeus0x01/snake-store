'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal } from '@/components/admin/AdminUI';

type Collection = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  active: boolean;
  position: number;
  productIds: string[];
  createdAt: string;
};
type ProductOpt = { id: string; name: string; image?: string };

type Form = {
  id?: string;
  name: string;
  slug: string;
  description: string;
  active: boolean;
  position: string;
  productIds: string[];
};

function emptyForm(): Form {
  return { name: '', slug: '', description: '', active: true, position: '0', productIds: [] };
}

export default function CollectionsClient() {
  const toast = useAdminToast();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ collections?: Collection[]; products?: ProductOpt[] }>('/api/admin/collections');
    if (res.ok) {
      setCollections(res.data.collections || []);
      setProducts(res.data.products || []);
    } else toast(res.data.error || 'تعذّر تحميل المجموعات', true);
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  function set<K extends keyof Form>(k: K, v: Form[K]) {
    setForm((p) => (p ? { ...p, [k]: v } : p));
  }

  async function save() {
    if (!form) return;
    setError('');
    if (form.name.trim().length < 2) return setError('اسم المجموعة قصير جدًا');
    setBusy(true);
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      name: form.name.trim(),
      slug: form.slug.trim() || undefined,
      description: form.description.trim(),
      active: form.active,
      position: Number(form.position) || 0,
      productIds: form.productIds,
    };
    const res = await adminFetch('/api/admin/collections', { method: form.id ? 'PATCH' : 'POST', json: payload });
    setBusy(false);
    if (!res.ok) return setError(res.data.error || 'تعذّر حفظ المجموعة');
    toast(form.id ? 'تم تحديث المجموعة' : 'تم إنشاء المجموعة');
    setForm(null);
    void load();
  }

  async function remove(c: Collection) {
    if (!window.confirm(`حذف مجموعة «${c.name}»؟ لن تُحذف المنتجات نفسها.`)) return;
    const res = await adminFetch(`/api/admin/collections?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر الحذف', true);
    toast('تم حذف المجموعة');
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>المجموعات</h1>
          <p>تجميع المنتجات في مجموعات كبسولات/تصنيفات تظهر في المتجر وتُستخدم في نطاق الكوبونات.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn ad-btn--dark" onClick={() => { setError(''); setForm(emptyForm()); }}>+ مجموعة جديدة</button>
        </div>
      </div>

      {loading ? (
        <div className="ad-card"><div className="ad-empty">جاري تحميل المجموعات…</div></div>
      ) : collections.length === 0 ? (
        <div className="ad-card"><div className="ad-empty"><b>لا توجد مجموعات</b>أنشئ مجموعة مثل «DROP 01» أو «HOODIES» واختر منتجاتها.</div></div>
      ) : (
        <div className="ad-grid ad-grid--2">
          {collections.map((c) => (
            <div className="ad-card" key={c.id}>
              <div className="ad-card-head">
                <div>
                  <h2>{c.name}</h2>
                  <p className="ad-input-ltr" style={{ textAlign: 'right' }}>/{c.slug} · ترتيب {c.position}</p>
                </div>
                <span className={`ad-badge ${c.active ? 'ad-badge--green' : 'ad-badge--muted'}`}>{c.active ? 'ظاهرة' : 'مخفية'}</span>
              </div>
              <div className="ad-card-body ad-stack">
                {c.description ? <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ad-muted)', lineHeight: 1.7 }}>{c.description}</p> : <span className="ad-muted">بدون وصف</span>}
                <div className="ad-chips">
                  {c.productIds.length === 0 ? <span className="ad-muted">لا توجد منتجات في المجموعة</span> : c.productIds.map((id) => {
                    const p = products.find((x) => x.id === id);
                    return <span className="ad-badge" key={id}>{p?.name || id}</span>;
                  })}
                </div>
                <div className="ad-row">
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => { setError(''); setForm({ id: c.id, name: c.name, slug: c.slug, description: c.description || '', active: c.active, position: String(c.position), productIds: c.productIds }); }}>تعديل</button>
                  <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => remove(c)}>حذف</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <Modal
          title={form.id ? `تعديل مجموعة — ${form.name}` : 'إنشاء مجموعة جديدة'}
          onClose={() => { if (!busy) setForm(null); }}
          footer={<><button type="button" className="ad-btn" onClick={() => setForm(null)} disabled={busy}>إلغاء</button><button type="button" className="ad-btn ad-btn--dark" onClick={save} disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ المجموعة'}</button></>}
        >
          {error && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{error}</div>}
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field"><span>الاسم *</span><input className="ad-input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="DROP 01" /></label>
              <label className="ad-field"><span>الرابط المختصر</span><input className="ad-input ad-input-ltr" value={form.slug} onChange={(e) => set('slug', e.target.value)} placeholder="drop-01" /></label>
              <label className="ad-field"><span>الترتيب</span><input className="ad-input" type="number" value={form.position} onChange={(e) => set('position', e.target.value)} /></label>
              <div className="ad-field"><span>الحالة</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> ظاهرة في المتجر</label></div>
              <label className="ad-field ad-span-2"><span>الوصف</span><textarea className="ad-textarea" value={form.description} onChange={(e) => set('description', e.target.value)} /></label>
            </div>
            <div className="ad-field">
              <span>المنتجات داخل المجموعة ({form.productIds.length} محدد)</span>
              <div className="ad-chips" style={{ maxHeight: 190, overflowY: 'auto', padding: 5, border: '1px solid var(--ad-line)', borderRadius: 10 }}>
                {products.map((p) => {
                  const on = form.productIds.includes(p.id);
                  return (
                    <button key={p.id} type="button" className={`ad-chip${on ? ' is-active' : ''}`} onClick={() => set('productIds', on ? form.productIds.filter((x) => x !== p.id) : [...form.productIds, p.id])}>
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
