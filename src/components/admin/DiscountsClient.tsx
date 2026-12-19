'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal, egp, fmtDateTime } from '@/components/admin/AdminUI';

type Discount = {
  id: string;
  code: string;
  type: string;
  value: number;
  minOrderValue: number | null;
  maxDiscount: number | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  active: boolean;
  status: string;
  productIds: string[];
  collectionIds: string[];
  redemptionsCount: number;
  createdAt: string;
};
type Option = { id: string; name: string };

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'نشط الآن',
  DISABLED: 'معطّل',
  SCHEDULED: 'مجدول',
  EXPIRED: 'منتهي',
  USED_UP: 'استُنفد',
};

type Form = {
  id?: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: string;
  minOrderValue: string;
  maxDiscount: string;
  usageLimit: string;
  perCustomerLimit: string;
  startsAt: string;
  expiresAt: string;
  active: boolean;
  productIds: string[];
  collectionIds: string[];
};

function emptyForm(): Form {
  return {
    code: '',
    type: 'PERCENT',
    value: '',
    minOrderValue: '',
    maxDiscount: '',
    usageLimit: '',
    perCustomerLimit: '1',
    startsAt: '',
    expiresAt: '',
    active: true,
    productIds: [],
    collectionIds: [],
  };
}

function toDateInput(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export default function DiscountsClient() {
  const toast = useAdminToast();
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [products, setProducts] = useState<Option[]>([]);
  const [collections, setCollections] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ discounts?: Discount[]; products?: Option[]; collections?: Option[] }>('/api/admin/discounts');
    if (res.ok) {
      setDiscounts(res.data.discounts || []);
      setProducts(res.data.products || []);
      setCollections(res.data.collections || []);
    } else {
      toast(res.data.error || 'تعذّر تحميل الكوبونات', true);
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  function openCreate() {
    setError('');
    setForm(emptyForm());
  }

  function openEdit(d: Discount) {
    setError('');
    setForm({
      id: d.id,
      code: d.code,
      type: d.type === 'FIXED' ? 'FIXED' : 'PERCENT',
      value: String(d.value),
      minOrderValue: d.minOrderValue != null ? String(d.minOrderValue) : '',
      maxDiscount: d.maxDiscount != null ? String(d.maxDiscount) : '',
      usageLimit: d.usageLimit != null ? String(d.usageLimit) : '',
      perCustomerLimit: d.perCustomerLimit != null ? String(d.perCustomerLimit) : '',
      startsAt: toDateInput(d.startsAt),
      expiresAt: toDateInput(d.expiresAt),
      active: d.active,
      productIds: d.productIds,
      collectionIds: d.collectionIds,
    });
  }

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function save() {
    if (!form) return;
    setError('');
    const value = Number(form.value);
    if (!form.code.trim()) return setError('كود الكوبون مطلوب');
    if (!Number.isFinite(value) || value <= 0) return setError('قيمة الخصم يجب أن تكون أكبر من صفر');
    if (form.type === 'PERCENT' && value > 100) return setError('نسبة الخصم لا يمكن أن تتجاوز 100%');
    const numOrNull = (s: string) => (s.trim() === '' ? null : Math.floor(Number(s)));
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      code: form.code,
      type: form.type,
      value: Math.floor(value),
      minOrderValue: numOrNull(form.minOrderValue),
      maxDiscount: numOrNull(form.maxDiscount),
      usageLimit: numOrNull(form.usageLimit),
      perCustomerLimit: numOrNull(form.perCustomerLimit),
      startsAt: form.startsAt ? `${form.startsAt}T00:00:00.000Z` : null,
      expiresAt: form.expiresAt ? `${form.expiresAt}T23:59:59.999Z` : null,
      active: form.active,
      productIds: form.productIds,
      collectionIds: form.collectionIds,
    };
    if (payload.minOrderValue !== null && (!Number.isFinite(payload.minOrderValue) || payload.minOrderValue < 0)) return setError('الحد الأدنى للطلب غير صالح');
    if (payload.usageLimit !== null && (!Number.isFinite(payload.usageLimit) || payload.usageLimit < 1)) return setError('حد الاستخدام غير صالح');
    setBusy(true);
    const res = form.id
      ? await adminFetch('/api/admin/discounts', { method: 'PATCH', json: payload })
      : await adminFetch('/api/admin/discounts', { method: 'POST', json: payload });
    setBusy(false);
    if (!res.ok) return setError(res.data.error || 'تعذّر حفظ الكوبون');
    toast(form.id ? 'تم تحديث الكوبون' : 'تم إنشاء الكوبون');
    setForm(null);
    void load();
  }

  async function toggleActive(d: Discount) {
    const res = await adminFetch('/api/admin/discounts', { method: 'PATCH', json: { id: d.id, active: !d.active } });
    if (!res.ok) return toast(res.data.error || 'تعذّر تحديث الكوبون', true);
    toast(d.active ? 'تم تعطيل الكوبون' : 'تم تفعيل الكوبون');
    void load();
  }

  async function remove(d: Discount) {
    if (!window.confirm(`حذف الكوبون ${d.code}؟ إذا كان له استخدامات سابقة فسيتم تعطيله فقط.`)) return;
    const res = await adminFetch<{ deleted?: boolean; disabled?: boolean }>(`/api/admin/discounts?id=${encodeURIComponent(d.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر حذف الكوبون', true);
    toast(res.data.disabled ? 'تم تعطيل الكوبون (له استخدامات سابقة)' : 'تم حذف الكوبون');
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>الكوبونات والخصومات</h1>
          <p>أكواد خصم بنسبة أو مبلغ ثابت، مع حدود الاستخدام والنطاق وتواريخ الصلاحية.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn ad-btn--dark" onClick={openCreate}>+ كوبون جديد</button>
        </div>
      </div>

      <div className="ad-card">
        <div className="ad-card-head">
          <div>
            <h2>قائمة الكوبونات</h2>
            <p>{discounts.length} كوبون</p>
          </div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل الكوبونات…</div>
          ) : discounts.length === 0 ? (
            <div className="ad-empty"><b>لا توجد كوبونات</b>أنشئ أول كوبون ليظهر للعملاء في السلة.</div>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th>الكود</th>
                    <th>الخصم</th>
                    <th>الحد الأدنى</th>
                    <th>الاستخدام</th>
                    <th>الصلاحية</th>
                    <th>النطاق</th>
                    <th>الحالة</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {discounts.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <span className="ad-code ad-strong">{d.code}</span>
                        {d.perCustomerLimit && <div className="ad-small ad-muted">حد لكل عميل: {d.perCustomerLimit}</div>}
                      </td>
                      <td className="ad-num ad-strong">
                        {d.type === 'PERCENT' ? `${d.value}%` : egp(d.value)}
                        {d.type === 'PERCENT' && d.maxDiscount ? <div className="ad-small ad-muted">حتى {egp(d.maxDiscount)}</div> : null}
                      </td>
                      <td className="ad-num">{d.minOrderValue ? egp(d.minOrderValue) : '—'}</td>
                      <td className="ad-num">
                        {d.redemptionsCount}{d.usageLimit ? ` / ${d.usageLimit}` : ''}
                        <div className="ad-small ad-muted">مرة استخدام</div>
                      </td>
                      <td className="ad-small ad-muted" style={{ whiteSpace: 'nowrap' }}>
                        {d.startsAt ? `من ${fmtDateTime(d.startsAt)}` : 'فورًا'}
                        <br />
                        {d.expiresAt ? `حتى ${fmtDateTime(d.expiresAt)}` : 'بدون انتهاء'}
                      </td>
                      <td className="ad-small">
                        {d.productIds.length === 0 && d.collectionIds.length === 0 ? (
                          <span className="ad-muted">كل المنتجات</span>
                        ) : (
                          <>
                            {d.productIds.length > 0 && <div>{d.productIds.length} منتج محدد</div>}
                            {d.collectionIds.length > 0 && <div>{d.collectionIds.length} مجموعة</div>}
                          </>
                        )}
                      </td>
                      <td>
                        <span className={`ad-badge ${d.status === 'ACTIVE' ? 'ad-badge--green' : d.status === 'SCHEDULED' ? 'ad-badge--blue' : d.status === 'DISABLED' ? 'ad-badge--muted' : 'ad-badge--red'}`}>
                          {STATUS_LABELS[d.status] || d.status}
                        </span>
                      </td>
                      <td>
                        <div className="ad-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <button type="button" className="ad-btn ad-btn--sm" onClick={() => openEdit(d)}>تعديل</button>
                          <button type="button" className="ad-btn ad-btn--sm" onClick={() => toggleActive(d)}>{d.active ? 'تعطيل' : 'تفعيل'}</button>
                          <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => remove(d)}>حذف</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {form && (
        <Modal
          title={form.id ? `تعديل كوبون — ${form.code}` : 'إنشاء كوبون جديد'}
          onClose={() => { if (!busy) setForm(null); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setForm(null)} disabled={busy}>إلغاء</button>
              <button type="button" className="ad-btn ad-btn--dark" onClick={save} disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ الكوبون'}</button>
            </>
          }
        >
          {error && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{error}</div>}
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field">
                <span>كود الكوبون *</span>
                <input className="ad-input ad-input-ltr" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="SNAKE10" />
                <small>أحرف إنجليزية وأرقام و _ - فقط. سيُحوَّل تلقائيًا لحروف كبيرة.</small>
              </label>
              <label className="ad-field">
                <span>نوع الخصم *</span>
                <select className="ad-select" value={form.type} onChange={(e) => set('type', e.target.value as Form['type'])}>
                  <option value="PERCENT">نسبة مئوية %</option>
                  <option value="FIXED">مبلغ ثابت (EGP)</option>
                </select>
              </label>
              <label className="ad-field">
                <span>{form.type === 'PERCENT' ? 'النسبة %' : 'المبلغ EGP'} *</span>
                <input className="ad-input" type="number" min={1} value={form.value} onChange={(e) => set('value', e.target.value)} />
              </label>
              <label className="ad-field">
                <span>الحد الأدنى لقيمة الطلب (EGP)</span>
                <input className="ad-input" type="number" min={0} value={form.minOrderValue} onChange={(e) => set('minOrderValue', e.target.value)} placeholder="بدون حد" />
              </label>
              {form.type === 'PERCENT' && (
                <label className="ad-field">
                  <span>أقصى قيمة خصم (EGP)</span>
                  <input className="ad-input" type="number" min={0} value={form.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} placeholder="بدون حد" />
                </label>
              )}
              <label className="ad-field">
                <span>حد الاستخدام الكلي</span>
                <input className="ad-input" type="number" min={1} value={form.usageLimit} onChange={(e) => set('usageLimit', e.target.value)} placeholder="غير محدود" />
              </label>
              <label className="ad-field">
                <span>حد الاستخدام لكل عميل</span>
                <input className="ad-input" type="number" min={1} value={form.perCustomerLimit} onChange={(e) => set('perCustomerLimit', e.target.value)} placeholder="غير محدود" />
              </label>
              <label className="ad-field">
                <span>تاريخ البداية</span>
                <input className="ad-input ad-input-ltr" type="date" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
              </label>
              <label className="ad-field">
                <span>تاريخ الانتهاء</span>
                <input className="ad-input ad-input-ltr" type="date" value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} />
              </label>
              <div className="ad-field">
                <span>الحالة</span>
                <label className="ad-check" style={{ minHeight: 36 }}>
                  <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
                  الكوبون مفعّل
                </label>
              </div>
            </div>

            <div className="ad-field">
              <span>تقييد الكوبون بمنتجات محددة (اترك الكل فارغًا لتطبيقه على كل المنتجات)</span>
              <div className="ad-chips" style={{ maxHeight: 130, overflowY: 'auto', padding: 4, border: '1px solid var(--ad-line)', borderRadius: 10 }}>
                {products.length === 0 && <span className="ad-muted">لا توجد منتجات.</span>}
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
            {collections.length > 0 && (
              <div className="ad-field">
                <span>تقييد الكوبون بمجموعات محددة</span>
                <div className="ad-chips">
                  {collections.map((c) => {
                    const on = form.collectionIds.includes(c.id);
                    return (
                      <button key={c.id} type="button" className={`ad-chip${on ? ' is-active' : ''}`} onClick={() => set('collectionIds', on ? form.collectionIds.filter((x) => x !== c.id) : [...form.collectionIds, c.id])}>
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
