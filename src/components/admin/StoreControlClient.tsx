'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminFetch, Modal, useAdminToast } from '@/components/admin/AdminUI';
import AdminImageField from '@/components/admin/AdminImageField';

type StoreMode = 'ONLINE' | 'OFFLINE' | 'MAINTENANCE' | 'COMING_SOON' | 'PASSWORD_PROTECTED' | 'EMERGENCY';

const MODES: { value: StoreMode; label: string; desc: string }[] = [
  { value: 'ONLINE', label: 'مفتوح', desc: 'المتجر يعمل طبيعيًا. التصفح والطلبات متاحة حسب إعداد الطلبات.' },
  { value: 'OFFLINE', label: 'مغلق', desc: 'إغلاق كامل للمتجر للزوار. لوحة التحكم تبقى متاحة دائمًا.' },
  { value: 'MAINTENANCE', label: 'صيانة', desc: 'صفحة صيانة مخصصة للزوار، مع بقاء لوحة التحكم متاحة.' },
  { value: 'COMING_SOON', label: 'قريبًا', desc: 'صفحة "قريبًا" مع نص وصورة اختيارية تناسب الإطلاقات.' },
  { value: 'PASSWORD_PROTECTED', label: 'محمي بكلمة مرور', desc: 'لا يدخل الزوار إلا بكلمة مرور المتجر (صالح لمدة 24 ساعة).' },
  { value: 'EMERGENCY', label: 'طوارئ', desc: 'مفتاح إيقاف فوري: إغلاق كامل ورسالة طوارئ مخصصة.' },
];

type Control = {
  id: string;
  mode: string;
  checkoutEnabled: boolean;
  hasPassword: boolean;
  accessVersion: number;
  maintenanceTitle: string | null;
  maintenanceMessage: string | null;
  comingSoonTitle: string | null;
  comingSoonMessage: string | null;
  comingSoonMediaUrl: string | null;
  comingSoonDropAt: string | null;
  emergencyTitle: string | null;
  emergencyMessage: string | null;
  updatedAt: string;
};

type Task = {
  id: string;
  type: string;
  status: string;
  payload: unknown;
  runAt: string;
  createdAt: string;
};

type FormState = {
  mode: StoreMode;
  checkoutEnabled: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  comingSoonTitle: string;
  comingSoonMessage: string;
  comingSoonMediaUrl: string;
  comingSoonDropAt: string;
  emergencyTitle: string;
  emergencyMessage: string;
  password: string;
  clearPassword: boolean;
};

function formFromControl(c: Control): FormState {
  return {
    mode: (MODES.some((m) => m.value === c.mode) ? c.mode : 'ONLINE') as StoreMode,
    checkoutEnabled: c.checkoutEnabled,
    maintenanceTitle: c.maintenanceTitle || '',
    maintenanceMessage: c.maintenanceMessage || '',
    comingSoonTitle: c.comingSoonTitle || '',
    comingSoonMessage: c.comingSoonMessage || '',
    comingSoonMediaUrl: c.comingSoonMediaUrl || '',
    comingSoonDropAt: c.comingSoonDropAt || '',
    emergencyTitle: c.emergencyTitle || '',
    emergencyMessage: c.emergencyMessage || '',
    password: '',
    clearPassword: false,
  };
}

function payloadMode(payload: unknown): string {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const mode = (payload as Record<string, unknown>).mode;
    return typeof mode === 'string' ? mode : '—';
  }
  return '—';
}

