'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, fmtDateTime, useDebounced } from '@/components/admin/AdminUI';

type LogRow = {
  id: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  summary: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  admin: { name: string; email: string; role: string } | null;
};

const RESOURCE_LABELS: Record<string, string> = {
  '': 'كل الموارد',
  Order: 'الطلبات',
  Product: 'المنتجات',
  InventoryMovement: 'المخزون',
  Customer: 'العملاء',
  Discount: 'الكوبونات',
  Collection: 'المجموعات',
  Drop: 'الدروب',
  Lookbook: 'اللوك بوك',
  HomepageSection: 'أقسام الرئيسية',
  ContentPage: 'الصفحات',
  NavItem: 'القوائم',
  MessageTemplate: 'قوالب الرسائل',
  MediaAsset: 'الصور',
  StoreSetting: 'الإعدادات',
  AdminUser: 'المستخدمون',
  Newsletter: 'النشرة البريدية',
  PaymentSubmission: 'إثباتات الدفع',
  PushSubscription: 'إشعارات المتصفح',
  StoreControl: 'التحكم في المتجر',
  ScheduledTask: 'الجدولة',
  AutomationRule: 'الأتمتة',
  InternalTask: 'المهام الداخلية',
  ShippingProvider: 'مزودو الشحن',
  OrderReturn: 'المرتجعات',
  OrderExchange: 'الاستبدالات',
  Integration: 'التكاملات',
  MetaConnection: 'Meta',
};

const ACTION_HINTS: [string, string][] = [
  ['ORDER', 'طلب'],
  ['PAYMENT', 'دفع'],
  ['PRODUCT', 'منتج'],
  ['INVENTORY', 'مخزون'],
  ['DISCOUNT', 'كوبون'],
  ['CONTENT', 'محتوى'],
  ['SETTINGS', 'إعدادات'],
  ['ADMIN_USER', 'مستخدم'],
  ['LOGIN', 'دخول'],
  ['MEDIA', 'صور'],
  ['STORE_CONTROL', 'تحكم المتجر'],
  ['STORE_STATUS', 'حالة المتجر'],
  ['SCHEDULER', 'جدولة'],
  ['DROP', 'دروب'],
  ['AUTOMATION', 'أتمتة'],
  ['INTERNAL_TASK', 'مهمة'],
  ['SHIPPING_PROVIDER', 'مزود شحن'],
  ['INTEGRATION', 'تكامل'],
  ['META', 'Meta'],
];

export default function ActivityClient({ canClear = false }: { canClear?: boolean }) {
  const toast = useAdminToast();
  const [deletingId, setDeletingId] = useState('');
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [resourceType, setResourceType] = useState('');
  const [action, setAction] = useState('');
  const dq = useDebounced(action, 350);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (resourceType) p.set('resourceType', resourceType);
    if (dq.trim()) p.set('action', dq.trim());
    p.set('page', String(page));
    p.set('pageSize', '50');
    return p.toString();
  }, [resourceType, dq, page]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ logs?: LogRow[]; total?: number; totalPages?: number }>(`/api/admin/activity?${query}`);
    if (res.ok) {
      setLogs(res.data.logs || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } else toast(res.data.error || 'تعذّر تحميل السجل', true);
    setLoading(false);
  }, [query, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [resourceType, dq]);

  async function deleteLog(id: string) {
    if (!window.confirm('حذف هذا السجل نهائيًا؟')) return;
    setDeletingId(id);
    const res = await adminFetch<{ error?: string }>('/api/admin/activity', { method: 'DELETE', json: { ids: [id] } });
    setDeletingId('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف السجل', true);
      return;
    }
    toast('تم حذف السجل');
    void load();
  }

  async function clearLogs() {
    if (!window.confirm('حذف جميع سجلات النشاط نهائيًا؟ لا يمكن التراجع.')) return;
    setDeletingId('all');
    const res = await adminFetch<{ error?: string; deleted?: number }>('/api/admin/activity', { method: 'DELETE', json: { all: true } });
    setDeletingId('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف السجل', true);
      return;
    }
    toast(`تم حذف ${res.data.deleted || 0} سجل`);
    void load();
  }

  function actionKind(a: string) {
    const found = ACTION_HINTS.find(([prefix]) => a.startsWith(prefix));
    return found ? found[1] : 'نشاط';
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>سجل النشاط</h1>
          <p>سجل تدقيق غير قابل للتعديل لكل الإجراءات الحساسة: الطلبات، الدفع، المنتجات، المخزون، المحتوى، الإعدادات والمستخدمين.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          {canClear && (
            <button type="button" className="ad-btn ad-btn--red" disabled={deletingId === 'all'} onClick={() => void clearLogs()}>
              {deletingId === 'all' ? 'جاري الحذف…' : 'حذف كل السجل'}
            </button>
          )}
        </div>
      </div>

      <div className="ad-filters">
        <select className="ad-select" value={resourceType} onChange={(e) => setResourceType(e.target.value)}>
          {Object.entries(RESOURCE_LABELS).map(([k, v]) => (<option key={k} value={k}>{v}</option>))}
        </select>
        <input className="ad-input ad-search" placeholder="بحث في نوع الإجراء… مثال: ORDER أو PAYMENT" value={action} onChange={(e) => setAction(e.target.value)} />
        <span className="ad-muted">{total} سجل</span>
      </div>

      <div className="ad-card">
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل السجل…</div>
          ) : logs.length === 0 ? (
            <div className="ad-empty"><b>لا توجد سجلات مطابقة</b>ستظهر كل الإجراءات هنا تلقائيًا.</div>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table ad-table--cards">
                <thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>النوع</th><th>التفاصيل</th><th>المورد</th>{canClear && <th></th>}</tr></thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="ad-muted" style={{ whiteSpace: 'nowrap' }} data-label="الوقت">{fmtDateTime(l.createdAt)}</td>
                      <td data-label="المستخدم">
                        <span className="ad-strong">{l.admin?.name || 'النظام'}</span>
                        {l.admin && <div className="ad-small ad-muted">{l.admin.email}</div>}
                      </td>
                      <td data-label="الإجراء"><span className="ad-badge ad-badge--dark">{actionKind(l.action)}</span><div className="ad-small ad-code" style={{ marginTop: 3 }}>{l.action}</div></td>
                      <td data-label="النوع">{l.resourceType ? RESOURCE_LABELS[l.resourceType] || l.resourceType : '—'}</td>
                      <td data-label="التفاصيل">
                        {l.summary || '—'}
                        {l.metadata && Object.keys(l.metadata).length > 0 && (
                          <>
                            {' '}
                            <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => setExpanded(expanded === l.id ? null : l.id)}>
                              {expanded === l.id ? 'إخفاء' : 'بيانات إضافية'}
                            </button>
                            {expanded === l.id && <pre className="ad-json" style={{ marginTop: 6 }}>{JSON.stringify(l.metadata, null, 2)}</pre>}
                          </>
                        )}
                      </td>
                      <td className="ad-small ad-muted" style={{ direction: 'ltr', textAlign: 'right' }} data-label="المورد">{l.resourceId || '—'}</td>
                      {canClear && (
                        <td data-label="">
                          <button type="button" className="ad-btn ad-btn--red ad-btn--sm" disabled={deletingId === l.id} onClick={() => void deleteLog(l.id)}>
                            {deletingId === l.id ? '…' : 'حذف'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="ad-pagination">
            <span>صفحة {page} من {totalPages}</span>
            <div className="ad-pagination-btns">
              <button type="button" className="ad-btn ad-btn--sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>السابق</button>
              <button type="button" className="ad-btn ad-btn--sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>التالي</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
