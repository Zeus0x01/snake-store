'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, useDebounced, egp, fmtDate } from '@/components/admin/AdminUI';

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  ordersCount: number;
  notesCount: number;
  totalSpent: number;
  paidSpent: number;
  avgOrderValue: number;
  lastOrderAt: string | null;
  createdAt: string;
};
type Summary = { totalCustomers: number; repeatCustomers: number; totalSpend: number; avgLifetimeValue: number };

const SEGMENTS = [
  { value: '', label: 'الكل' },
  { value: 'vip', label: 'VIP (≥ 3000 EGP)' },
  { value: 'repeat', label: 'عملاء متكررون' },
  { value: 'new', label: 'طلب واحد أو أقل' },
  { value: 'at-risk', label: 'غير نشطين +45 يوم' },
];

export default function CustomersClient() {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [segment, setSegment] = useState('');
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
    p.set('page', String(page));
    p.set('pageSize', '25');
    return p.toString();
  }, [dq, segment, page]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ customers?: CustomerRow[]; summary?: Summary; total?: number; totalPages?: number }>(`/api/admin/customers?${query}`);
    if (res.ok) {
      setCustomers(res.data.customers || []);
      if (res.data.summary) setSummary(res.data.summary);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } else {
      toast(res.data.error || 'تعذّر تحميل العملاء', true);
    }
    setLoading(false);
  }, [query, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, segment]);

  function exportCsv() {
    const header = ['Name', 'Phone', 'Email', 'City', 'Orders', 'Total Spent', 'Paid Spent', 'Avg Order', 'Last Order'];
    const lines = [
      header.join(','),
      ...customers.map((c) =>
        [
          `"${c.name.replace(/"/g, '""')}"`,
          c.phone,
          c.email || '',
          c.city || '',
          c.ordersCount,
          c.totalSpent,
          c.paidSpent,
          c.avgOrderValue,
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
          <p>ملفات العملاء وقيمة الشراء التراكمية والشرائح، مع ملاحظات داخلية لكل عميل.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn" onClick={exportCsv} disabled={!customers.length}>↓ تصدير الصفحة CSV</button>
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي العملاء</span>
          <span className="ad-stat-value">{summary.totalCustomers}</span>
          <span className="ad-stat-sub">حسب الفلتر الحالي</span>
        </div>
        <div className="ad-stat ad-stat--green">
          <span className="ad-stat-label">عملاء متكررون</span>
          <span className="ad-stat-value">{summary.repeatCustomers}</span>
          <span className="ad-stat-sub">أكثر من طلب واحد</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي الإنفاق</span>
          <span className="ad-stat-value">{egp(summary.totalSpend)}</span>
          <span className="ad-stat-sub">بدون الطلبات الملغاة</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">متوسط قيمة العميل</span>
          <span className="ad-stat-value">{egp(summary.avgLifetimeValue)}</span>
          <span className="ad-stat-sub">إجمالي الإنفاق ÷ عدد العملاء</span>
        </div>
      </div>

      <div className="ad-filters">
        <input className="ad-input ad-search" placeholder="بحث بالاسم، الهاتف، البريد، المدينة…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="ad-row" style={{ gap: 5 }}>
          {SEGMENTS.map((s) => (
            <button key={s.value} type="button" className={`ad-chip${segment === s.value ? ' is-active' : ''}`} onClick={() => setSegment(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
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
                    <th>المتوسط</th>
                    <th>آخر طلب</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td data-label="العميل">
                        <Link href={`/admin/customers/${c.id}`} className="ad-strong">{c.name}</Link>
                        {c.ordersCount > 1 && <span className="ad-badge ad-badge--green" style={{ marginRight: 6 }}>متكرر</span>}
                        {c.totalSpent >= 3000 && <span className="ad-badge ad-badge--amber" style={{ marginRight: 6 }}>VIP</span>}
                        {c.notesCount > 0 && <div className="ad-small ad-muted">{c.notesCount} ملاحظة داخلية</div>}
                      </td>
                      <td data-label="التواصل">
                        <div className="ad-input-ltr" style={{ fontWeight: 600 }}>{c.phone}</div>
                        <div className="ad-small ad-muted ad-input-ltr">{c.email || '—'}</div>
                      </td>
                      <td data-label="المدينة">{c.city || '—'}</td>
                      <td data-label="الطلبات" className="ad-num">{c.ordersCount}</td>
                      <td data-label="إجمالي الإنفاق" className="ad-num ad-strong">{egp(c.totalSpent)}</td>
                      <td data-label="المتوسط" className="ad-num">{egp(c.avgOrderValue)}</td>
                      <td data-label="آخر طلب" className="ad-muted">{c.lastOrderAt ? fmtDate(c.lastOrderAt) : '—'}</td>
                      <td data-label=""><Link href={`/admin/customers/${c.id}`} className="ad-btn ad-btn--sm">الملف</Link></td>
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
