'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal, egp, fmtDateTime } from '@/components/admin/AdminUI';

type Provider = {
  id: string;
  name: string;
  code: string;
  mode: string;
  active: boolean;
  trackingUrlTemplate: string | null;
  apiBaseUrl: string | null;
  notes: string | null;
  lastError: string | null;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  createdAt: string;
  updatedAt: string;
};

type ReturnItem = {
  id: string;
  quantity: number;
  restock: boolean;
  restockedAt: string | null;
  orderItem: { id: number; name: string; size: string; price: number; qty: number };
};
type ReturnRow = {
  id: string;
  status: string;
  reason: string | null;
  note: string | null;
  refundAmount: string | number;
  createdAt: string;
  completedAt: string | null;
  trackingNumber: string | null;
  order: { id: string; number: string; customerName: string; phone: string; status: string };
  items: ReturnItem[];
  shippingProvider: { id: string; name: string; code: string } | null;
};
type ExchangeRow = {
  id: string;
  status: string;
  reason: string | null;
  createdAt: string;
  order: { id: string; number: string; customerName: string; phone: string; status: string };
  items: { id: string; productId: string; size: string; quantity: number; stockAppliedAt: string | null; product: { name: string; slug: string } }[];
};

const RETURN_STATUS: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: 'قيد الطلب', cls: 'ad-badge--amber' },
  APPROVED: { label: 'موافق عليه', cls: 'ad-badge--blue' },
  RECEIVED: { label: 'تم الاستلام', cls: 'ad-badge--blue' },
  COMPLETED: { label: 'مكتمل', cls: 'ad-badge--green' },
  REJECTED: { label: 'مرفوض', cls: 'ad-badge--red' },
  CANCELLED: { label: 'ملغي', cls: 'ad-badge--muted' },
};

