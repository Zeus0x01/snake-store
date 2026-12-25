'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal, fmtDateTime } from '@/components/admin/AdminUI';
import {
  AUTOMATION_ACTIONS,
  AUTOMATION_ACTION_LABELS,
  AUTOMATION_TRIGGERS,
  AUTOMATION_TRIGGER_LABELS,
  type AutomationAction,
} from '@/lib/automations';

type Rule = {
  id: string;
  name: string;
  trigger: string;
  conditions: Record<string, unknown> | null;
  actions: AutomationAction[];
  enabled: boolean;
  lastRunAt: string | null;
  failureCount: number;
  runCount: number;
  lastRun: { status: string; createdAt: string; error: string | null } | null;
};

type Run = {
  id: string;
  ruleId: string;
  eventKey: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  rule: { id: string; name: string; trigger: string };
  actions: { id: string; actionIndex: number; actionType: string; status: string; attempts: number; error: string | null }[];
};

const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'في الانتظار', cls: 'ad-badge--muted' },
  RUNNING: { label: 'جاري التنفيذ', cls: 'ad-badge--amber' },
  SUCCESS: { label: 'نجح', cls: 'ad-badge--green' },
  RETRYING: { label: 'إعادة المحاولة', cls: 'ad-badge--amber' },
  FAILED: { label: 'فشل', cls: 'ad-badge--red' },
};

type RuleForm = {
  id: string;
  name: string;
  trigger: string;
  enabled: boolean;
  conditions: { minTotal: string; maxTotal: string; paymentMethod: string; orderStatus: string; productId: string; dropId: string; customerTag: string };
  actions: AutomationAction[];
};

function emptyRule(): RuleForm {
  return {
    id: '',
    name: '',
    trigger: 'NEW_ORDER_CREATED',
    enabled: true,
    conditions: { minTotal: '', maxTotal: '', paymentMethod: '', orderStatus: '', productId: '', dropId: '', customerTag: '' },
    actions: [{ type: 'SEND_ADMIN_NOTIFICATION', title: '', body: '' }],
  };
}

function actionsToForm(actions: AutomationAction[]): AutomationAction[] {
  return actions.length ? actions.map((a) => ({ ...a })) : [{ type: 'SEND_ADMIN_NOTIFICATION' }];
}

function conditionsToForm(conditions: Record<string, unknown> | null): RuleForm['conditions'] {
  const c = conditions || {};
  const s = (v: unknown) => (v === undefined || v === null ? '' : String(v));
  return {
    minTotal: s(c.minTotal),
    maxTotal: s(c.maxTotal),
    paymentMethod: s(c.paymentMethod),
    orderStatus: s(c.orderStatus),
    productId: s(c.productId),
    dropId: s(c.dropId),
    customerTag: s(c.customerTag),
  };
}

