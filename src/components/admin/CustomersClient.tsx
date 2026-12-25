'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, useDebounced, egp, fmtDate } from '@/components/admin/AdminUI';

type CustomerRisk = { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH'; factors: string[] };
type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  ordersCount: number;
  nonCancelledOrders: number;
  cancelledOrders: number;
  unpaidOrders: number;
  notesCount: number;
  abandonedCartsCount: number;
  totalSpent: number;
  paidSpent: number;
  lifetimeValue: number;
  avgOrderValue: number;
  vip: boolean;
  isReturning: boolean;
  isNew: boolean;
  atRisk: boolean;
  risk: CustomerRisk;
  tags: string[];
  customTags: string[];
  lastOrderAt: string | null;
  createdAt: string;
};
type Summary = {
  totalCustomers: number;
  repeatCustomers: number;
  vipCustomers?: number;
  atRiskCustomers?: number;
  highRiskCustomers?: number;
  totalSpend: number;
  avgLifetimeValue: number;
};

const SEGMENTS = [
  { value: '', label: 'الكل' },
  { value: 'vip', label: 'VIP' },
  { value: 'repeat', label: 'عملاء متكررون' },
  { value: 'new', label: 'جديد (≤ طلب)' },
  { value: 'at-risk', label: 'غير نشطين +45 يوم' },
  { value: 'high-risk', label: 'مخاطر عالية' },
  { value: 'unpaid', label: 'لديهم طلبات غير مدفوعة' },
];

const RISK_LABELS: Record<string, string> = { LOW: 'منخفض', MEDIUM: 'متوسط', HIGH: 'مرتفع' };
const RISK_BADGE: Record<string, string> = { LOW: 'ad-badge--green', MEDIUM: 'ad-badge--amber', HIGH: 'ad-badge--red' };

