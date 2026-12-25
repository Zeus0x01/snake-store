'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminToast, Modal, fmtDate } from '@/components/admin/AdminUI';
import AdminImageField from '@/components/admin/AdminImageField';

type Drop = {
  id: string;
  name: string;
  slug: string;
  number: number;
  description: string | null;
  coverMediaId: string | null;
  releaseDate: string | null;
  earlyAccessAt: string | null;
  closeAt: string | null;
  requireAccessCode: boolean;
  status: string;
  isCurrent: boolean;
  productIds: string[];
  publishedAt: string | null;
  accessCodeCount?: number;
  createdAt: string;
};
type ProductOpt = { id: string; name: string };
type AccessCode = {
  id: string;
  label: string | null;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
};

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'مسودة',
  SCHEDULED: 'مجدول',
  LIVE: 'متاح الآن',
  SOLD_OUT: 'نفدت الكمية',
  CLOSED: 'مغلق',
  ARCHIVED: 'مؤرشف',
};

type Form = {
  id?: string;
  name: string;
  slug: string;
  number: string;
  description: string;
  coverMediaId: string;
  releaseDate: string;
  earlyAccessAt: string;
  closeAt: string;
  requireAccessCode: boolean;
  status: string;
  isCurrent: boolean;
  productIds: string[];
};

function emptyForm(): Form {
  return {
    name: '',
    slug: '',
    number: '',
    description: '',
    coverMediaId: '',
    releaseDate: '',
    earlyAccessAt: '',
    closeAt: '',
    requireAccessCode: false,
    status: 'DRAFT',
    isCurrent: false,
    productIds: [],
  };
}

function toDateInput(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16);
}

function statusBadgeClass(status: string) {
  if (status === 'LIVE') return 'ad-badge--green';
  if (status === 'SCHEDULED') return 'ad-badge--blue';
  if (status === 'ARCHIVED' || status === 'CLOSED') return 'ad-badge--red';
  if (status === 'SOLD_OUT') return 'ad-badge--amber';
  return 'ad-badge--muted';
}