export default function AutomationsClient({ canManage }: { canManage: boolean }) {
  const toast = useAdminToast();
  const [tab, setTab] = useState<'rules' | 'runs'>('rules');
  const [rules, setRules] = useState<Rule[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState<RuleForm>(emptyRule);
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [r, x] = await Promise.all([
      adminFetch<{ rules?: Rule[] }>('/api/admin/automations', { cache: 'no-store' }),
      adminFetch<{ runs?: Run[] }>('/api/admin/automations/runs?limit=40', { cache: 'no-store' }),
    ]);
    if (r.ok) setRules(r.data.rules || []);
    if (x.ok) setRuns(x.data.runs || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openNew() {
    setForm(emptyRule());
    setFormOpen(true);
  }

  function openEdit(rule: Rule) {
    setForm({
      id: rule.id,
      name: rule.name,
      trigger: rule.trigger,
      enabled: rule.enabled,
      conditions: conditionsToForm(rule.conditions),
      actions: actionsToForm(Array.isArray(rule.actions) ? rule.actions : []),
    });
    setFormOpen(true);
  }

  function buildPayload() {
    const c = form.conditions;
    const conditions: Record<string, unknown> = {};
    if (c.minTotal.trim() !== '') conditions.minTotal = Number(c.minTotal);
    if (c.maxTotal.trim() !== '') conditions.maxTotal = Number(c.maxTotal);
    if (c.paymentMethod) conditions.paymentMethod = c.paymentMethod;
    if (c.orderStatus.trim()) conditions.orderStatus = c.orderStatus.trim().toUpperCase();
    if (c.productId.trim()) conditions.productId = c.productId.trim();
    if (c.dropId.trim()) conditions.dropId = c.dropId.trim();
    if (c.customerTag.trim()) conditions.customerTag = c.customerTag.trim();
    const actions = form.actions.map((a) => {
      const out: Record<string, unknown> = { type: a.type };
      if (a.title && a.title.trim()) out.title = a.title.trim();
      if (a.body && a.body.trim()) out.body = a.body.trim();
      if (a.message && a.message.trim()) out.message = a.message.trim();
      if (a.sectionKey && a.sectionKey.trim()) out.sectionKey = a.sectionKey.trim();
      if (a.subtitle && a.subtitle.trim()) out.subtitle = a.subtitle.trim();
      if (typeof a.visible === 'boolean') out.visible = a.visible;
      if (a.dropId && a.dropId.trim()) out.dropId = a.dropId.trim();
      if (typeof a.threshold === 'number' && Number.isFinite(a.threshold)) out.threshold = a.threshold;
      if (a.notes && a.notes.trim()) out.notes = a.notes.trim();
      if (typeof a.dueInHours === 'number' && Number.isFinite(a.dueInHours)) out.dueInHours = a.dueInHours;
      return out;
    });
    return {
      ...(form.id ? { id: form.id } : {}),
      name: form.name.trim(),
      trigger: form.trigger,
      enabled: form.enabled,
      conditions: Object.keys(conditions).length ? conditions : null,
      actions,
    };
  }

  async function saveRule() {
    if (form.name.trim().length < 1) {
      toast('اسم الأتمتة مطلوب', true);
      return;
    }
    setBusy('rule');
    const res = await adminFetch<{ error?: string }>('/api/admin/automations', {
      method: form.id ? 'PATCH' : 'POST',
      json: buildPayload(),
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ الأتمتة', true);
      return;
    }
    setFormOpen(false);
    await load();
    toast('تم حفظ الأتمتة');
  }

  async function toggleRule(rule: Rule) {
    setBusy(`toggle-${rule.id}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/automations', {
      method: 'PATCH',
      json: { id: rule.id, enabled: !rule.enabled },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث الحالة', true);
      return;
    }
    await load();
  }

  async function deleteRule(rule: Rule) {
    if (!window.confirm(`حذف أتمتة «${rule.name}»؟`)) return;
    setBusy(`del-${rule.id}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/automations', {
      method: 'DELETE',
      json: { id: rule.id },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر الحذف', true);
      return;
    }
    await load();
    toast('تم حذف الأتمتة');
  }

  async function retryRun(id: string) {
    setBusy(`retry-${id}`);
    const res = await adminFetch<{ error?: string; status?: string }>(`/api/admin/automations/runs/${id}/retry`, { method: 'POST' });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّرت إعادة المحاولة', true);
      return;
    }
    await load();
    toast(`إعادة المحاولة: ${RUN_STATUS[res.data.status || '']?.label || res.data.status || 'تمت'}`);
  }

  function updateAction(index: number, patch: Partial<AutomationAction>) {
    setForm((f) => ({ ...f, actions: f.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)) }));
  }

  return (
    <div data-automations>
      <div className="ad-page-head">
        <div>
          <p className="ad-kicker">BUSINESS / 03 — AUTOMATIONS</p>
          <h1>الأتمتة</h1>
          <p>قواعد تعمل تلقائيًا على أحداث الطلبات والمخزون والدروب. كل تنفيذ يُسجَّل مرة واحدة ولا يتكرر.</p>
        </div>
        <div className="ad-actions">
          {canManage && <button type="button" className="ad-btn ad-btn--dark" data-action="new-rule" onClick={openNew}>+ أتمتة جديدة</button>}
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      <div className="ad-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'rules'} className={`ad-tab${tab === 'rules' ? ' is-active' : ''}`} onClick={() => setTab('rules')}>القواعد ({rules.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'runs'} className={`ad-tab${tab === 'runs' ? ' is-active' : ''}`} onClick={() => setTab('runs')}>سجل التنفيذ ({runs.length})</button>
      </div>

      {tab === 'rules' && (
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>قواعد الأتمتة</h2>
              <p>مثال: عند «إنشاء طلب جديد» بقيمة أكبر من 3000 → أرسل إشعارًا للمشرف وأنشئ مهمة متابعة.</p>
            </div>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {loading ? (
              <div className="ad-empty">جاري التحميل…</div>
            ) : rules.length === 0 ? (
              <div className="ad-empty"><b>لا توجد قواعد أتمتة</b>أضف أول قاعدة لربط أحداث المتجر بإجراءات تلقائية.</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead>
                    <tr><th>الاسم</th><th>المُشغِّل</th><th>الإجراءات</th><th>آخر تنفيذ</th><th>الحالة</th><th></th></tr>
                  </thead>
                  <tbody>
                    {rules.map((r) => (
                      <tr key={r.id}>
                        <td data-label="الاسم"><span className="ad-strong">{r.name}</span></td>
                        <td data-label="المشغل"><span className="ad-badge ad-badge--dark">{AUTOMATION_TRIGGER_LABELS[r.trigger] || r.trigger}</span></td>
                        <td data-label="الإجراءات" className="ad-small">
                          {(Array.isArray(r.actions) ? r.actions : []).map((a, i) => (
                            <div key={i}>{AUTOMATION_ACTION_LABELS[a.type] || a.type}</div>
                          ))}
                        </td>
                        <td data-label="آخر تنفيذ" className="ad-small ad-muted">
                          {r.lastRun ? (
                            <>{fmtDateTime(r.lastRun.createdAt)} · <span className={`ad-badge ${RUN_STATUS[r.lastRun.status]?.cls || 'ad-badge--muted'}`}>{RUN_STATUS[r.lastRun.status]?.label || r.lastRun.status}</span></>
                          ) : '—'}
                          <div>{r.runCount} تنفيذ</div>
                        </td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${r.enabled ? 'ad-badge--green' : 'ad-badge--muted'}`}>{r.enabled ? 'مفعلة' : 'معطلة'}</span>
                        </td>
                        <td data-label="إجراءات">
                          {canManage && (
                            <div className="ad-row">
                              <button type="button" className="ad-btn ad-btn--sm" onClick={() => openEdit(r)}>تعديل</button>
                              <button type="button" className="ad-btn ad-btn--sm" disabled={busy === `toggle-${r.id}`} onClick={() => void toggleRule(r)}>{r.enabled ? 'تعطيل' : 'تفعيل'}</button>
                              <button type="button" className="ad-btn ad-btn--sm ad-btn--red" disabled={busy === `del-${r.id}`} onClick={() => void deleteRule(r)}>حذف</button>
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

      {tab === 'runs' && (
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>سجل التنفيذ</h2>
              <p>كل إجراء يُنفَّذ مرة واحدة؛ الإجراءات الناجحة لا تُعاد عند إعادة المحاولة.</p>
            </div>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {loading ? (
              <div className="ad-empty">جاري التحميل…</div>
            ) : runs.length === 0 ? (
              <div className="ad-empty"><b>لا يوجد سجل تنفيذ بعد</b>سيظهر هنا كل تنفيذ لأي قاعدة أتمتة مع الأخطاء وإعادة المحاولة.</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead>
                    <tr><th>القاعدة</th><th>الحدث</th><th>الحالة</th><th>الإجراءات</th><th>الوقت</th><th></th></tr>
                  </thead>
                  <tbody>
                    {runs.map((run) => (
                      <tr key={run.id}>
                        <td data-label="القاعدة"><span className="ad-strong">{run.rule?.name || run.ruleId}</span></td>
                        <td data-label="الحدث" className="ad-small ad-code">{run.eventKey}</td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${RUN_STATUS[run.status]?.cls || 'ad-badge--muted'}`}>{RUN_STATUS[run.status]?.label || run.status}</span>
                          <div className="ad-small ad-muted">محاولة {run.attempts}/{run.maxAttempts}</div>
                          {run.error && <div className="ad-small" style={{ color: 'var(--ad-red)' }}>{run.error}</div>}
                        </td>
                        <td data-label="الإجراءات" className="ad-small">
                          {run.actions.map((a) => (
                            <div key={a.id}>
                              {AUTOMATION_ACTION_LABELS[a.actionType] || a.actionType}: <span className={`ad-badge ${RUN_STATUS[a.status]?.cls || 'ad-badge--muted'}`}>{RUN_STATUS[a.status]?.label || a.status}</span>
                              {a.error && <div style={{ color: 'var(--ad-red)' }}>{a.error}</div>}
                            </div>
                          ))}
                        </td>
                        <td data-label="الوقت" className="ad-small ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(run.createdAt)}</td>
                        <td data-label="إجراءات">
                          {canManage && ['RETRYING', 'FAILED'].includes(run.status) && (
                            <button type="button" className="ad-btn ad-btn--sm" disabled={busy === `retry-${run.id}`} onClick={() => void retryRun(run.id)}>
                              {busy === `retry-${run.id}` ? '…' : 'إعادة المحاولة'}
                            </button>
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
          title={form.id ? 'تعديل الأتمتة' : 'أتمتة جديدة'}
          size="ad-modal--lg"
          onClose={() => { if (busy !== 'rule') setFormOpen(false); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setFormOpen(false)} disabled={busy === 'rule'}>تراجع</button>
              <button type="button" className="ad-btn ad-btn--dark" data-action="save-rule" disabled={busy === 'rule'} onClick={() => void saveRule()}>
                {busy === 'rule' ? 'جاري الحفظ…' : 'حفظ الأتمتة'}
              </button>
            </>
          }
        >
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field">
                <span>اسم الأتمتة</span>
                <input className="ad-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="تنبيه الطلبات الكبيرة" />
              </label>
              <label className="ad-field">
                <span>المُشغِّل</span>
                <select className="ad-select" value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })}>
                  {AUTOMATION_TRIGGERS.map((t) => (
                    <option key={t} value={t}>{AUTOMATION_TRIGGER_LABELS[t] || t}</option>
                  ))}
                </select>
              </label>
            </div>

            <details>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ad-muted)' }}>شروط التنفيذ (اختيارية)</summary>
              <div className="ad-form-grid ad-form-grid--3" style={{ marginTop: 10 }}>
                <label className="ad-field"><span>أقل قيمة (EGP)</span><input className="ad-input ad-input-ltr" type="number" min={0} value={form.conditions.minTotal} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, minTotal: e.target.value } })} /></label>
                <label className="ad-field"><span>أقصى قيمة (EGP)</span><input className="ad-input ad-input-ltr" type="number" min={0} value={form.conditions.maxTotal} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, maxTotal: e.target.value } })} /></label>
                <label className="ad-field"><span>طريقة الدفع</span>
                  <select className="ad-select" value={form.conditions.paymentMethod} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, paymentMethod: e.target.value } })}>
                    <option value="">الكل</option>
                    <option value="INSTAPAY">InstaPay</option>
                    <option value="COD">COD</option>
                  </select>
                </label>
                <label className="ad-field"><span>حالة الطلب</span><input className="ad-input ad-input-ltr" value={form.conditions.orderStatus} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, orderStatus: e.target.value } })} placeholder="DELIVERED / CANCELLED" /></label>
                <label className="ad-field"><span>معرّف منتج</span><input className="ad-input ad-input-ltr" value={form.conditions.productId} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, productId: e.target.value } })} /></label>
                <label className="ad-field"><span>معرّف دروب</span><input className="ad-input ad-input-ltr" value={form.conditions.dropId} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, dropId: e.target.value } })} /></label>
                <label className="ad-field"><span>وسم العميل</span><input className="ad-input" value={form.conditions.customerTag} onChange={(e) => setForm({ ...form, conditions: { ...form.conditions, customerTag: e.target.value } })} placeholder="VIP" /></label>
              </div>
            </details>

            <div className="ad-stack">
              <div className="ad-row" style={{ justifyContent: 'space-between' }}>
                <b style={{ fontSize: 13 }}>الإجراءات ({form.actions.length}/10)</b>
                {form.actions.length < 10 && (
                  <button
                    type="button"
                    className="ad-btn ad-btn--sm"
                    onClick={() => setForm({ ...form, actions: [...form.actions, { type: 'SEND_ADMIN_NOTIFICATION' }] })}
                  >
                    + إضافة إجراء
                  </button>
                )}
              </div>
              {form.actions.map((action, index) => (
                <div key={index} className="ad-card" style={{ padding: 10 }}>
                  <div className="ad-row" style={{ marginBottom: 8 }}>
                    <span className="ad-badge ad-badge--dark">إجراء {index + 1}</span>
                    <select
                      className="ad-select"
                      value={action.type}
                      onChange={(e) => updateAction(index, { type: e.target.value as AutomationAction['type'] })}
                    >
                      {AUTOMATION_ACTIONS.map((a) => (
                        <option key={a} value={a}>{AUTOMATION_ACTION_LABELS[a] || a}</option>
                      ))}
                    </select>
                    {form.actions.length > 1 && (
                      <button type="button" className="ad-btn ad-btn--sm ad-btn--red" onClick={() => setForm({ ...form, actions: form.actions.filter((_, i) => i !== index) })}>حذف</button>
                    )}
                  </div>

                  {action.type === 'SEND_ADMIN_NOTIFICATION' && (
                    <div className="ad-form-grid">
                      <label className="ad-field"><span>العنوان (اختياري)</span><input className="ad-input" value={action.title || ''} onChange={(e) => updateAction(index, { title: e.target.value })} /></label>
                      <label className="ad-field"><span>النص (اختياري)</span><input className="ad-input" value={action.body || ''} onChange={(e) => updateAction(index, { body: e.target.value })} /></label>
                    </div>
                  )}
                  {action.type === 'SEND_CUSTOMER_NOTIFICATION' && (
                    <label className="ad-field"><span>رسالة العميل (تظهر في صفحة تتبع الطلب)</span><input className="ad-input" value={action.message || ''} onChange={(e) => updateAction(index, { message: e.target.value })} /></label>
                  )}
                  {action.type === 'UPDATE_STOREFRONT_CONTENT' && (
                    <div className="ad-form-grid">
                      <label className="ad-field"><span>مفتاح القسم (sectionKey)</span><input className="ad-input ad-input-ltr" value={action.sectionKey || ''} onChange={(e) => updateAction(index, { sectionKey: e.target.value })} placeholder="announcement / hero" /></label>
                      <label className="ad-field"><span>العنوان</span><input className="ad-input" value={action.title || ''} onChange={(e) => updateAction(index, { title: e.target.value })} /></label>
                      <label className="ad-field"><span>العنوان الفرعي</span><input className="ad-input" value={action.subtitle || ''} onChange={(e) => updateAction(index, { subtitle: e.target.value })} /></label>
                      <label className="ad-check"><input type="checkbox" checked={action.visible !== false} onChange={(e) => updateAction(index, { visible: e.target.checked })} /> إظهار القسم</label>
                    </div>
                  )}
                  {(action.type === 'ACTIVATE_DROP' || action.type === 'CLOSE_DROP') && (
                    <label className="ad-field"><span>معرّف الدروب (اختياري — وإلا يُستخدم دروب الحدث)</span><input className="ad-input ad-input-ltr" value={action.dropId || ''} onChange={(e) => updateAction(index, { dropId: e.target.value })} /></label>
                  )}
                  {action.type === 'SEND_LOW_STOCK_ALERT' && (
                    <label className="ad-field"><span>حد التنبيه (اختياري)</span><input className="ad-input ad-input-ltr" type="number" min={0} value={action.threshold ?? ''} onChange={(e) => updateAction(index, { threshold: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                  )}
                  {action.type === 'CREATE_INTERNAL_TASK' && (
                    <div className="ad-form-grid">
                      <label className="ad-field"><span>عنوان المهمة</span><input className="ad-input" value={action.title || ''} onChange={(e) => updateAction(index, { title: e.target.value })} /></label>
                      <label className="ad-field"><span>ملاحظات</span><input className="ad-input" value={action.notes || ''} onChange={(e) => updateAction(index, { notes: e.target.value })} /></label>
                      <label className="ad-field"><span>استحقاق بعد (ساعات)</span><input className="ad-input ad-input-ltr" type="number" min={0} value={action.dueInHours ?? ''} onChange={(e) => updateAction(index, { dueInHours: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <label className="ad-check"><input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> مفعلة</label>
          </div>
        </Modal>
      )}
    </div>
  );
}
