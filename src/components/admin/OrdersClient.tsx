'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  adminFetch,
  useAdminToast,
  useDebounced,
  egp,
  fmtDateTime,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  FULFILLMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  statusBadgeClass,
  paymentBadgeClass,
} from '@/components/admin/AdminUI';

type OrderRow = {
  id: string;
  number: string;
  status: string;
  fulfillmentStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  total: number;
  customerName: string;
  phone: string;
  city: string;
  createdAt: string;
  items: { id: number; name: string; size: string; qty: number }[];
};

const BULK_OPTIONS = [
  { value: 'CONFIRMED', label: 'تأكيد الطلب' },
  { value: 'PROCESSING', label: 'قيد التجهيز' },
  { value: 'READY_FOR_SHIPMENT', label: 'جاهز للشحن' },
  { value: 'SHIPPED', label: 'تم الشحن' },
  { value: 'CANCELLED', label: 'إلغاء الطلب' },
];

export default function OrdersClient({ canEdit }: { canEdit: boolean }) {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [status, setStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [fulfillmentStatus, setFulfillmentStatus] = useState('');
  const [sort, setSort] = useState('newest');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dq.trim()) p.set('q', dq.trim());
    if (status) p.set('status', status);
    if (reviewOnly) p.set('paymentReview', '1');
    else if (paymentStatus) p.set('paymentStatus', paymentStatus);
    if (fulfillmentStatus) p.set('fulfillmentStatus', fulfillmentStatus);
    if (sort) p.set('sort', sort);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    p.set('page', String(page));
    p.set('pageSize', String(pageSize));
    return p.toString();
  }, [dq, status, paymentStatus, reviewOnly, fulfillmentStatus, sort, from, to, page, pageSize]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await adminFetch<{ orders?: OrderRow[]; total?: number; totalPages?: number }>(`/api/admin/orders?${query}`);
    if (!res.ok) {
      setError(res.data.error || 'تعذّر تحميل الطلبات');
      setOrders([]);
    } else {
      setOrders(res.data.orders || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    }
    setLoading(false);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [dq, status, paymentStatus, reviewOnly, fulfillmentStatus, sort, from, to, pageSize]);

  useEffect(() => {
    setSelected(new Set());
  }, [query]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === orders.length && orders.length > 0) setSelected(new Set());
    else setSelected(new Set(orders.map((o) => o.id)));
  }

  async function applyBulk() {
    if (!bulkStatus || selected.size === 0) return;
    let overrideReason: string | undefined;
    if (bulkStatus === 'CANCELLED') {
      const reason = window.prompt('سبب الإلغاء (سيتم إرجاع المخزون تلقائيًا):');
      if (reason === null) return;
      overrideReason = reason.trim() || 'إلغاء جماعي';
    } else {
      const ok = window.confirm(`تحديث ${selected.size} طلب إلى «${ORDER_STATUS_LABELS[bulkStatus]}»؟`);
      if (!ok) return;
    }
    setBulkBusy(true);
    const res = await adminFetch<{ updated?: string[]; failed?: { id: string; error: string }[] }>('/api/admin/orders', {
      method: 'PATCH',
      json: { ids: Array.from(selected), patch: { status: bulkStatus, overrideReason } },
    });
    setBulkBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'فشل التحديث الجماعي', true);
      return;
    }
    const updated = res.data.updated?.length || 0;
    const failed = res.data.failed?.length || 0;
    toast(failed ? `تم تحديث ${updated} وفشل ${failed} طلب` : `تم تحديث ${updated} طلب بنجاح`, failed > 0);
    setSelected(new Set());
    setBulkStatus('');
    void load();
  }

  function resetFilters() {
    setQ('');
    setStatus('');
    setPaymentStatus('');
    setReviewOnly(false);
    setFulfillmentStatus('');
    setSort('newest');
    setFrom('');
    setTo('');
    setPage(1);
  }

  const hasFilters = Boolean(q || status || paymentStatus || reviewOnly || fulfillmentStatus || from || to || sort !== 'newest');
  const csvUrl = `/api/admin/orders?${(() => {
    const p = new URLSearchParams();
    if (dq.trim()) p.set('q', dq.trim());
    if (status) p.set('status', status);
    if (reviewOnly) p.set('paymentReview', '1');
    else if (paymentStatus) p.set('paymentStatus', paymentStatus);
    if (fulfillmentStatus) p.set('fulfillmentStatus', fulfillmentStatus);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    p.set('format', 'csv');
    return p.toString();
  })()}`;

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>الطلبات</h1>
          <p>إدارة دورة الطلب كاملة: الدفع، التجهيز، الشحن، التتبع، والإلغاء مع إرجاع المخزون.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>
            ⟳ تحديث
          </button>
          <a className="ad-btn" href={csvUrl}>
            ↓ تصدير CSV
          </a>
        </div>
      </div>

      <div className="ad-quick-filters">
        <button
          type="button"
          className={`ad-chip ad-chip--review${reviewOnly ? ' is-active' : ''}`}
          data-quick-filter="payment-review"
          aria-pressed={reviewOnly}
          onClick={() => {
            setReviewOnly((v) => !v);
            setPaymentStatus('');
            setPage(1);
          }}
        >
          💳 مراجعة الدفع
        </button>
        <span className="ad-small ad-muted">الطلبات التي أرسل العميل إثبات دفعها أو قيد المراجعة</span>
      </div>

      <div className="ad-filters">
        <input
          className="ad-input ad-search"
          placeholder="بحث برقم الطلب، الاسم، الهاتف، المدينة…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="ad-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="حالة الطلب">
          <option value="">كل حالات الطلب</option>
          {Object.entries(ORDER_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select className="ad-select" value={paymentStatus} onChange={(e) => { setPaymentStatus(e.target.value); setReviewOnly(false); }} aria-label="حالة الدفع">
          <option value="">كل حالات الدفع</option>
          {Object.entries(PAYMENT_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select className="ad-select" value={fulfillmentStatus} onChange={(e) => setFulfillmentStatus(e.target.value)} aria-label="حالة التجهيز">
          <option value="">كل حالات التجهيز</option>
          {Object.entries(FULFILLMENT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <input className="ad-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="من تاريخ" />
        <input className="ad-input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="إلى تاريخ" />
        <select className="ad-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="الترتيب">
          <option value="newest">الأحدث أولًا</option>
          <option value="oldest">الأقدم أولًا</option>
          <option value="total-desc">الأعلى قيمة</option>
          <option value="total-asc">الأقل قيمة</option>
        </select>
        <select className="ad-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label="عدد النتائج">
          <option value={10}>10 / صفحة</option>
          <option value={20}>20 / صفحة</option>
          <option value={50}>50 / صفحة</option>
          <option value={100}>100 / صفحة</option>
        </select>
        {hasFilters && (
          <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={resetFilters}>
            مسح الفلاتر
          </button>
        )}
      </div>

      {canEdit && selected.size > 0 && (
        <div className="ad-card" style={{ marginBottom: 12 }}>
          <div className="ad-card-body ad-row">
            <b style={{ fontSize: 13 }}>تم تحديد {selected.size} طلب</b>
            <select className="ad-select" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)}>
              <option value="">اختر إجراءً جماعيًا…</option>
              {BULK_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" disabled={!bulkStatus || bulkBusy} onClick={applyBulk}>
              {bulkBusy ? 'جاري التحديث…' : 'تطبيق على المحدد'}
            </button>
            <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => setSelected(new Set())}>
              إلغاء التحديد
            </button>
          </div>
        </div>
      )}

      {error && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="ad-card">
        <div className="ad-card-head">
          <div>
            <h2>قائمة الطلبات</h2>
            <p>{total.toLocaleString('en-EG')} طلب مطابق للفلاتر الحالية</p>
          </div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل الطلبات…</div>
          ) : orders.length === 0 ? (
            <div className="ad-empty">
              <b>لا توجد طلبات مطابقة</b>
              {hasFilters ? 'جرّب تغيير الفلاتر أو مسحها.' : 'أول طلب جديد من المتجر سيظهر هنا.'}
            </div>
          ) : (
            <>
              <div className="ad-orders-mobile" data-orders-mobile>
                {orders.map((o) => (
                  <article className="ad-order-card" key={o.id} data-order-card data-order-number={o.number} data-order-status={o.status} data-fulfillment-status={o.fulfillmentStatus}>
                    <div className="ad-order-card-top">
                      {canEdit && (
                        <label className="ad-order-check">
                          <input
                            type="checkbox"
                            aria-label={`تحديد ${o.number}`}
                            checked={selected.has(o.id)}
                            onChange={() => toggle(o.id)}
                          />
                        </label>
                      )}
                      <Link href={`/admin/orders/${o.id}`} className="ad-code ad-strong">{o.number}</Link>
                      <span className="ad-top-spacer" />
                      <span className={`ad-badge ${statusBadgeClass(o.status)}`}>{ORDER_STATUS_LABELS[o.status] || o.status}</span>
                    </div>
                    <div className="ad-order-card-meta">
                      <b>{o.customerName}</b>
                      <span>{o.city} · <span className="ad-input-ltr">{o.phone}</span></span>
                      <span>{fmtDateTime(o.createdAt)}</span>
                    </div>
                    <div className="ad-order-card-items">
                      {o.items.map((i) => `${i.name} (${i.size}) ×${i.qty}`).join('، ')}
                    </div>
                    <div className="ad-order-card-tags">
                      <span className={`ad-badge ${paymentBadgeClass(o.paymentStatus)}`}>
                        {PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus}
                      </span>
                      <span className="ad-badge ad-badge--muted">{PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod}</span>
                      <span className="ad-badge ad-badge--muted">{FULFILLMENT_LABELS[o.fulfillmentStatus] || o.fulfillmentStatus}</span>
                    </div>
                    <div className="ad-order-card-foot">
                      <b className="ad-num">{egp(o.total)}</b>
                      <Link href={`/admin/orders/${o.id}`} className="ad-btn ad-btn--dark ad-btn--sm">فتح الطلب</Link>
                    </div>
                  </article>
                ))}
              </div>
              <div className="ad-table-wrap ad-orders-table">
              <table className="ad-table">
                <thead>
                  <tr>
                    {canEdit && (
                      <th style={{ width: 34 }}>
                        <input
                          type="checkbox"
                          aria-label="تحديد الكل"
                          checked={orders.length > 0 && selected.size === orders.length}
                          onChange={toggleAll}
                        />
                      </th>
                    )}
                    <th>الطلب</th>
                    <th>التاريخ</th>
                    <th>العميل</th>
                    <th>القطع</th>
                    <th>الإجمالي</th>
                    <th>الدفع</th>
                    <th>حالة الطلب</th>
                    <th>التجهيز</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} data-order-row data-order-number={o.number} data-order-status={o.status} data-fulfillment-status={o.fulfillmentStatus}>
                      {canEdit && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`تحديد ${o.number}`}
                            checked={selected.has(o.id)}
                            onChange={() => toggle(o.id)}
                          />
                        </td>
                      )}
                      <td>
                        <Link href={`/admin/orders/${o.id}`} className="ad-code ad-strong">
                          {o.number}
                        </Link>
                      </td>
                      <td className="ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(o.createdAt)}</td>
                      <td>
                        <span className="ad-strong">{o.customerName}</span>
                        <div className="ad-muted" style={{ direction: 'ltr', textAlign: 'right' }}>{o.phone} · {o.city}</div>
                      </td>
                      <td>
                        <span className="ad-muted">
                          {o.items.reduce((s, i) => s + i.qty, 0)} قطعة
                        </span>
                        <div className="ad-small ad-muted" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {o.items.map((i) => `${i.name} (${i.size})`).join('، ')}
                        </div>
                      </td>
                      <td className="ad-num ad-strong">{egp(o.total)}</td>
                      <td>
                        <span className={`ad-badge ${paymentBadgeClass(o.paymentStatus)}`}>
                          {PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus}
                        </span>
                        <div className="ad-small ad-muted" style={{ marginTop: 3 }}>
                          {PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod}
                        </div>
                      </td>
                      <td>
                        <span className={`ad-badge ${statusBadgeClass(o.status)}`}>
                          {ORDER_STATUS_LABELS[o.status] || o.status}
                        </span>
                      </td>
                      <td className="ad-muted">{FULFILLMENT_LABELS[o.fulfillmentStatus] || o.fulfillmentStatus}</td>
                      <td>
                        <Link href={`/admin/orders/${o.id}`} className="ad-btn ad-btn--sm">
                          تفاصيل
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
          <div className="ad-pagination">
            <span>صفحة {page} من {totalPages}</span>
            <div className="ad-pagination-btns">
              <button type="button" className="ad-btn ad-btn--sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                السابق
              </button>
              <button type="button" className="ad-btn ad-btn--sm" disabled={page >= totalPages || loading} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                التالي
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