export default function DropsClient() {
  const toast = useAdminToast();
  const [drops, setDrops] = useState<Drop[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [codeDrop, setCodeDrop] = useState<Drop | null>(null);
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [codesLoading, setCodesLoading] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeLabel, setCodeLabel] = useState('');
  const [codeMaxUses, setCodeMaxUses] = useState('');
  const [codeExpires, setCodeExpires] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');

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
    if (form.earlyAccessAt && form.releaseDate && new Date(form.earlyAccessAt) > new Date(form.releaseDate)) {
      return setError('الوصول المبكر يجب أن يسبق تاريخ الإطلاق');
    }
    if (form.closeAt && form.releaseDate && new Date(form.closeAt) <= new Date(form.releaseDate)) {
      return setError('تاريخ الإغلاق يجب أن يكون بعد الإطلاق');
    }
    setBusy(true);
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      name: form.name.trim(),
      slug: form.slug.trim() || undefined,
      number: form.number.trim() ? Number(form.number) : undefined,
      description: form.description.trim(),
      coverMediaId: form.coverMediaId.trim() || null,
      releaseDate: form.releaseDate ? new Date(form.releaseDate).toISOString() : null,
      earlyAccessAt: form.earlyAccessAt ? new Date(form.earlyAccessAt).toISOString() : null,
      closeAt: form.closeAt ? new Date(form.closeAt).toISOString() : null,
      requireAccessCode: form.requireAccessCode,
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

  async function setStatus(d: Drop, status: string) {
    const res = await adminFetch('/api/admin/drops', { method: 'PATCH', json: { id: d.id, status } });
    if (!res.ok) return toast(res.data.error || 'تعذّر التحديث', true);
    toast('تم تحديث حالة الدروب');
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

  const loadCodes = useCallback(async (drop: Drop) => {
    setCodesLoading(true);
    setCodeError('');
    const res = await adminFetch<{ codes?: AccessCode[] }>(`/api/admin/drops/access-codes?dropId=${encodeURIComponent(drop.id)}`);
    if (res.ok) setCodes(res.data.codes || []);
    else setCodeError(res.data.error || 'تعذّر تحميل أكواد الوصول');
    setCodesLoading(false);
  }, []);

  function openCodes(d: Drop) {
    setCodeDrop(d);
    setGeneratedCode('');
    setCodeLabel('');
    setCodeMaxUses('');
    setCodeExpires('');
    setCodes([]);
    void loadCodes(d);
  }

  async function createCode() {
    if (!codeDrop) return;
    setCodeError('');
    setGeneratedCode('');
    setCodeBusy(true);
    const res = await adminFetch<{ code?: string; accessCode?: AccessCode }>('/api/admin/drops/access-codes', {
      method: 'POST',
      json: {
        dropId: codeDrop.id,
        label: codeLabel.trim() || undefined,
        maxUses: codeMaxUses.trim() ? Number(codeMaxUses) : undefined,
        expiresAt: codeExpires ? new Date(codeExpires).toISOString() : undefined,
      },
    });
    setCodeBusy(false);
    if (!res.ok) return setCodeError(res.data.error || 'تعذّر إنشاء الكود');
    setGeneratedCode(res.data.code || '');
    setCodeLabel('');
    setCodeMaxUses('');
    setCodeExpires('');
    toast('تم إنشاء كود الوصول — انسخه الآن، لن يظهر مرة أخرى');
    void loadCodes(codeDrop);
    void load();
  }

  async function toggleCode(c: AccessCode) {
    const res = await adminFetch('/api/admin/drops/access-codes', {
      method: 'PATCH',
      json: { id: c.id, active: !c.active },
    });
    if (!res.ok) return toast(res.data.error || 'تعذّر تحديث الكود', true);
    if (codeDrop) void loadCodes(codeDrop);
  }

  async function deleteCode(c: AccessCode) {
    if (!window.confirm('حذف كود الوصول نهائيًا؟')) return;
    const res = await adminFetch(`/api/admin/drops/access-codes?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر حذف الكود', true);
    if (codeDrop) void loadCodes(codeDrop);
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>الدروبّات</h1>
          <p>دورة حياة الدروب من المسودة للإطلاق والإغلاق والأرشفة، مع الوصول المبكر وأكواد الدخول وجدولة الإجراءات.</p>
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
                  <h2>{d.name} <span className="ad-badge ad-badge--muted">#{d.number}</span> {d.isCurrent && <span className="ad-badge ad-badge--dark">الحالي</span>} {d.requireAccessCode && <span className="ad-badge ad-badge--amber">كود وصول</span>}</h2>
                  <p className="ad-input-ltr" style={{ textAlign: 'right' }}>
                    <Link href={`/drops/${d.slug}`} target="_blank">/drops/{d.slug} ↗</Link>
                    {' '}· إطلاق: {d.releaseDate ? fmtDate(d.releaseDate) : 'غير محدد'}
                    {d.earlyAccessAt ? ` · وصول مبكر: ${fmtDate(d.earlyAccessAt)}` : ''}
                    {d.closeAt ? ` · إغلاق: ${fmtDate(d.closeAt)}` : ''}
                  </p>
                </div>
                <span className={`ad-badge ${statusBadgeClass(d.status)}`}>{STATUS_LABELS[d.status] || d.status}</span>
              </div>
              <div className="ad-card-body ad-stack">
                {d.description && <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ad-muted)' }}>{d.description}</p>}
                <div className="ad-chips">
                  {d.productIds.length === 0 ? <span className="ad-muted">لم تُربط منتجات بهذا الدروب</span> : d.productIds.map((id) => {
                    const p = products.find((x) => x.id === id);
                    return <span className="ad-badge" key={id}>{p?.name || id}</span>;
                  })}
                </div>
                {d.status === 'SCHEDULED' && d.releaseDate && (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--ad-muted)' }}>
                    سيُطلق تلقائيًا في {fmtDate(d.releaseDate)} عبر جدولة الإطلاق.
                  </p>
                )}
                <div className="ad-row">
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => {
                    setError('');
                    setForm({
                      id: d.id,
                      name: d.name,
                      slug: d.slug,
                      number: String(d.number),
                      description: d.description || '',
                      coverMediaId: d.coverMediaId || '',
                      releaseDate: toDateInput(d.releaseDate),
                      earlyAccessAt: toDateInput(d.earlyAccessAt),
                      closeAt: toDateInput(d.closeAt),
                      requireAccessCode: d.requireAccessCode,
                      status: d.status,
                      isCurrent: d.isCurrent,
                      productIds: d.productIds,
                    });
                  }}>تعديل</button>
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => openCodes(d)}>
                    أكواد الوصول {typeof d.accessCodeCount === 'number' ? `(${d.accessCodeCount})` : ''}
                  </button>
                  {!d.isCurrent && d.status === 'LIVE' && <button type="button" className="ad-btn ad-btn--sm" onClick={() => makeCurrent(d)}>تعيين كالدروب الحالي</button>}
                  {['DRAFT', 'SCHEDULED'].includes(d.status) && (
                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => setStatus(d, 'LIVE')}>إطلاق الآن</button>
                  )}
                  {['LIVE', 'SOLD_OUT'].includes(d.status) && (
                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => { if (window.confirm(`إغلاق الدروب «${d.name}» الآن؟`)) void setStatus(d, 'CLOSED'); }}>إغلاق</button>
                  )}
                  {d.status !== 'ARCHIVED' && (
                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => { if (window.confirm(`أرشفة الدروب «${d.name}»؟`)) void setStatus(d, 'ARCHIVED'); }}>أرشفة</button>
                  )}
                  {['DRAFT', 'ARCHIVED'].includes(d.status) && (
                    <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => remove(d)}>حذف</button>
                  )}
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
              <label className="ad-field"><span>بداية الوصول المبكر</span><input className="ad-input ad-input-ltr" type="datetime-local" value={form.earlyAccessAt} onChange={(e) => set('earlyAccessAt', e.target.value)} /></label>
              <label className="ad-field"><span>تاريخ ووقت الإغلاق</span><input className="ad-input ad-input-ltr" type="datetime-local" value={form.closeAt} onChange={(e) => set('closeAt', e.target.value)} /></label>
              <AdminImageField label="صورة الغلاف" value={form.coverMediaId} onChange={(v) => set('coverMediaId', v)} folder="drops" hint="ارفع صورة غلاف للدروب. يُقبل أيضًا رابط مباشر أو مسار /img/." />
              <div className="ad-field"><span>الوصول</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={form.requireAccessCode} onChange={(e) => set('requireAccessCode', e.target.checked)} /> يتطلب كود وصول للدخول</label></div>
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

      {codeDrop && (
        <Modal
          title={`أكواد الوصول — ${codeDrop.name}`}
          onClose={() => { if (!codeBusy) setCodeDrop(null); }}
          footer={<button type="button" className="ad-btn" onClick={() => setCodeDrop(null)} disabled={codeBusy}>إغلاق</button>}
        >
          <div className="ad-stack">
            {codeError && <div className="ad-alert ad-alert--err">{codeError}</div>}
            {generatedCode && (
              <div className="ad-alert" style={{ background: 'var(--ad-green-soft, #e8f7ee)', borderColor: 'var(--ad-green, #1e7a45)' }}>
                <b>الكود الجديد:</b>{' '}
                <code className="ad-input-ltr" style={{ fontSize: 15, fontWeight: 700 }}>{generatedCode}</code>
                <p style={{ margin: '6px 0 0', fontSize: 12 }}>انسخ هذا الكود الآن — لن يظهر مرة أخرى.</p>
              </div>
            )}
            <div className="ad-form-grid">
              <label className="ad-field"><span>وصف الكود</span><input className="ad-input" value={codeLabel} onChange={(e) => setCodeLabel(e.target.value)} placeholder="مثال: المؤثرون" /></label>
              <label className="ad-field"><span>حد الاستخدام (اختياري)</span><input className="ad-input" type="number" min={1} value={codeMaxUses} onChange={(e) => setCodeMaxUses(e.target.value)} placeholder="غير محدود" /></label>
              <label className="ad-field"><span>ينتهي في (اختياري)</span><input className="ad-input ad-input-ltr" type="datetime-local" value={codeExpires} onChange={(e) => setCodeExpires(e.target.value)} /></label>
              <div className="ad-field" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="ad-btn ad-btn--dark" onClick={createCode} disabled={codeBusy}>{codeBusy ? 'جاري التوليد…' : 'توليد كود جديد'}</button>
              </div>
            </div>
            {codesLoading ? (
              <div className="ad-empty">جاري تحميل الأكواد…</div>
            ) : codes.length === 0 ? (
              <div className="ad-empty">لا توجد أكواد وصول لهذا الدروب.</div>
            ) : (
              <div className="ad-stack">
                {codes.map((c) => (
                  <div key={c.id} className="ad-row" style={{ justifyContent: 'space-between', border: '1px solid var(--ad-line)', borderRadius: 10, padding: 10 }}>
                    <div>
                      <b>{c.label || 'كود وصول'}</b>{' '}
                      <span className={`ad-badge ${c.active ? 'ad-badge--green' : 'ad-badge--red'}`}>{c.active ? 'نشط' : 'معطّل'}</span>
                      <div style={{ fontSize: 12, color: 'var(--ad-muted)', marginTop: 4 }}>
                        استُخدم {c.uses}{c.maxUses !== null ? ` / ${c.maxUses}` : ''} مرة
                        {c.expiresAt ? ` · ينتهي ${fmtDate(c.expiresAt)}` : ''}
                      </div>
                    </div>
                    <div className="ad-row">
                      <button type="button" className="ad-btn ad-btn--sm" onClick={() => toggleCode(c)}>{c.active ? 'تعطيل' : 'تفعيل'}</button>
                      <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => deleteCode(c)}>حذف</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
