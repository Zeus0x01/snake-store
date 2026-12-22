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
  automatic: boolean;
  buyQuantity: number | null;
  getQuantity: number | null;
  dropId: string | null;
  dropName?: string | null;
  status: string;
  productIds: string[];
  collectionIds: string[];
  customerIds: string[];
  redemptionsCount: number;
  createdAt: string;
};
type Option = { id: string; name: string; status?: string };
type CustomerOption = { id: string; name: string; phone: string };
type DiscountFormType = 'PERCENT' | 'FIXED' | 'FREE_SHIPPING' | 'BXGY' | 'FIRST_ORDER';

const TYPE_LABELS: Record<string, string> = {
  PERCENT: 'نسبة مئوية %',
  FIXED: 'مبلغ ثابت (EGP)',
  FREE_SHIPPING: 'شحن مجاني',
  BXGY: 'اشترِ واحصل (BXGY)',
  FIRST_ORDER: 'نسبة للطلب الأول',
};

function discountSummary(d: Pick<Discount, 'type' | 'value' | 'buyQuantity' | 'getQuantity'>) {
  if (d.type === 'PERCENT') return `${d.value}%`;
  if (d.type === 'FIXED') return egp(d.value);
  if (d.type === 'FREE_SHIPPING') return 'شحن مجاني';
  if (d.type === 'BXGY') return `اشترِ ${d.buyQuantity ?? 0} واحصل على ${d.getQuantity ?? 0}`;
  if (d.type === 'FIRST_ORDER') return `${d.value}% للطلب الأول`;
  return d.type;
}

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
  type: DiscountFormType;
  value: string;
  minOrderValue: string;
  maxDiscount: string;
  usageLimit: string;
  perCustomerLimit: string;
  startsAt: string;
  expiresAt: string;
  active: boolean;
  automatic: boolean;
  buyQuantity: string;
  getQuantity: string;
  dropId: string;
  customerIds: string[];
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
    automatic: false,
    buyQuantity: '2',
    getQuantity: '1',
    dropId: '',
    customerIds: [],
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
  const [drops, setDrops] = useState<Option[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [res, customersRes, dropsRes] = await Promise.all([
      adminFetch<{ discounts?: Discount[]; products?: Option[]; collections?: Option[]; drops?: Option[] }>('/api/admin/discounts'),
      adminFetch<{ customers?: CustomerOption[] }>('/api/admin/customers?pageSize=100'),
      adminFetch<{ drops?: Option[] }>('/api/admin/drops'),
    ]);
    if (res.ok) {
      setDiscounts(res.data.discounts || []);
      setProducts(res.data.products || []);
      setCollections(res.data.collections || []);
      setDrops(dropsRes.ok ? dropsRes.data.drops || [] : res.data.drops || []);
      setCustomers(customersRes.ok ? customersRes.data.customers || [] : []);
    } else {
      toast(res.data.error || 'تعذّر تحميل الكوبونات', true);
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  function openCreate() {
    setError('');
    setCustomerSearch('');
    setForm(emptyForm());
  }

  function openEdit(d: Discount) {
    setError('');
    setCustomerSearch('');
    const type: DiscountFormType = (['PERCENT', 'FIXED', 'FREE_SHIPPING', 'BXGY', 'FIRST_ORDER'] as DiscountFormType[]).includes(
      d.type as DiscountFormType,
    )
      ? (d.type as DiscountFormType)
      : 'PERCENT';
    setForm({
      id: d.id,
      code: d.code,
      type,
      value: String(d.value),
      minOrderValue: d.minOrderValue != null ? String(d.minOrderValue) : '',
      maxDiscount: d.maxDiscount != null ? String(d.maxDiscount) : '',
      usageLimit: d.usageLimit != null ? String(d.usageLimit) : '',
      perCustomerLimit: d.perCustomerLimit != null ? String(d.perCustomerLimit) : '',
      startsAt: toDateInput(d.startsAt),
      expiresAt: toDateInput(d.expiresAt),
      active: d.active,
      automatic: Boolean(d.automatic),
      buyQuantity: d.buyQuantity != null ? String(d.buyQuantity) : '2',
      getQuantity: d.getQuantity != null ? String(d.getQuantity) : '1',
      dropId: d.dropId || '',
      customerIds: d.customerIds || [],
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
    const isValueBased = form.type === 'PERCENT' || form.type === 'FIXED' || form.type === 'FIRST_ORDER';
    const value = isValueBased ? Number(form.value) : 0;
    if (!form.automatic && !form.code.trim()) return setError('كود الكوبون مطلوب (أو فعّل الخصم التلقائي)');
    if (isValueBased) {
      if (form.value.trim() === '' || !Number.isFinite(value) || value <= 0) return setError('قيمة الخصم يجب أن تكون أكبر من صفر');
      if ((form.type === 'PERCENT' || form.type === 'FIRST_ORDER') && value > 100) return setError('نسبة الخصم لا يمكن أن تتجاوز 100%');
    }
    const buyQuantity = Number(form.buyQuantity);
    const getQuantity = Number(form.getQuantity);
    if (form.type === 'BXGY') {
      if (!Number.isInteger(buyQuantity) || buyQuantity < 1 || !Number.isInteger(getQuantity) || getQuantity < 1) {
        return setError('عرض اشترِ واحصل يتطلب كميتين صحيحتين (اشترِ ≥ 1، احصل على ≥ 1)');
      }
    }
    const numOrNull = (s: string) => (s.trim() === '' ? null : Math.floor(Number(s)));
    const maxDiscount = numOrNull(form.maxDiscount);
    const minOrderValue = numOrNull(form.minOrderValue);
    const usageLimit = numOrNull(form.usageLimit);
    const perCustomerLimit = numOrNull(form.perCustomerLimit);
    if (minOrderValue !== null && (!Number.isFinite(minOrderValue) || minOrderValue < 0)) return setError('الحد الأدنى للطلب غير صالح');
    if (maxDiscount !== null && (!Number.isFinite(maxDiscount) || maxDiscount < 0)) return setError('أقصى قيمة خصم غير صالحة');
    if (usageLimit !== null && (!Number.isFinite(usageLimit) || usageLimit < 1)) return setError('حد الاستخدام غير صالح');
    if (perCustomerLimit !== null && (!Number.isFinite(perCustomerLimit) || perCustomerLimit < 1)) return setError('حد الاستخدام لكل عميل غير صالح');
    const code = form.code.trim().toUpperCase();
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      ...(code ? { code } : {}),
      type: form.type,
      value: Math.floor(value),
      minOrderValue,
      maxDiscount,
      usageLimit,
      perCustomerLimit,
      startsAt: form.startsAt ? `${form.startsAt}T00:00:00.000Z` : null,
      expiresAt: form.expiresAt ? `${form.expiresAt}T23:59:59.999Z` : null,
      active: form.active,
      automatic: form.automatic,
      buyQuantity: form.type === 'BXGY' ? Math.floor(buyQuantity) : null,
      getQuantity: form.type === 'BXGY' ? Math.floor(getQuantity) : null,
      dropId: form.dropId || null,
      customerIds: form.customerIds,
      productIds: form.productIds,
      collectionIds: form.collectionIds,
    };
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
          <p>أكواد خصم ونسبة أو مبلغ ثابت، شحن مجاني، عروض اشترِ واحصل، خصم الطلب الأول، وخصومات تلقائية.</p>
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
              <table className="ad-table ad-table--cards">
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
                      <td data-label="الكود">
                        <span className="ad-code ad-strong">{d.code}</span>
                        {d.automatic && <span className="ad-badge ad-badge--blue" style={{ marginRight: 6 }}>تلقائي</span>}
                        {d.perCustomerLimit && <div className="ad-small ad-muted">حد لكل عميل: {d.perCustomerLimit}</div>}
                      </td>
                      <td className="ad-num ad-strong" data-label="الخصم">
                        {discountSummary(d)}
                        {(d.type === 'PERCENT' || d.type === 'FIRST_ORDER' || d.type === 'BXGY' || d.type === 'FREE_SHIPPING') && d.maxDiscount ? (
                          <div className="ad-small ad-muted">حتى {egp(d.maxDiscount)}</div>
                        ) : null}
                        <div className="ad-small ad-muted">{TYPE_LABELS[d.type] || d.type}</div>
                      </td>
                      <td className="ad-num" data-label="الحد الأدنى">{d.minOrderValue ? egp(d.minOrderValue) : '—'}</td>
                      <td className="ad-num" data-label="الاستخدام">
                        {d.redemptionsCount}{d.usageLimit ? ` / ${d.usageLimit}` : ''}
                        <div className="ad-small ad-muted">مرة استخدام</div>
                      </td>
                      <td className="ad-small ad-muted" style={{ whiteSpace: 'nowrap' }} data-label="الصلاحية">
                        {d.startsAt ? `من ${fmtDateTime(d.startsAt)}` : 'فورًا'}
                        <br />
                        {d.expiresAt ? `حتى ${fmtDateTime(d.expiresAt)}` : 'بدون انتهاء'}
                      </td>
                      <td className="ad-small" data-label="النطاق">
                        {d.productIds.length === 0 &&
                        d.collectionIds.length === 0 &&
                        !d.dropId &&
                        (d.customerIds?.length || 0) === 0 ? (
                          <span className="ad-muted">كل المنتجات</span>
                        ) : (
                          <>
                            {d.productIds.length > 0 && <div>{d.productIds.length} منتج محدد</div>}
                            {d.collectionIds.length > 0 && <div>{d.collectionIds.length} مجموعة</div>}
                            {d.dropId && <div>دروب: {d.dropName || 'محدد'}</div>}
                            {(d.customerIds?.length || 0) > 0 && <div>{d.customerIds.length} عميل محدد</div>}
                          </>
                        )}
                      </td>
                      <td data-label="الحالة">
                        <span className={`ad-badge ${d.status === 'ACTIVE' ? 'ad-badge--green' : d.status === 'SCHEDULED' ? 'ad-badge--blue' : d.status === 'DISABLED' ? 'ad-badge--muted' : 'ad-badge--red'}`}>
                          {STATUS_LABELS[d.status] || d.status}
                        </span>
                      </td>
                      <td data-label="">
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
                <span>كود الكوبون {form.automatic ? '(اختياري — يُولَّد تلقائيًا)' : '*'}</span>
                <input className="ad-input ad-input-ltr" value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder={form.automatic ? 'AUTO' : 'SNAKE10'} />
                <small>أحرف إنجليزية وأرقام و _ - فقط. الخصم التلقائي يُطبق عند عدم إدخال كود.</small>
              </label>
              <label className="ad-field">
                <span>نوع الخصم *</span>
                <select className="ad-select" value={form.type} onChange={(e) => set('type', e.target.value as Form['type'])}>
                  <option value="PERCENT">نسبة مئوية %</option>
                  <option value="FIXED">مبلغ ثابت (EGP)</option>
                  <option value="FREE_SHIPPING">شحن مجاني</option>
                  <option value="BXGY">اشترِ واحصل (BXGY)</option>
                  <option value="FIRST_ORDER">نسبة للطلب الأول</option>
                </select>
              </label>
              {(form.type === 'PERCENT' || form.type === 'FIXED' || form.type === 'FIRST_ORDER') && (
                <label className="ad-field">
                  <span>{form.type === 'FIXED' ? 'المبلغ EGP' : 'النسبة %'} *</span>
                  <input className="ad-input" type="number" min={1} max={form.type === 'FIXED' ? undefined : 100} value={form.value} onChange={(e) => set('value', e.target.value)} />
                </label>
              )}
              {form.type === 'BXGY' && (
                <>
                  <label className="ad-field">
                    <span>اشترِ (عدد القطع) *</span>
                    <input className="ad-input" type="number" min={1} value={form.buyQuantity} onChange={(e) => set('buyQuantity', e.target.value)} />
                  </label>
                  <label className="ad-field">
                    <span>احصل على (مجانًا) *</span>
                    <input className="ad-input" type="number" min={1} value={form.getQuantity} onChange={(e) => set('getQuantity', e.target.value)} />
                    <small>تُخصم أرخص الوحدات المؤهلة من السلة.</small>
                  </label>
                </>
              )}
              <label className="ad-field">
                <span>الحد الأدنى لقيمة الطلب (EGP)</span>
                <input className="ad-input" type="number" min={0} value={form.minOrderValue} onChange={(e) => set('minOrderValue', e.target.value)} placeholder="بدون حد" />
              </label>
              {(form.type === 'PERCENT' || form.type === 'FIRST_ORDER' || form.type === 'BXGY' || form.type === 'FREE_SHIPPING') && (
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
              <div className="ad-field">
                <span>خصم تلقائي</span>
                <label className="ad-check" style={{ minHeight: 36 }}>
                  <input type="checkbox" checked={form.automatic} onChange={(e) => set('automatic', e.target.checked)} />
                  تطبيق تلقائي عند عدم إدخال كود
                </label>
                <small>إذا أدخل العميل كودًا صريحًا يُستخدم الكود فقط ولا يُجمع مع الخصم التلقائي.</small>
              </div>
            </div>

            {form.type === 'FIRST_ORDER' && (
              <p className="ad-muted ad-small">خصم الطلب الأول يُطبق فقط على أول طلب للعميل بعد التحقق من رقم الهاتف.</p>
            )}
            {form.type === 'FREE_SHIPPING' && (
              <p className="ad-muted ad-small">الشحن المجاني يغطي قيمة الشحن بالكامل (مع مراعاة أقصى قيمة خصم إن وُجدت).</p>
            )}

            <div className="ad-field">
              <span>تقييد الكوبون بدروب محدد</span>
              <select className="ad-select" value={form.dropId} onChange={(e) => set('dropId', e.target.value)}>
                <option value="">بدون تقييد بدروب</option>
                {drops.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}{d.status ? ` — ${d.status}` : ''}</option>
                ))}
              </select>
              <small>يقصر المنتجات المؤهلة على منتجات الدروب المحدد.</small>
            </div>

            <div className="ad-field">
              <span>تقييد الكوبون بعملاء محددين (اختياري)</span>
              <input
                className="ad-input"
                placeholder="بحث بالاسم أو رقم الهاتف…"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
              />
              <div className="ad-chips" style={{ maxHeight: 130, overflowY: 'auto', padding: 4, border: '1px solid var(--ad-line)', borderRadius: 10, marginTop: 6 }}>
                {customers.length === 0 && <span className="ad-muted">لا يوجد عملاء متاحون للاختيار.</span>}
                {customers
                  .filter((c) => {
                    const q = customerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return c.name.toLowerCase().includes(q) || c.phone.includes(q.replace(/\D/g, '') || q);
                  })
                  .map((c) => {
                    const on = form.customerIds.includes(c.id);
                    return (
                      <button key={c.id} type="button" className={`ad-chip${on ? ' is-active' : ''}`} onClick={() => set('customerIds', on ? form.customerIds.filter((x) => x !== c.id) : [...form.customerIds, c.id])}>
                        {c.name} — {c.phone}
                      </button>
                    );
                  })}
              </div>
              {form.customerIds.length > 0 && <small>تم تحديد {form.customerIds.length} عميل.</small>}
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
