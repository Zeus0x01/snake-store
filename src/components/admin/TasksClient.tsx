'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, fmtDateTime } from '@/components/admin/AdminUI';

type Task = {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  priority: string;
  dueAt: string | null;
  completedAt: string | null;
  orderId: string | null;
  createdAt: string;
  automationRun: { id: string; rule: { name: string } | null } | null;
};

const PRIORITY: Record<string, { label: string; cls: string }> = {
  LOW: { label: 'منخفضة', cls: 'ad-badge--muted' },
  NORMAL: { label: 'عادية', cls: 'ad-badge--blue' },
  HIGH: { label: 'عالية', cls: 'ad-badge--red' },
};

export default function TasksClient({ canManage }: { canManage: boolean }) {
  const toast = useAdminToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState<'OPEN' | 'DONE' | 'ALL'>('OPEN');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [dueAt, setDueAt] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ tasks?: Task[] }>(`/api/admin/tasks?status=${filter}`, { cache: 'no-store' });
    if (res.ok) setTasks(res.data.tasks || []);
    else toast(res.data.error || 'تعذّر تحميل المهام', true);
    setLoading(false);
  }, [filter, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createTask() {
    if (title.trim().length < 2) {
      toast('عنوان المهمة مطلوب', true);
      return;
    }
    setBusy('create');
    const res = await adminFetch<{ error?: string }>('/api/admin/tasks', {
      method: 'POST',
      json: { title: title.trim(), notes: notes.trim() || null, priority, dueAt: dueAt || null },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إنشاء المهمة', true);
      return;
    }
    setTitle('');
    setNotes('');
    setDueAt('');
    setPriority('NORMAL');
    await load();
    toast('تم إنشاء المهمة');
  }

  async function deleteTask(task: Task) {
    if (!window.confirm(`حذف المهمة «${task.title}» نهائيًا؟`)) return;
    setBusy(task.id);
    const res = await adminFetch<{ error?: string }>('/api/admin/tasks', {
      method: 'DELETE',
      json: { id: task.id },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف المهمة', true);
      return;
    }
    toast('تم حذف المهمة');
    await load();
  }

  async function toggleTask(task: Task) {
    setBusy(task.id);
    const res = await adminFetch<{ error?: string }>('/api/admin/tasks', {
      method: 'PATCH',
      json: { id: task.id, status: task.status === 'DONE' ? 'OPEN' : 'DONE' },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث المهمة', true);
      return;
    }
    await load();
  }

  return (
    <div data-tasks>
      <div className="ad-page-head">
        <div>
          <p className="ad-kicker">CONTROL / 06 — TASKS</p>
          <h1>المهام الداخلية</h1>
          <p>مهام يدوية أو مُنشأة تلقائيًا من الأتمتة لمتابعة الطلبات والمخزون.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      {canManage && (
        <div className="ad-card" style={{ marginBottom: 14 }}>
          <div className="ad-card-head"><div><h2>مهمة جديدة</h2></div></div>
          <div className="ad-card-body">
            <div className="ad-form-grid ad-form-grid--3">
              <label className="ad-field ad-span-2"><span>العنوان</span><input className="ad-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثال: متابعة شحنة طلب SNK-…" /></label>
              <label className="ad-field"><span>الأولوية</span>
                <select className="ad-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="LOW">منخفضة</option>
                  <option value="NORMAL">عادية</option>
                  <option value="HIGH">عالية</option>
                </select>
              </label>
              <label className="ad-field ad-span-2"><span>ملاحظات</span><input className="ad-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
              <label className="ad-field"><span>تاريخ الاستحقاق</span><input className="ad-input ad-input-ltr" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} /></label>
            </div>
            <div className="ad-row" style={{ marginTop: 10 }}>
              <button type="button" className="ad-btn ad-btn--dark" disabled={busy === 'create'} onClick={() => void createTask()}>
                {busy === 'create' ? 'جاري الإنشاء…' : 'إضافة المهمة'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="ad-tabs" role="tablist">
        {(['OPEN', 'DONE', 'ALL'] as const).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} className={`ad-tab${filter === f ? ' is-active' : ''}`} onClick={() => setFilter(f)}>
            {f === 'OPEN' ? 'مفتوحة' : f === 'DONE' ? 'مكتملة' : 'الكل'}
          </button>
        ))}
      </div>

      <div className="ad-card">
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري التحميل…</div>
          ) : tasks.length === 0 ? (
            <div className="ad-empty"><b>لا توجد مهام</b>أضف مهمة أو أنشئ قاعدة أتمتة من نوع «إنشاء مهمة داخلية».</div>
          ) : (
            <div className="ad-table-wrap ad-table-wrap--cards">
              <table className="ad-table ad-table--cards">
                <thead><tr><th>المهمة</th><th>الأولوية</th><th>الاستحقاق</th><th>المصدر</th><th>الحالة</th><th></th></tr></thead>
                <tbody>
                  {tasks.map((t) => (
                    <tr key={t.id}>
                      <td data-label="المهمة">
                        <span className="ad-strong">{t.title}</span>
                        {t.notes && <div className="ad-small ad-muted">{t.notes}</div>}
                        {t.orderId && <a className="ad-small" href={`/admin/orders/${t.orderId}`} style={{ textDecoration: 'underline' }}>عرض الطلب ↗</a>}
                      </td>
                      <td data-label="الأولوية"><span className={`ad-badge ${PRIORITY[t.priority]?.cls || 'ad-badge--muted'}`}>{PRIORITY[t.priority]?.label || t.priority}</span></td>
                      <td data-label="الاستحقاق" className="ad-small ad-muted" style={{ whiteSpace: 'nowrap' }}>{t.dueAt ? fmtDateTime(t.dueAt) : '—'}</td>
                      <td data-label="المصدر" className="ad-small ad-muted">{t.automationRun?.rule?.name ? `أتمتة: ${t.automationRun.rule.name}` : 'يدوي'}</td>
                      <td data-label="الحالة">
                        <span className={`ad-badge ${t.status === 'DONE' ? 'ad-badge--green' : 'ad-badge--amber'}`}>{t.status === 'DONE' ? 'مكتملة' : 'مفتوحة'}</span>
                      </td>
                      <td data-label="إجراءات">
                        {canManage && (
                          <div className="ad-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                            <button type="button" className="ad-btn ad-btn--sm" disabled={busy === t.id} onClick={() => void toggleTask(t)}>
                              {t.status === 'DONE' ? 'إعادة فتح' : 'تم الإنجاز'}
                            </button>
                            <button type="button" className="ad-btn ad-btn--red ad-btn--sm" disabled={busy === t.id} onClick={() => void deleteTask(t)}>
                              حذف
                            </button>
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
    </div>
  );
}