export default function StoreControlClient() {
  const toast = useAdminToast();
  const [control, setControl] = useState<Control | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [tasksError, setTasksError] = useState('');
  const [scheduleMode, setScheduleMode] = useState<StoreMode>('MAINTENANCE');
  const [scheduleRunAt, setScheduleRunAt] = useState('');
  const [scheduleLabel, setScheduleLabel] = useState('');
  const [scheduleApplyCheckout, setScheduleApplyCheckout] = useState(false);
  const [scheduleCheckoutEnabled, setScheduleCheckoutEnabled] = useState(true);
  const [scheduling, setScheduling] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState('');

  const loadTasks = useCallback(async () => {
    const res = await adminFetch<{ tasks?: Task[] }>('/api/admin/scheduler?status=SCHEDULED', { cache: 'no-store' });
    if (res.ok) {
      setTasks((res.data.tasks || []).filter((t) => t.type === 'STORE_STATUS'));
      setTasksError('');
    } else {
      setTasksError(res.data.error || 'تعذّر تحميل المهام المجدولة (قد تحتاج صلاحية جدولة الإطلاق)');
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const res = await adminFetch<{ control?: Control }>('/api/admin/store-control', { cache: 'no-store' });
    if (res.ok && res.data.control) {
      setControl(res.data.control);
      setForm(formFromControl(res.data.control));
    } else {
      const message = res.data.error || 'تعذّر تحميل حالة المتجر';
      setLoadError(message);
      toast(message, true);
    }
    setLoading(false);
    void loadTasks();
  }, [loadTasks, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function needsConfirm(f: FormState): boolean {
    return (
      f.mode === 'OFFLINE' ||
      f.mode === 'EMERGENCY' ||
      f.clearPassword ||
      (!f.checkoutEnabled && control?.checkoutEnabled === true) ||
      (control ? f.mode !== control.mode && f.mode === 'PASSWORD_PROTECTED' : false)
    );
  }

  async function doSave() {
    if (!form) return;
    setConfirmSave(false);
    if (form.password && form.password.length < 6) {
      toast('كلمة مرور المتجر يجب أن تكون 6 أحرف على الأقل', true);
      return;
    }
    if (form.mode === 'PASSWORD_PROTECTED' && !form.password && !control?.hasPassword) {
      toast('عيّن كلمة مرور المتجر أولًا قبل تفعيل الوضع المحمي', true);
      return;
    }
    if (form.mode === 'PASSWORD_PROTECTED' && form.clearPassword) {
      toast('لا يمكن مسح كلمة المرور مع تفعيل الوضع المحمي', true);
      return;
    }
    setSaving(true);
    const res = await adminFetch('/api/admin/store-control', {
      method: 'PATCH',
      json: {
        action: 'update',
        patch: {
          mode: form.mode,
          checkoutEnabled: form.checkoutEnabled,
          maintenanceTitle: form.maintenanceTitle,
          maintenanceMessage: form.maintenanceMessage,
          comingSoonTitle: form.comingSoonTitle,
          comingSoonMessage: form.comingSoonMessage,
          comingSoonMediaUrl: form.comingSoonMediaUrl,
          comingSoonDropAt: form.comingSoonDropAt,
          emergencyTitle: form.emergencyTitle,
          emergencyMessage: form.emergencyMessage,
          ...(form.password ? { password: form.password } : {}),
          ...(form.clearPassword && !form.password ? { clearPassword: true } : {}),
        },
      },
    });
    setSaving(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ حالة المتجر', true);
      return;
    }
    toast('تم حفظ حالة المتجر');
    await load();
  }

  async function doSchedule() {
    if (!scheduleRunAt) return toast('اختر تاريخ ووقت التنفيذ', true);
    const runAt = new Date(scheduleRunAt);
    if (Number.isNaN(runAt.getTime())) return toast('تاريخ التنفيذ غير صالح', true);
    if (runAt.getTime() <= Date.now()) return toast('تاريخ التنفيذ يجب أن يكون في المستقبل', true);
    setScheduling(true);
    const res = await adminFetch('/api/admin/store-control', {
      method: 'PATCH',
      json: {
        action: 'schedule',
        mode: scheduleMode,
        ...(scheduleApplyCheckout ? { checkoutEnabled: scheduleCheckoutEnabled } : {}),
        runAt: runAt.toISOString(),
        label: scheduleLabel.trim() || undefined,
      },
    });
    setScheduling(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر جدولة تغيير الحالة', true);
      return;
    }
    toast('تمت جدولة تغيير حالة المتجر');
    setScheduleRunAt('');
    setScheduleLabel('');
    void loadTasks();
  }

  async function cancelScheduled(task: Task) {
    if (!window.confirm(`إلغاء تغيير الحالة المجدول إلى ${payloadMode(task.payload)}؟`)) return;
    setBusyTaskId(task.id);
    const res = await adminFetch('/api/admin/store-control', {
      method: 'PATCH',
      json: { action: 'clearSchedule', id: task.id },
    });
    setBusyTaskId('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إلغاء المهمة', true);
      return;
    }
    toast('تم إلغاء المهمة المجدولة');
    void loadTasks();
  }

  if (loading && !control) {
    return <div className="ad-card"><div className="ad-empty">جاري التحميل…</div></div>;
  }
  if (loadError || !control || !form) {
    return (
      <div className="ad-card">
        <div className="ad-alert ad-alert--err" style={{ margin: 16 }}>
          {loadError || 'تعذّر تحميل حالة المتجر'}
          <div style={{ marginTop: 10 }}>
            <button type="button" className="ad-btn ad-btn--sm" onClick={() => void load()}>إعادة المحاولة</button>
          </div>
        </div>
      </div>
    );
  }

  const danger = needsConfirm(form);

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>التحكم في المتجر</h1>
          <p>
            حالة المتجر الحالية: <b>{MODES.find((m) => m.value === control.mode)?.label || control.mode}</b> ({control.mode}) ·
            الطلبات {control.checkoutEnabled ? 'مفعّلة' : 'متوقفة'} · كلمة المرور {control.hasPassword ? 'مُعدّة' : 'غير مُعدّة'}.
            لوحة التحكم وAPI الإدارة لا يتأثران بأي حالة.
          </p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <Link href="/" target="_blank" className="ad-btn ad-btn--ghost">عرض المتجر ↗</Link>
        </div>
      </div>

      <div className="ad-card" style={{ marginBottom: 16 }}>
        <div className="ad-card-head">
          <div>
            <h2>حالة المتجر</h2>
            <p>اختر الحالة ثم احفظ. الحالات الخطرة (إغلاق/طوارئ/مسح كلمة المرور) تتطلب تأكيدًا.</p>
          </div>
        </div>
        <div className="ad-card-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 10,
              marginBottom: 16,
            }}
            role="radiogroup"
            aria-label="حالة المتجر"
          >
            {MODES.map((m) => {
              const selected = form.mode === m.value;
              const current = control.mode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => update('mode', m.value)}
                  style={{
                    textAlign: 'start',
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: `2px solid ${selected ? 'var(--ad-dark)' : 'var(--ad-line)'}`,
                    background: selected ? 'var(--ad-surface-2)' : 'var(--ad-surface)',
                    cursor: 'pointer',
                  }}
                >
                  <b style={{ display: 'block', fontSize: 14 }}>{m.label}</b>
                  <span className="ad-input-ltr" style={{ fontSize: 10, color: 'var(--ad-muted)' }}>{m.value}</span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--ad-muted)', marginTop: 4 }}>{m.desc}</span>
                  {current && <span className="ad-badge ad-badge--blue" style={{ marginTop: 8 }}>الحالية</span>}
                </button>
              );
            })}
          </div>

          <div className="ad-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <label className="ad-switch">
              <input
                type="checkbox"
                checked={form.checkoutEnabled}
                onChange={(e) => update('checkoutEnabled', e.target.checked)}
              />
              <span className="ad-switch-slider" aria-hidden="true" />
            </label>
            <span>
              <b>إتاحة الطلبات (Checkout)</b>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--ad-muted)' }}>
                عند الإيقاف يبقى التصفح والسلة متاحين، ويُمنع إتمام الطلبات من الخادم.
              </span>
            </span>
          </div>

          <h3 style={{ fontSize: 14, margin: '4px 0 10px' }}>نصوص الصفحات المخصصة</h3>
          <div className="ad-form-grid">
            <label className="ad-field">
              <span>عنوان الصيانة</span>
              <input className="ad-input" value={form.maintenanceTitle} onChange={(e) => update('maintenanceTitle', e.target.value)} placeholder="نعمل على صيانة المتجر" />
            </label>
            <label className="ad-field ad-span-2">
              <span>رسالة الصيانة</span>
              <textarea className="ad-textarea" rows={2} value={form.maintenanceMessage} onChange={(e) => update('maintenanceMessage', e.target.value)} placeholder="سنعود قريبًا…" />
            </label>
            <label className="ad-field">
              <span>عنوان "قريبًا"</span>
              <input className="ad-input" value={form.comingSoonTitle} onChange={(e) => update('comingSoonTitle', e.target.value)} placeholder="قريبًا في SNAKE" />
            </label>
            <label className="ad-field">
              <span>تاريخ الدروب (countdown)</span>
              <input className="ad-input ad-input-ltr" type="datetime-local" value={form.comingSoonDropAt} onChange={(e) => update('comingSoonDropAt', e.target.value)} />
              <small style={{ color: 'var(--ad-muted)' }}>إذا تركته فارغًا، countdown يُخفى.</small>
            </label>
            <AdminImageField
              label={'صورة صفحة "قريبًا"'}
              value={form.comingSoonMediaUrl}
              onChange={(v) => update('comingSoonMediaUrl', v)}
              folder="store-control"
              hint="ارفع صورة تظهر في صفحة «قريبًا». يُقبل أيضًا رابط https أو مسار /img/."
            />
            <label className="ad-field ad-span-2">
              <span>رسالة "قريبًا"</span>
              <textarea className="ad-textarea" rows={2} value={form.comingSoonMessage} onChange={(e) => update('comingSoonMessage', e.target.value)} placeholder="نجهّز شيئًا جديدًا…" />
            </label>
            <label className="ad-field">
              <span>عنوان الطوارئ</span>
              <input className="ad-input" value={form.emergencyTitle} onChange={(e) => update('emergencyTitle', e.target.value)} placeholder="المتجر متوقف مؤقتًا" />
            </label>
            <label className="ad-field ad-span-2">
              <span>رسالة الطوارئ</span>
              <textarea className="ad-textarea" rows={2} value={form.emergencyMessage} onChange={(e) => update('emergencyMessage', e.target.value)} placeholder="نواجه مشكلة تقنية…" />
            </label>
          </div>

          <h3 style={{ fontSize: 14, margin: '18px 0 10px' }}>كلمة مرور المتجر</h3>
          <div className="ad-form-grid">
            <label className="ad-field">
              <span>كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)</span>
              <input
                className="ad-input ad-input-ltr"
                type="password"
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => {
                  update('password', e.target.value);
                  if (e.target.value) update('clearPassword', false);
                }}
                placeholder={control.hasPassword ? '•••••••• (مُعدّة)' : 'عيّن كلمة المرور'}
              />
              <small style={{ color: 'var(--ad-muted)' }}>
                {control.hasPassword ? 'كلمة مرور مُعدّة حاليًا.' : 'لا توجد كلمة مرور بعد.'} لا تُعرض كلمة المرور أبدًا بعد الحفظ.
              </small>
            </label>
            <label className="ad-check" style={{ alignSelf: 'end' }}>
              <input
                type="checkbox"
                checked={form.clearPassword}
                disabled={Boolean(form.password)}
                onChange={(e) => update('clearPassword', e.target.checked)}
              />
              <span>مسح كلمة المرور الحالية</span>
            </label>
          </div>

          <div className="ad-row" style={{ marginTop: 18 }}>
            <button
              type="button"
              className={danger ? 'ad-btn ad-btn--red' : 'ad-btn ad-btn--dark'}
              disabled={saving}
              onClick={() => (danger ? setConfirmSave(true) : void doSave())}
            >
              {saving ? 'جاري الحفظ…' : 'حفظ حالة المتجر'}
            </button>
            <span style={{ fontSize: 12, color: 'var(--ad-muted)' }}>
              آخر تحديث: {new Date(control.updatedAt).toLocaleString('ar-EG')}
            </span>
          </div>
        </div>
      </div>

      <div className="ad-card" style={{ marginBottom: 16 }}>
        <div className="ad-card-head">
          <div>
            <h2>جدولة تغيير الحالة</h2>
            <p>يُطبق التغيير تلقائيًا في الموعد عبر المجدول، حتى بدون تسجيل دخول أي مسؤول.</p>
          </div>
        </div>
        <div className="ad-card-body">
          <div className="ad-form-grid">
            <label className="ad-field">
              <span>الحالة المجدولة</span>
              <select className="ad-select" value={scheduleMode} onChange={(e) => setScheduleMode(e.target.value as StoreMode)}>
                {MODES.map((m) => (
                  <option key={m.value} value={m.value}>{m.label} ({m.value})</option>
                ))}
              </select>
            </label>
            <label className="ad-field">
              <span>تاريخ ووقت التنفيذ</span>
              <input className="ad-input ad-input-ltr" type="datetime-local" value={scheduleRunAt} onChange={(e) => setScheduleRunAt(e.target.value)} />
            </label>
            <label className="ad-field">
              <span>ملاحظة (اختياري)</span>
              <input className="ad-input" value={scheduleLabel} onChange={(e) => setScheduleLabel(e.target.value)} placeholder="مثال: إغلاق بعد الإطلاق" />
            </label>
            <label className="ad-check">
              <input type="checkbox" checked={scheduleApplyCheckout} onChange={(e) => setScheduleApplyCheckout(e.target.checked)} />
              <span>تغيير إتاحة الطلبات أيضًا</span>
            </label>
            <label className="ad-check">
              <input
                type="checkbox"
                checked={scheduleCheckoutEnabled}
                disabled={!scheduleApplyCheckout}
                onChange={(e) => setScheduleCheckoutEnabled(e.target.checked)}
              />
              <span>الطلبات مفعّلة عند التنفيذ</span>
            </label>
          </div>
          <div className="ad-row" style={{ marginTop: 12 }}>
            <button type="button" className="ad-btn ad-btn--dark" onClick={() => void doSchedule()} disabled={scheduling}>
              {scheduling ? 'جاري الجدولة…' : 'جدولة التغيير'}
            </button>
          </div>

          <h3 style={{ fontSize: 14, margin: '20px 0 10px' }}>تغييرات مجدولة قادمة</h3>
          {tasksError ? (
            <div className="ad-alert ad-alert--err" style={{ margin: 0 }}>{tasksError}</div>
          ) : tasks.length === 0 ? (
            <div className="ad-empty">لا توجد تغييرات حالة مجدولة حاليًا.</div>
          ) : (
            <div className="ad-stack">
              {tasks.map((t) => (
                <div key={t.id} className="ad-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    <b>{MODES.find((m) => m.value === payloadMode(t.payload))?.label || payloadMode(t.payload)}</b>{' '}
                    <span className="ad-badge ad-badge--muted">STORE_STATUS</span>{' '}
                    <span style={{ color: 'var(--ad-muted)', fontSize: 12 }}>
                      {new Date(t.runAt).toLocaleString('ar-EG')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="ad-btn ad-btn--red ad-btn--sm"
                    disabled={busyTaskId === t.id}
                    onClick={() => void cancelScheduled(t)}
                  >
                    {busyTaskId === t.id ? 'جاري الإلغاء…' : 'إلغاء الجدولة'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {confirmSave && (
        <Modal title="تأكيد تغيير حالة المتجر" onClose={() => setConfirmSave(false)}>
          <p style={{ marginTop: 0 }}>
            سيتم تطبيق الحالة <b>{MODES.find((m) => m.value === form.mode)?.label} ({form.mode})</b> فورًا على متجر الزوار.
            {form.mode === 'OFFLINE' || form.mode === 'EMERGENCY' ? ' لن يتمكن الزوار من تصفح المتجر حتى تعيده إلى "مفتوح".' : ''}
            {!form.checkoutEnabled ? ' وستتوقف الطلبات الجديدة (يبقى التصفح والسلة متاحين).' : ''}
            {form.clearPassword ? ' وسيتم مسح كلمة مرور المتجر — ستحتاج لتعيين واحدة جديدة قبل إعادة الحماية.' : ''}
          </p>
          <p style={{ color: 'var(--ad-muted)', fontSize: 12, marginBottom: 0 }}>
            لوحة التحكم وAPI الإدارة يبقيان متاحين في كل الأحوال.
          </p>
          <div className="ad-row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="ad-btn ad-btn--ghost" onClick={() => setConfirmSave(false)}>إلغاء</button>
            <button type="button" className="ad-btn ad-btn--red" onClick={() => void doSave()} disabled={saving}>
              {saving ? 'جاري الحفظ…' : 'تأكيد التطبيق'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