export default function CustomersClient() {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [segment, setSegment] = useState('');
  const [tag, setTag] = useState('');
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [summary, setSummary] = useState<Summary>({ totalCustomers: 0, repeatCustomers: 0, totalSpend: 0, avgLifetimeValue: 0 });
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dq.trim()) p.set('q', dq.trim());
    if (segment) p.set('segment', segment);
    if (tag) p.set('tag', tag);
    p.set('page', String(page));
    p.set('pageSize', '25');
    return p.toString();
  }, [dq, segment, tag, page]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{
      customers?: CustomerRow[];
      summary?: Summary;
      total?: number;
      totalPages?: number;
      availableTags?: string[];
    }>(`/api/admin/customers?${query}`);
    if (res.ok) {
      setCustomers(res.data.customers || []);
      if (res.data.summary) setSummary(res.data.summary);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
      setAvailableTags(res.data.availableTags || []);
    } else {
      toast(res.data.error || 'تعذّر تحميل العملاء', true);
    }
    setLoading(false);
  }, [query, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, segment, tag]);

  async function deleteCustomer(c: CustomerRow) {
    const ok = window.confirm(`حذف العميل «${c.name}» نهائيًا؟\nستُحذف ملاحظاته وبياناته الشخصية. طلباته تبقى محفوظة في الطلبات.`);
    if (!ok) return;
    const res = await adminFetch<{ error?: string }>(`/api/admin/customers/${c.id}`, { method: 'DELETE' });
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف العميل', true);
      return;
    }
    toast('تم حذف العميل');
    void load();
  }

  function exportCsv() {
    const header = [
      'Name',
      'Phone',
      'Email',
      'City',
      'Orders',
      'Non-Cancelled Orders',
      'Total Spent (Net)',
      'Lifetime Value',
      'Paid Spent',
      'Avg Order',
      'VIP',
      'Risk',
      'Risk Score',
      'Tags',
      'Last Order',
    ];
    const lines = [
      header.join(','),
      ...customers.map((c) =>
        [
          `"${c.name.replace(/"/g, '""')}"`,
          c.phone,
          c.email || '',
          c.city || '',
          c.ordersCount,
          c.nonCancelledOrders,
          c.totalSpent,
          c.lifetimeValue,
          c.paidSpent,
          c.avgOrderValue,
          c.vip ? 'yes' : 'no',
          c.risk.level,
          c.risk.score,
          `"${(c.tags || []).join(' | ').replace(/"/g, '""')}"`,
          c.lastOrderAt ? new Date(c.lastOrderAt).toISOString().slice(0, 10) : '',
        ].join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snake-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>العملاء</h1>
          <p>ملفات العملاء وقيمة الشراء التراكمية والشرائح والوسوم وتقييم المخاطر، مع ملاحظات داخلية لكل عميل.</p>
        </div>
        <div className="ad-actions">
          <Link href="/admin/abandoned-carts" className="ad-btn">السلال المتروكة</Link>
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn" onClick={exportCsv} disabled={!customers.length}>↓ تصدير الصفحة CSV</button>
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي العملاء</span>
          <span className="ad-stat-value">{summary.totalCustomers}</span>
          <span className="ad-stat-sub">إجمالي نتائج البحث الحالي</span>
        </div>
        <div className="ad-stat ad-stat--green">
          <span className="ad-stat-label">عملاء متكررون</span>
          <span className="ad-stat-value">{summary.repeatCustomers}</span>
          <span className="ad-stat-sub">{summary.vipCustomers || 0} عميل VIP · {summary.atRiskCustomers || 0} غير نشط</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي الإنفاق الصافي</span>
          <span className="ad-stat-value">{egp(summary.totalSpend)}</span>
          <span className="ad-stat-sub">بدون الطلبات الملغاة وبعد المستردات</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">متوسط قيمة العميل (LTV)</span>
          <span className="ad-stat-value">{egp(summary.avgLifetimeValue)}</span>
          <span className="ad-stat-sub">متوسط الإنفاق المدفوع الصافي لكل عميل</span>
        </div>
      </div>

      <div className="ad-filters">
        <input className="ad-input ad-search" placeholder="بحث بالاسم، الهاتف، البريد، المدينة، الوسم…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="ad-row" style={{ gap: 5, flexWrap: 'wrap' }}>
          {SEGMENTS.map((s) => (
            <button key={s.value} type="button" className={`ad-chip${segment === s.value ? ' is-active' : ''}`} onClick={() => setSegment(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
        <select className="ad-select" style={{ maxWidth: 220 }} value={tag} onChange={(e) => setTag(e.target.value)} aria-label="تصفية حسب الوسم">
          <option value="">كل الوسوم</option>
          {availableTags.map((t) => (
            <option key={t} value={t.toLowerCase()}>{t}</option>
          ))}
        </select>
      </div>

      <div className="ad-card">
        <div className="ad-card-head">
          <div>
            <h2>قائمة العملاء</h2>
            <p>{total} عميل</p>
          </div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل العملاء…</div>
          ) : customers.length === 0 ? (
            <div className="ad-empty"><b>لا يوجد عملاء مطابقون</b>سيُضاف العميل تلقائيًا عند أول طلب.</div>
          ) : (
            <div className="ad-table-wrap ad-table-wrap--cards">
              <table className="ad-table ad-table--cards">
                <thead>
                  <tr>
                    <th>العميل</th>
                    <th>التواصل</th>
                    <th>المدينة</th>
                    <th>الطلبات</th>
                    <th>إجمالي الإنفاق</th>
                    <th>LTV</th>
                    <th>المخاطر</th>
                    <th>آخر طلب</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td data-label="العميل">
                        <Link href={`/admin/customers/${c.id}`} className="ad-strong">{c.name}</Link>
                        <div style={{ marginTop: 4 }}>
                          {c.vip && <span className="ad-badge ad-badge--amber" style={{ marginLeft: 4 }}>VIP</span>}
                          {c.isReturning && <span className="ad-badge ad-badge--green" style={{ marginLeft: 4 }}>متكرر</span>}
                          {c.isNew && <span className="ad-badge ad-badge--blue" style={{ marginLeft: 4 }}>جديد</span>}
                          {c.atRisk && <span className="ad-badge ad-badge--muted" style={{ marginLeft: 4 }}>غير نشط</span>}
                        </div>
                        {(c.tags || []).length > 0 && (
                          <div className="ad-small ad-muted" style={{ marginTop: 4 }}>{c.tags.join(' · ')}</div>
                        )}
                        {c.notesCount > 0 && <div className="ad-small ad-muted">{c.notesCount} ملاحظة داخلية</div>}
                        {c.abandonedCartsCount > 0 && (
                          <div className="ad-small">
                            <Link href="/admin/abandoned-carts">{c.abandonedCartsCount} سلة متروكة</Link>
                          </div>
                        )}
                      </td>
                      <td data-label="التواصل">
                        <div className="ad-input-ltr" style={{ fontWeight: 600 }}>{c.phone}</div>
                        <div className="ad-small ad-muted ad-input-ltr">{c.email || '—'}</div>
                      </td>
                      <td data-label="المدينة">{c.city || '—'}</td>
                      <td data-label="الطلبات" className="ad-num">
                        {c.ordersCount}
                        <div className="ad-small ad-muted">{c.nonCancelledOrders} غير ملغي{c.unpaidOrders > 0 ? ` · ${c.unpaidOrders} غير مدفوع` : ''}</div>
                      </td>
                      <td data-label="إجمالي الإنفاق" className="ad-num ad-strong">{egp(c.totalSpent)}</td>
                      <td data-label="LTV" className="ad-num">{egp(c.lifetimeValue)}</td>
                      <td data-label="المخاطر">
                        <span className={`ad-badge ${RISK_BADGE[c.risk.level] || 'ad-badge--muted'}`} title={(c.risk.factors || []).join(' · ')}>
                          {RISK_LABELS[c.risk.level] || c.risk.level} · {c.risk.score}
                        </span>
                      </td>
                      <td data-label="آخر طلب" className="ad-muted">{c.lastOrderAt ? fmtDate(c.lastOrderAt) : '—'}</td>
                      <td data-label="">
                        <div className="ad-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <Link href={`/admin/customers/${c.id}`} className="ad-btn ad-btn--sm">الملف</Link>
                          <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => void deleteCustomer(c)}>حذف</button>
                        </div>
                      </td>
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
