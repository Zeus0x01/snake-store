'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast } from '@/components/admin/AdminUI';

type Task = {
  id: string;
  type: string;
  status: string;
  targetType: string;
  targetId: string | null;
  payload: unknown;
  runAt: string;
  dedupeKey: string | null;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdById: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const TYPE_LABELS: Record<string, string> = {
  PRODUCT_PUBLISH: 'نشر منتج',
  DROP_LAUNCH: 'إطلاق دروب',
  DROP_CLOSE: 'إغلاق دروب',
  DROP_ARCHIVE: 'أرشفة دروب',
  SECTION_PUBLISH: 'نشر قسم رئيسية',
  PAGE_PUBLISH: 'نشر صفحة',
  ANNOUNCEMENT_PUBLISH: 'نشر إعلان',
  DISCOUNT_START: 'بدء خصم',
  DISCOUNT_END: 'إنهاء خصم',
  STORE_STATUS: 'تغيير حالة المتجر',
};

const TARGET_DEFAULTS: Record<string, string> = {
  PRODUCT_PUBLISH: 'Product',
  DROP_LAUNCH: 'Drop',
  DROP_CLOSE: 'Drop',
  DROP_ARCHIVE: 'Drop',
  SECTION_PUBLISH: 'HomepageSection',
  PAGE_PUBLISH: 'ContentPage',
  ANNOUNCEMENT_PUBLISH: 'StoreSetting',
  DISCOUNT_START: 'Discount',
  DISCOUNT_END: 'Discount',
  STORE_STATUS: 'StoreControl',
};

const STATUS_META: Record<string, { label: string; className: string }> = {
  SCHEDULED: { label: 'مجدولة', className: 'ad-badge--blue' },
  RUNNING: { label: 'جاري التنفيذ', className: 'ad-badge--amber' },
  PUBLISHED: { label: 'تم النشر', className: 'ad-badge--green' },
  FAILED: { label: 'فشلت', className: 'ad-badge--red' },
  CANCELLED: { label: 'ملغاة', className: 'ad-badge--muted' },
};

const STATUS_OPTIONS = ['', 'SCHEDULED', 'RUNNING', 'PUBLISHED', 'FAILED', 'CANCELLED'];

type CreateForm = {
  type: string;
  targetType: string;
  targetId: string;
  runAt: string;
  payloadText: string;
};

function defaultForm(): CreateForm {
  return { type: 'DROP_LAUNCH', targetType: 'Drop', targetId: '', runAt: '', payloadText: '' };
}

const STORE_STATUS_MODES = ['ONLINE', 'OFFLINE', 'MAINTENANCE', 'COMING_SOON', 'PASSWORD_PROTECTED', 'EMERGENCY'];

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function timeLabel(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function dateLabel(date: Date): string {
  return date.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export default function SchedulerClient() {
  const toast = useAdminToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [form, setForm] = useState<CreateForm>(defaultForm);
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const query = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const res = await adminFetch<{ tasks?: Task[] }>(`/api/admin/scheduler${query}`, { cache: 'no-store' });
    if (res.ok) {
      setTasks(res.data.tasks || []);
    } else {
      const message = res.data.error || 'تعذّر تحميل المهام المجدولة';
      setLoadError(message);
      toast(message, true);
    }
    setLoading(false);
  }, [statusFilter, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createTask() {
    setFormError('');
    if (!form.type) return setFormError('اختر نوع المهمة');
    if (!form.targetType.trim()) return setFormError('نوع الهدف مطلوب');
    if (!form.runAt) return setFormError('تاريخ ووقت التنفيذ مطلوب');
    const runAt = new Date(form.runAt);
    if (Number.isNaN(runAt.getTime())) return setFormError('تاريخ التنفيذ غير صالح');
    if (runAt.getTime() <= Date.now()) return setFormError('تاريخ التنفيذ يجب أن يكون في المستقبل');

    let payload: Record<string, unknown> | undefined;
    if (form.payloadText.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(form.payloadText);
      } catch {
        return setFormError('بيانات المهمة (JSON) غير صالحة — تحقق من الصياغة');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return setFormError('بيانات المهمة يجب أن تكون كائن JSON');
      }
      payload = parsed as Record<string, unknown>;
    }
    if (form.type === 'STORE_STATUS') {
      if (!payload) return setFormError('تغيير حالة المتجر يتطلب بيانات JSON تحتوي على mode صالح');
      if (payload.mode !== undefined) {
        const mode = typeof payload.mode === 'string' ? payload.mode.trim().toUpperCase() : '';
        if (!STORE_STATUS_MODES.includes(mode)) {
          return setFormError(`mode غير صالح — القيم المسموحة: ${STORE_STATUS_MODES.join('، ')}`);
        }
      }
    }

    setCreating(true);
    const res = await adminFetch('/api/admin/scheduler', {
      method: 'POST',
      json: {
        action: 'create',
        type: form.type,
        targetType: form.targetType.trim(),
        targetId: form.targetId.trim() || null,
        ...(payload ? { payload } : {}),
        runAt: runAt.toISOString(),
      },
    });
    setCreating(false);
    if (!res.ok) {
      setFormError(res.data.error || 'تعذّر إنشاء المهمة');
      return;
    }
    toast('تمت جدولة المهمة');
    setForm(defaultForm());
    void load();
  }

  async function cancelTask(task: Task) {
    if (!window.confirm(`إلغاء المهمة «${TYPE_LABELS[task.type] || task.type}»؟`)) return;
    setBusyId(task.id);
    const res = await adminFetch('/api/admin/scheduler', { method: 'POST', json: { action: 'cancel', id: task.id } });
    setBusyId('');
    if (!res.ok) return toast(res.data.error || 'تعذّر إلغاء المهمة', true);
    toast('تم إلغاء المهمة');
    void load();
  }

  async function deleteTask(task: Task) {
    if (!window.confirm(`حذف المهمة «${TYPE_LABELS[task.type] || task.type}» نهائيًا؟`)) return;
    setBusyId(task.id);
    const res = await adminFetch('/api/admin/scheduler', { method: 'POST', json: { action: 'delete', id: task.id } });
    setBusyId('');
    if (!res.ok) return toast(res.data.error || 'تعذّر حذف المهمة', true);
    toast('تم حذف المهمة');
    void load();
  }

  async function retryTask(task: Task) {
    setBusyId(task.id);
    const res = await adminFetch('/api/admin/scheduler', { method: 'POST', json: { action: 'retry', id: task.id } });
    setBusyId('');
    if (!res.ok) return toast(res.data.error || 'تعذّر إعادة المحاولة', true);
    toast('تمت إعادة جدولة المهمة');
    void load();
  }

  const groups: { key: string; label: string; tasks: Task[] }[] = [];
  for (const task of tasks) {
    const d = new Date(task.runAt);
    const valid = !Number.isNaN(d.getTime());
    const key = valid ? dayKey(d) : 'unknown';
    const label = valid ? dateLabel(d) : 'تاريخ غير محدد';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.tasks.push(task);
    else groups.push({ key, label, tasks: [task] });
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>جدولة الإطلاق</h1>
          <p>خط زمني موحّد لنشر المنتجات والمحتوى وإطلاق الدروب والكوبونات وتغييرات حالة المتجر، مع إعادة محاولة آمنة للمهام الفاشلة.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      <div className="ad-card" style={{ marginBottom: 16 }}>
        <div className="ad-card-head">
          <div>
            <h2>مهمة جديدة</h2>
            <p>اختر النوع والهدف وموعد التنفيذ. تُنفّذ المهام المستحقة تلقائيًا عبر cron أو عند زيارة المتجر.</p>
          </div>
        </div>
        <div className="ad-card-body">
          {formError && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{formError}</div>}
          <div className="ad-form-grid">
            <label className="ad-field">
              <span>نوع المهمة</span>
              <select
                className="ad-select"
                value={form.type}
                onChange={(e) => {
                  const type = e.target.value;
                  setForm((prev) => ({ ...prev, type, targetType: TARGET_DEFAULTS[type] || prev.targetType }));
                }}
              >
                {Object.entries(TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="ad-field">
              <span>نوع الهدف</span>
              <input
                className="ad-input ad-input-ltr"
                value={form.targetType}
                onChange={(e) => setForm((prev) => ({ ...prev, targetType: e.target.value }))}
                placeholder="Product / Drop / ContentPage"
              />
            </label>
            <label className="ad-field">
              <span>معرّف الهدف</span>
              <input
                className="ad-input ad-input-ltr"
                value={form.targetId}
                onChange={(e) => setForm((prev) => ({ ...prev, targetId: e.target.value }))}
                placeholder="ID أو slug (حسب النوع)"
              />
            </label>
            <label className="ad-field">
              <span>تاريخ ووقت التنفيذ</span>
              <input
                className="ad-input ad-input-ltr"
                type="datetime-local"
                value={form.runAt}
                onChange={(e) => setForm((prev) => ({ ...prev, runAt: e.target.value }))}
              />
            </label>
            <label className="ad-field ad-span-2">
              <span>بيانات المهمة (JSON — اختياري غالبًا، إلزامي لتغيير حالة المتجر)</span>
              <textarea
                className="ad-textarea ad-input-ltr"
                value={form.payloadText}
                onChange={(e) => setForm((prev) => ({ ...prev, payloadText: e.target.value }))}
                placeholder='{"mode":"MAINTENANCE","maintenanceMessage":"سنعود قريبًا"}'
                rows={3}
              />
              <small style={{ color: 'var(--ad-muted)' }}>
                لتغيير حالة المتجر: أدخل JSON مثل <span className="ad-input-ltr">{`{"mode":"MAINTENANCE"}`}</span> —
                القيم المسموحة لـ mode: ONLINE، OFFLINE، MAINTENANCE، COMING_SOON، PASSWORD_PROTECTED، EMERGENCY.
                يمكن إضافة checkoutEnabled ونصوص الصيانة/القدوم/الطوارئ. بدون بيانات لن يكون لتغيير حالة المتجر أي أثر.
              </small>
            </label>
          </div>
          <div className="ad-row" style={{ marginTop: 12 }}>
            <button type="button" className="ad-btn ad-btn--dark" onClick={() => void createTask()} disabled={creating}>
              {creating ? 'جاري الجدولة…' : '+ جدولة المهمة'}
            </button>
          </div>
        </div>
      </div>

      <div className="ad-card" style={{ marginBottom: 16 }}>
        <div className="ad-card-body">
          <div className="ad-row">
            <label className="ad-field" style={{ minWidth: 220 }}>
              <span>تصفية الحالة</span>
              <select className="ad-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">كل الحالات</option>
                {STATUS_OPTIONS.filter(Boolean).map((value) => (
                  <option key={value} value={value}>{STATUS_META[value]?.label || value}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>

      {loading && tasks.length === 0 ? (
        <div className="ad-card"><div className="ad-empty">جاري التحميل…</div></div>
      ) : loadError ? (
        <div className="ad-card">
          <div className="ad-alert ad-alert--err" style={{ margin: 16 }}>
            {loadError}
            <div style={{ marginTop: 10 }}>
              <button type="button" className="ad-btn ad-btn--sm" onClick={() => void load()}>إعادة المحاولة</button>
            </div>
          </div>
        </div>
      ) : groups.length === 0 ? (
        <div className="ad-card">
          <div className="ad-empty">
            <b>لا توجد مهام مجدولة</b>
            {statusFilter ? 'لا توجد مهام بهذه الحالة. جرّب تغيير التصفية.' : 'أنشئ أول مهمة من النموذج أعلاه لتظهر على الخط الزمني.'}
          </div>
        </div>
      ) : (
        <div className="ad-stack">
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <div className="ad-row" style={{ marginBottom: 8, justifyContent: 'space-between' }}>
                <h2 style={{ margin: 0, fontSize: 15 }}>{group.label}</h2>
                <span className="ad-badge ad-badge--muted">{group.tasks.length} مهمة</span>
              </div>
              <div className="ad-stack">
                {group.tasks.map((task) => {
                  const meta = STATUS_META[task.status] || { label: task.status, className: 'ad-badge--muted' };
                  const typeLabel = TYPE_LABELS[task.type] || task.type;
                  const canCancel = task.status === 'SCHEDULED';
                  const canRetry = task.status === 'FAILED';
                  const payloadText =
                    task.payload && typeof task.payload === 'object' && Object.keys(task.payload as Record<string, unknown>).length
                      ? JSON.stringify(task.payload)
                      : '';
                  return (
                    <div className="ad-card" key={task.id}>
                      <div className="ad-card-head">
                        <div>
                          <h2>
                            {timeLabel(task.runAt)} · {typeLabel}{' '}
                            <span className="ad-badge ad-badge--muted">{task.type}</span>
                          </h2>
                          <p>
                            الهدف: {task.targetType}
                            {task.targetId ? ` · ${task.targetId}` : ' · بدون معرّف'}
                            {task.dedupeKey ? ` · مفتاح التكرار: ${task.dedupeKey}` : ''}
                          </p>
                        </div>
                        <span className={`ad-badge ${meta.className}`}>{meta.label}</span>
                      </div>
                      <div className="ad-card-body ad-stack">
                        <div className="ad-chips">
                          <span className="ad-badge">المحاولات {task.attempts}/{task.maxAttempts}</span>
                          {task.completedAt && <span className="ad-badge ad-badge--green">اكتملت {timeLabel(task.completedAt)}</span>}
                          {task.startedAt && !task.completedAt && <span className="ad-badge ad-badge--amber">بدأت {timeLabel(task.startedAt)}</span>}
                          {task.cancelledAt && <span className="ad-badge ad-badge--muted">أُلغيت {timeLabel(task.cancelledAt)}</span>}
                        </div>
                        {payloadText && (
                          <p style={{ margin: 0, fontSize: 12, color: 'var(--ad-muted)', wordBreak: 'break-word' }}>
                            البيانات: <span className="ad-input-ltr">{payloadText}</span>
                          </p>
                        )}
                        {task.lastError && (
                          <div className="ad-alert ad-alert--err" style={{ margin: 0, wordBreak: 'break-word' }}>
                            آخر خطأ: {task.lastError}
                          </div>
                        )}
                        {(canCancel || canRetry || task.status !== 'RUNNING') && (
                          <div className="ad-row">
                            {canCancel && (
                              <button
                                type="button"
                                className="ad-btn ad-btn--sm"
                                onClick={() => void cancelTask(task)}
                                disabled={busyId === task.id}
                              >
                                {busyId === task.id ? 'جاري الإلغاء…' : 'إلغاء'}
                              </button>
                            )}
                            {canRetry && (
                              <button
                                type="button"
                                className="ad-btn ad-btn--dark ad-btn--sm"
                                onClick={() => void retryTask(task)}
                                disabled={busyId === task.id}
                              >
                                {busyId === task.id ? 'جاري الإعادة…' : 'إعادة المحاولة'}
                              </button>
                            )}
                            {task.status !== 'RUNNING' && (
                              <button
                                type="button"
                                className="ad-btn ad-btn--red ad-btn--sm"
                                onClick={() => void deleteTask(task)}
                                disabled={busyId === task.id}
                              >
                                {busyId === task.id ? '…' : 'حذف نهائي'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