const RETURN_ACTIONS: Record<string, { action: string; label: string }[]> = {
  REQUESTED: [
    { action: 'approve', label: 'موافقة' },
    { action: 'reject', label: 'رفض' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  APPROVED: [
    { action: 'receive', label: 'استلام' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  RECEIVED: [{ action: 'complete', label: 'إكمال' }],
};

const EXCHANGE_STATUS: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: 'قيد الطلب', cls: 'ad-badge--amber' },
  APPROVED: { label: 'موافق عليه', cls: 'ad-badge--blue' },
  SHIPPED: { label: 'تم الشحن', cls: 'ad-badge--blue' },
  COMPLETED: { label: 'مكتمل', cls: 'ad-badge--green' },
  CANCELLED: { label: 'ملغي', cls: 'ad-badge--muted' },
};

const EXCHANGE_ACTIONS: Record<string, { action: string; label: string }[]> = {
  REQUESTED: [
    { action: 'approve', label: 'موافقة' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  APPROVED: [
    { action: 'ship', label: 'تم الشحن' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  SHIPPED: [{ action: 'complete', label: 'إكمال' }],
};

type ProviderForm = {
  id: string;
  name: string;
  code: string;
  mode: string;
  active: boolean;
  trackingUrlTemplate: string;
  apiBaseUrl: string;
  apiKey: string;
  apiSecret: string;
  notes: string;
};

function emptyForm(): ProviderForm {
  return { id: '', name: '', code: '', mode: 'MANUAL', active: true, trackingUrlTemplate: '', apiBaseUrl: '', apiKey: '', apiSecret: '', notes: '' };
}

export default function OperationsClient({ canManage }: { canManage: boolean }) {
  const toast = useAdminToast();
  const [tab, setTab] = useState<'providers' | 'returns' | 'exchanges'>('providers');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState<ProviderForm>(emptyForm);
  const [formOpen, setFormOpen] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [clearSecret, setClearSecret] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [p, r, e] = await Promise.all([
      adminFetch<{ providers?: Provider[] }>('/api/admin/shipping-providers', { cache: 'no-store' }),
      adminFetch<{ returns?: ReturnRow[] }>('/api/admin/returns', { cache: 'no-store' }),
      adminFetch<{ exchanges?: ExchangeRow[] }>('/api/admin/exchanges', { cache: 'no-store' }),
    ]);
    if (p.ok) setProviders(p.data.providers || []);
    if (r.ok) setReturns(r.data.returns || []);
    if (e.ok) setExchanges(e.data.exchanges || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openNew() {
    setForm(emptyForm());
    setClearKey(false);
    setClearSecret(false);
    setFormOpen(true);
  }

  function openEdit(p: Provider) {
    setForm({
      id: p.id,
      name: p.name,
      code: p.code,
      mode: p.mode,
      active: p.active,
      trackingUrlTemplate: p.trackingUrlTemplate || '',
      apiBaseUrl: p.apiBaseUrl || '',
      apiKey: '',
      apiSecret: '',
      notes: p.notes || '',
    });
    setClearKey(false);
    setClearSecret(false);
    setFormOpen(true);
  }

  async function saveProvider() {
    if (form.name.trim().length < 2) {
      toast('اسم المزود مطلوب', true);
      return;
    }
    setBusy('provider');
    const res = await adminFetch<{ error?: string }>('/api/admin/shipping-providers', {
      method: form.id ? 'PATCH' : 'POST',
      json: {
        id: form.id || undefined,
        name: form.name,
        code: form.code || form.name,
        mode: form.mode,
        active: form.active,
        trackingUrlTemplate: form.trackingUrlTemplate || null,
        apiBaseUrl: form.apiBaseUrl || null,
        apiKey: form.apiKey || undefined,
        apiSecret: form.apiSecret || undefined,
        clearApiKey: clearKey,
        clearApiSecret: clearSecret,
        notes: form.notes || null,
      },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر حفظ المزود', true);
      return;
    }
    setFormOpen(false);
    await load();
    toast('تم حفظ مزود الشحن');
  }

  async function toggleProvider(p: Provider) {
    setBusy(`toggle-${p.id}`);
    await adminFetch('/api/admin/shipping-providers', { method: 'PATCH', json: { id: p.id, active: !p.active } });
    setBusy('');
    await load();
  }

  async function deleteProvider(p: Provider) {
    if (!window.confirm(`حذف مزود الشحن «${p.name}»؟`)) return;
    setBusy(`del-${p.id}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/shipping-providers', { method: 'DELETE', json: { id: p.id } });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر حذف المزود', true);
      return;
    }
    await load();
    toast('تم حذف المزود');
  }

  async function returnAction(id: string, action: string) {
    if (action === 'complete' && !window.confirm('إكمال المرتجع سيسجل استردادًا ماليًا بمجموع قيمة القطع. متابعة؟')) return;
    setBusy(`ret-${id}-${action}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/returns', { method: 'PATCH', json: { id, action } });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر تحديث المرتجع', true);
      return;
    }
    await load();
    toast('تم تحديث المرتجع');
  }

  async function exchangeAction(id: string, action: string) {
    if (action === 'complete' && !window.confirm('إكمال الاستبدال سيخصم القطع البديلة من المخزون. متابعة؟')) return;
    setBusy(`exc-${id}-${action}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/exchanges', { method: 'PATCH', json: { id, action } });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر تحديث الاستبدال', true);
      return;
    }
    await load();
    toast('تم تحديث الاستبدال');
  }

  return (
    <div data-operations>
      <div className="ad-page-head">
        <div>
          <p className="ad-kicker">CONTROL / 04 — OPERATIONS</p>
          <h1>التشغيل والشحن</h1>
          <p>مزودو الشحن، المرتجعات، والاستبدالات. كل الخصومات من المخزون والاستردادات تُنفَّذ مرة واحدة فقط على السيرفر.</p>
        </div>
        <div className="ad-actions">
          {canManage && (
            <button type="button" className="ad-btn ad-btn--dark" data-action="new-provider" onClick={openNew}>+ مزود شحن</button>
          )}
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      <div className="ad-stats">
        <div className="ad-stat">
          <span className="ad-stat-label">مزودو الشحن</span>
          <span className="ad-stat-value">{providers.length}</span>
          <span className="ad-stat-sub">{providers.filter((p) => p.active).length} نشط</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">مرتجعات مفتوحة</span>
          <span className="ad-stat-value">{returns.filter((r) => !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(r.status)).length}</span>
          <span className="ad-stat-sub">من إجمالي {returns.length}</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">استبدالات مفتوحة</span>
          <span className="ad-stat-value">{exchanges.filter((e) => !['COMPLETED', 'CANCELLED'].includes(e.status)).length}</span>
          <span className="ad-stat-sub">من إجمالي {exchanges.length}</span>
        </div>
      </div>

      <div className="ad-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'providers'} className={`ad-tab${tab === 'providers' ? ' is-active' : ''}`} onClick={() => setTab('providers')}>مزودو الشحن</button>
        <button type="button" role="tab" aria-selected={tab === 'returns'} className={`ad-tab${tab === 'returns' ? ' is-active' : ''}`} onClick={() => setTab('returns')}>المرتجعات ({returns.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'exchanges'} className={`ad-tab${tab === 'exchanges' ? ' is-active' : ''}`} onClick={() => setTab('exchanges')}>الاستبدالات ({exchanges.length})</button>
      </div>

      {tab === 'providers' && (
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>مزودو الشحن</h2>
              <p>وضع MANUAL يستخدم بوليصة قابلة للطباعة. مفاتيح API تُشفَّر ولا تُعرض مرة أخرى.</p>
            </div>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {loading ? (
              <div className="ad-empty">جاري التحميل…</div>
            ) : providers.length === 0 ? (
              <div className="ad-empty"><b>لا يوجد مزودو شحن</b>أضف أول مزود (مثال: Bosta / Aramex) لتفعيل بوالص الشحن.</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead>
                    <tr><th>المزود</th><th>الكود</th><th>الوضع</th><th>التتبع</th><th>الحالة</th><th>الأسرار</th><th></th></tr>
                  </thead>
                  <tbody>
                    {providers.map((p) => (
                      <tr key={p.id}>
                        <td data-label="المزود">
                          <span className="ad-strong">{p.name}</span>
                          {p.notes && <div className="ad-small ad-muted">{p.notes}</div>}
                        </td>
                        <td data-label="الكود"><span className="ad-code">{p.code}</span></td>
                        <td data-label="الوضع"><span className="ad-badge ad-badge--dark">{p.mode}</span></td>
                        <td data-label="التتبع" className="ad-small ad-muted" style={{ direction: 'ltr', textAlign: 'right' }}>
                          {p.trackingUrlTemplate || '—'}
                        </td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${p.active ? 'ad-badge--green' : 'ad-badge--muted'}`}>{p.active ? 'نشط' : 'معطل'}</span>
                        </td>
                        <td data-label="الأسرار" className="ad-small">
                          {p.hasApiKey ? 'API Key ✓' : 'بدون Key'} · {p.hasApiSecret ? 'Secret ✓' : 'بدون Secret'}
                        </td>
                        <td data-label="إجراءات">
                          {canManage && (
                            <div className="ad-row">
                              <button type="button" className="ad-btn ad-btn--sm" onClick={() => openEdit(p)}>تعديل</button>
                              <button type="button" className="ad-btn ad-btn--sm" disabled={busy === `toggle-${p.id}`} onClick={() => void toggleProvider(p)}>
                                {p.active ? 'تعطيل' : 'تفعيل'}
                              </button>
                              <button type="button" className="ad-btn ad-btn--sm ad-btn--red" disabled={busy === `del-${p.id}`} onClick={() => void deleteProvider(p)}>حذف</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'returns' && (
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>المرتجعات</h2>
              <p>تُسجَّل من صفحة الطلب. الاستلام يرجع المخزون (اختياري لكل قطعة)، والإكمال يسجل الاسترداد.</p>
            </div>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {loading ? (
              <div className="ad-empty">جاري التحميل…</div>
            ) : returns.length === 0 ? (
              <div className="ad-empty"><b>لا توجد مرتجعات</b>سجّل مرتجعًا من صفحة تفاصيل الطلب.</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead>
                    <tr><th>الطلب</th><th>القطع</th><th>السبب</th><th>الاسترداد</th><th>الحالة</th><th>التاريخ</th><th></th></tr>
                  </thead>
                  <tbody>
                    {returns.map((r) => (
                      <tr key={r.id}>
                        <td data-label="الطلب">
                          <a href={`/admin/orders/${r.order.id}`} className="ad-strong" style={{ textDecoration: 'underline' }}>{r.order.number}</a>
                          <div className="ad-small ad-muted">{r.order.customerName}</div>
                        </td>
                        <td data-label="القطع" className="ad-small">
                          {r.items.map((it) => <div key={it.id}>{it.orderItem.name} ({it.orderItem.size}) ×{it.quantity}{it.restockedAt ? ' · أُعيد للمخزون' : ''}</div>)}
                        </td>
                        <td data-label="السبب" className="ad-small">{r.reason || '—'}</td>
                        <td data-label="الاسترداد" className="ad-num">{Number(r.refundAmount) > 0 ? egp(Number(r.refundAmount)) : '—'}</td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${RETURN_STATUS[r.status]?.cls || 'ad-badge--muted'}`}>{RETURN_STATUS[r.status]?.label || r.status}</span>
                        </td>
                        <td data-label="التاريخ" className="ad-small ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(r.createdAt)}</td>
                        <td data-label="إجراءات">
                          {canManage && RETURN_ACTIONS[r.status] && (
                            <div className="ad-row">
                              {RETURN_ACTIONS[r.status].map((a) => (
                                <button
                                  key={a.action}
                                  type="button"
                                  className={`ad-btn ad-btn--sm${a.action === 'cancel' || a.action === 'reject' ? ' ad-btn--red' : a.action === 'approve' || a.action === 'complete' ? ' ad-btn--green' : ''}`}
                                  disabled={Boolean(busy)}
                                  onClick={() => void returnAction(r.id, a.action)}
                                >
                                  {busy === `ret-${r.id}-${a.action}` ? '…' : a.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'exchanges' && (
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>الاستبدالات</h2>
              <p>الإكمال يخصم القطع البديلة من المخزون مرة واحدة فقط.</p>
            </div>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {loading ? (
              <div className="ad-empty">جاري التحميل…</div>
            ) : exchanges.length === 0 ? (
              <div className="ad-empty"><b>لا توجد استبدالات</b>تُسجَّل عبر POST /api/admin/exchanges مع الطلب والقطعة البديلة.</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead>
                    <tr><th>الطلب</th><th>القطع البديلة</th><th>السبب</th><th>الحالة</th><th>التاريخ</th><th></th></tr>
                  </thead>
                  <tbody>
                    {exchanges.map((ex) => (
                      <tr key={ex.id}>
                        <td data-label="الطلب">
                          <a href={`/admin/orders/${ex.order.id}`} className="ad-strong" style={{ textDecoration: 'underline' }}>{ex.order.number}</a>
                          <div className="ad-small ad-muted">{ex.order.customerName}</div>
                        </td>
                        <td data-label="القطع البديلة" className="ad-small">
                          {ex.items.map((it) => <div key={it.id}>{it.product?.name || it.productId} ({it.size}) ×{it.quantity}{it.stockAppliedAt ? ' · خُصم من المخزون' : ''}</div>)}
                        </td>
                        <td data-label="السبب" className="ad-small">{ex.reason || '—'}</td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${EXCHANGE_STATUS[ex.status]?.cls || 'ad-badge--muted'}`}>{EXCHANGE_STATUS[ex.status]?.label || ex.status}</span>
                        </td>
                        <td data-label="التاريخ" className="ad-small ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(ex.createdAt)}</td>
                        <td data-label="إجراءات">
                          {canManage && EXCHANGE_ACTIONS[ex.status] && (
                            <div className="ad-row">
                              {EXCHANGE_ACTIONS[ex.status].map((a) => (
                                <button
                                  key={a.action}
                                  type="button"
                                  className={`ad-btn ad-btn--sm${a.action === 'cancel' ? ' ad-btn--red' : a.action === 'complete' ? ' ad-btn--green' : ''}`}
                                  disabled={Boolean(busy)}
                                  onClick={() => void exchangeAction(ex.id, a.action)}
                                >
                                  {busy === `exc-${ex.id}-${a.action}` ? '…' : a.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {formOpen && (
        <Modal
          title={form.id ? 'تعديل مزود الشحن' : 'مزود شحن جديد'}
          onClose={() => { if (busy !== 'provider') setFormOpen(false); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setFormOpen(false)} disabled={busy === 'provider'}>تراجع</button>
              <button type="button" className="ad-btn ad-btn--dark" disabled={busy === 'provider'} onClick={() => void saveProvider()}>
                {busy === 'provider' ? 'جاري الحفظ…' : 'حفظ المزود'}
              </button>
            </>
          }
        >
          <div className="ad-form-grid">
            <label className="ad-field">
              <span>الاسم</span>
              <input className="ad-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Bosta" />
            </label>
            <label className="ad-field">
              <span>الكود</span>
              <input className="ad-input ad-input-ltr" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="bosta" />
            </label>
            <label className="ad-field">
              <span>الوضع</span>
              <select className="ad-select" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                <option value="MANUAL">يدوي (بوليصة قابلة للطباعة)</option>
                <option value="API">API</option>
              </select>
            </label>
            <label className="ad-field ad-span-2">
              <span>قالب رابط التتبع (يحتوي على {'{tracking}'})</span>
              <input className="ad-input ad-input-ltr" value={form.trackingUrlTemplate} onChange={(e) => setForm({ ...form, trackingUrlTemplate: e.target.value })} placeholder="https://track.bosta.co/track/{tracking}" />
            </label>
            <label className="ad-field ad-span-2">
              <span>رابط API (اختياري)</span>
              <input className="ad-input ad-input-ltr" value={form.apiBaseUrl} onChange={(e) => setForm({ ...form, apiBaseUrl: e.target.value })} placeholder="https://api.bosta.co" />
            </label>
            <label className="ad-field">
              <span>API Key {form.id ? (clearKey ? '(سيُحذف)' : '(اتركه فارغًا للإبقاء على الحالي)') : ''}</span>
              <input className="ad-input ad-input-ltr" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => { setForm({ ...form, apiKey: e.target.value }); setClearKey(false); }} />
            </label>
            <label className="ad-field">
              <span>API Secret {form.id ? (clearSecret ? '(سيُحذف)' : '(اتركه فارغًا للإبقاء على الحالي)') : ''}</span>
              <input className="ad-input ad-input-ltr" type="password" autoComplete="off" value={form.apiSecret} onChange={(e) => { setForm({ ...form, apiSecret: e.target.value }); setClearSecret(false); }} />
            </label>
            {form.id && (
              <div className="ad-row ad-span-2">
                <label className="ad-check"><input type="checkbox" checked={clearKey} onChange={(e) => { setClearKey(e.target.checked); if (e.target.checked) setForm({ ...form, apiKey: '' }); }} /> حذف API Key المحفوظ</label>
                <label className="ad-check"><input type="checkbox" checked={clearSecret} onChange={(e) => { setClearSecret(e.target.checked); if (e.target.checked) setForm({ ...form, apiSecret: '' }); }} /> حذف API Secret المحفوظ</label>
              </div>
            )}
            <label className="ad-field ad-span-2">
              <span>ملاحظات</span>
              <textarea className="ad-textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
            <label className="ad-check ad-span-2">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> نشط
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
