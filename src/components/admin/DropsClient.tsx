'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal, fmtDate } from '@/components/admin/AdminUI';

type Drop = {
  id: string;
  name: string;
  slug: string;
  number: number;
  description: string | null;
  releaseDate: string | null;
  status: string;
  isCurrent: boolean;
  productIds: string[];
  publishedAt: string | null;
  createdAt: string;
};
type ProductOpt = { id: string; name: string };

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'مسودة',
  SCHEDULED: 'مجدول',
  PUBLISHED: 'منشور',
  ARCHIVED: 'مؤرشف',
};

type Form = {
  id?: string;
  name: string;
  slug: string;
  number: string;
  description: string;
  releaseDate: string;
  status: string;
  isCurrent: boolean;
  productIds: string[];
};

function emptyForm(): Form {
  return { name: '', slug: '', number: '', description: '', releaseDate: '', status: 'DRAFT', isCurrent: false, productIds: [] };
}

function toDateInput(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16);
}

export default function DropsClient() {
  const toast = useAdminToast();
  const [drops, setDrops] = useState<Drop[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ drops?: Drop[]; products?: ProductOpt[] }>('/api/admin/drops');
    if (res.ok) {
      setDrops(res.data.drops || []);
      setProducts(res.data.products || []);
    } else toast(res.data.error || 'تعذّر تحميل الدروب', true);
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  function set<K extends keyof Form>(k: K, v: Form[K]) {
    setForm((p) => (p ? { ...p, [k]: v } : p));
  }

  async function save() {
    if (!form) return;
    setError('');
    if (form.name.trim().length < 2) return setError('اسم الدروب قصير جدًا');
    setBusy(true);
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      name: form.name.trim(),
      slug: form.slug.trim() || undefined,
      number: form.number.trim() ? Number(form.number) : undefined,
      description: form.description.trim(),
      releaseDate: form.releaseDate ? new Date(form.releaseDate).toISOString() : null,
      status: form.status,
      isCurrent: form.isCurrent,
      productIds: form.productIds,
    };
    const res = await adminFetch('/api/admin/drops', { method: form.id ? 'PATCH' : 'POST', json: payload });
    setBusy(false);
    if (!res.ok) return setError(res.data.error || 'تعذّر حفظ الدروب');
    toast(form.id ? 'تم تحديث الدروب' : 'تم إنشاء الدروب');
    setForm(null);
    void load();
  }

  async function makeCurrent(d: Drop) {
    const res = await adminFetch('/api/admin/drops', { method: 'PATCH', json: { id: d.id, isCurrent: true } });
    if (!res.ok) return toast(res.data.error || 'تعذّر التحديث', true);
    toast(`أصبح ${d.name} هو الدروب الحالي`);
    void load();
  }

  async function remove(d: Drop) {
    if (!window.confirm(`حذف الدروب «${d.name}»؟`)) return;
    const res = await adminFetch(`/api/admin/drops?id=${encodeURIComponent(d.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر الحذف', true);
    toast('تم حذف الدروب');
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>الدروبّات</h1>
          <p>جدولة الإصدارات وتحديد الدروب الحالي المعروض في الواجهة، مع ربط المنتجات وتواريخ الإطلاق.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn ad-btn--dark" onClick={() => { setError(''); setForm(emptyForm()); }}>+ دروب جديد</button>
        </div>
      </div>

      {loading ? (
        <div className="ad-card"><div className="ad-empty">جاري التحميل…</div></div>
      ) : drops.length === 0 ? (
        <div className="ad-card"><div className="ad-empty"><b>لا توجد دروبّات</b>أنشئ DROP 02 أو حدّد الدروب الحالي.</div></div>
      ) : (
        <div className="ad-stack">
          {drops.map((d) => (
            <div className="ad-card" key={d.id}>
              <div className="ad-card-head">
                <div>
                  <h2>{d.name} <span className="ad-badge ad-badge--muted">#{d.number}</span> {d.isCurrent && <span className="ad-badge ad-badge--dark">الحالي</span>}</h2>
                  <p className="ad-input-ltr" style={{ textAlign: 'right' }}>/{d.slug} · إطلاق: {d.releaseDate ? fmtDate(d.releaseDate) : 'غير محدد'}</p>
                </div>
                <span className={`ad-badge ${d.status === 'PUBLISHED' ? 'ad-badge--green' : d.status === 'SCHEDULED' ? 'ad-badge--blue' : d.status === 'ARCHIVED' ? 'ad-badge--red' : 'ad-badge--amber'}`}>{STATUS_LABELS[d.status] || d.status}</span>
              </div>
              <div className="ad-card-body ad-stack">
                {d.description && <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ad-muted)' }}>{d.description}</p>}
                <div className="ad-chips">
                  {d.productIds.length === 0 ? <span className="ad-muted">لم تُربط منتجات بهذا الدروب</span> : d.productIds.map((id) => {
                    const p = products.find((x) => x.id === id);
                    return <span className="ad-badge" key={id}>{p?.name || id}</span>;
                  })}
                </div>
                <div className="ad-row">
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => {
                    setError('');
                    setForm({ id: d.id, name: d.name, slug: d.slug, number: String(d.number), description: d.description || '', releaseDate: toDateInput(d.releaseDate), status: d.status, isCurrent: d.isCurrent, productIds: d.productIds });
                  }}>تعديل</button>
                  {!d.isCurrent && d.status === 'PUBLISHED' && <button type="button" className="ad-btn ad-btn--sm" onClick={() => makeCurrent(d)}>تعيين كالدروب الحالي</button>}
                  <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => remove(d)}>حذف</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <Modal
          title={form.id ? `تعديل دروب — ${form.name}` : 'إنشاء دروب جديد'}
          onClose={() => { if (!busy) setForm(null); }}
          footer={<><button type="button" className="ad-btn" onClick={() => setForm(null)} disabled={busy}>إلغاء</button><button type="button" className="ad-btn ad-btn--dark" onClick={save} disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ الدروب'}</button></>}
        >
          {error && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{error}</div>}
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field"><span>الاسم *</span><input className="ad-input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="DROP 02" /></label>
              <label className="ad-field"><span>الرابط المختصر</span><input className="ad-input ad-input-ltr" value={form.slug} onChange={(e) => set('slug', e.target.value)} placeholder="drop-02" /></label>
              <label className="ad-field"><span>رقم الإصدار</span><input className="ad-input" type="number" value={form.number} onChange={(e) => set('number', e.target.value)} placeholder="تلقائي" /></label>
              <label className="ad-field"><span>الحالة</span><select className="ad-select" value={form.status} onChange={(e) => set('status', e.target.value)}>{Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="ad-field"><span>تاريخ ووقت الإطلاق</span><input className="ad-input ad-input-ltr" type="datetime-local" value={form.releaseDate} onChange={(e) => set('releaseDate', e.target.value)} /></label>
              <div className="ad-field"><span>الدروب الحالي</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={form.isCurrent} onChange={(e) => set('isCurrent', e.target.checked)} /> اجعله الدروب الحالي (سيتغيّر عن غيره)</label></div>
              <label className="ad-field ad-span-2"><span>الوصف</span><textarea className="ad-textarea" value={form.description} onChange={(e) => set('description', e.target.value)} /></label>
            </div>
            <div className="ad-field">
              <span>منتجات الدروب ({form.productIds.length} محدد)</span>
              <div className="ad-chips" style={{ maxHeight: 190, overflowY: 'auto', padding: 5, border: '1px solid var(--ad-line)', borderRadius: 10 }}>
                {products.map((p) => {
                  const on = form.productIds.includes(p.id);
                  return <button key={p.id} type="button" className={`ad-chip${on ? ' is-active' : ''}`} onClick={() => set('productIds', on ? form.productIds.filter((x) => x !== p.id) : [...form.productIds, p.id])}>{p.name}</button>;
                })}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
