'use client';

import { useEffect, useMemo, useState } from 'react';
import { egp } from '@/lib/money';
import type { AdminOrder } from '@/lib/admin-types';
import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  formatDateTime,
  formatShortDate,
  paymentStatusLabel,
  statusLabel,
} from '@/lib/admin-labels';
import { downloadCsv, exportDateStamp } from '@/lib/csv';
import ConfirmDialog from './ConfirmDialog';

type SortKey = 'newest' | 'oldest' | 'total-desc' | 'total-asc';

export default function AdminOrders({
  orders,
  onUpdated,
  onDeleted,
  onFlash,
  focusPhone,
  knownImages,
}: {
  orders: AdminOrder[];
  onUpdated: (id: string, patch: Partial<AdminOrder>) => void;
  onDeleted: (id: string) => void;
  onFlash: (message: string) => void;
  focusPhone?: { value: string; key: number } | null;
  knownImages?: string[];
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('ALL');
  const [payment, setPayment] = useState('ALL');
  const [sort, setSort] = useState<SortKey>('newest');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminOrder | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusPhone) return;
    setQuery(focusPhone.value);
    setStatus('ALL');
    setPayment('ALL');
  }, [focusPhone]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = orders.filter((order) => {
      if (status !== 'ALL' && order.status !== status) return false;
      if (payment !== 'ALL' && order.paymentStatus !== payment) return false;
      if (!q) return true;
      const haystack = [
        order.number,
        order.customerName,
        order.phone,
        order.city,
        order.address,
        order.email || '',
        order.notes || '',
        ...order.items.map((it) => `${it.name} ${it.size} ${it.color}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    return list.slice().sort((a, b) => {
      if (sort === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sort === 'oldest') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sort === 'total-desc') return b.total - a.total;
      return a.total - b.total;
    });
  }, [orders, payment, query, sort, status]);

  const selected = selectedId ? orders.find((o) => o.id === selectedId) || null : null;
  const hasFilters = Boolean(query.trim()) || status !== 'ALL' || payment !== 'ALL' || sort !== 'newest';

  function resetFilters() {
    setQuery('');
    setStatus('ALL');
    setPayment('ALL');
    setSort('newest');
  }

  async function updateStatus(order: AdminOrder, nextStatus: string) {
    if (updatingId) return;
    setUpdatingId(order.id);
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: order.id, status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(typeof data.error === 'string' ? data.error : 'تعذّر تحديث حالة الطلب');
      onUpdated(order.id, { status: data.status || nextStatus });
      onFlash('تم تحديث حالة الطلب');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'تعذّر تحديث حالة الطلب');
    } finally {
      setUpdatingId(null);
    }
  }

  async function updatePayment(order: AdminOrder, paymentStatus: 'PAID' | 'UNPAID') {
    if (updatingId) return;
    setUpdatingId(order.id);
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: order.id, paymentStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(typeof data.error === 'string' ? data.error : 'تعذّر تحديث حالة الدفع');
      onUpdated(order.id, {
        paymentStatus: data.paymentStatus || paymentStatus,
        status: data.status || order.status,
      });
      onFlash(paymentStatus === 'PAID' ? 'تم تأكيد الدفع' : 'تم إلغاء تأكيد الدفع');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'تعذّر تحديث حالة الدفع');
    } finally {
      setUpdatingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || busyDelete) return;
    setBusyDelete(true);
    try {
      const res = await fetch(`/api/admin/orders?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(typeof data.error === 'string' ? data.error : 'تعذّر حذف الطلب');
      onDeleted(deleteTarget.id);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
      onFlash('تم حذف الطلب وإرجاع الكميات إلى المخزون');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'تعذّر حذف الطلب');
    } finally {
      setBusyDelete(false);
    }
  }

  function exportCsv() {
    const rows: (string | number)[][] = [
      [
        'Order Number',
        'Date',
        'Status',
        'Payment Method',
        'Payment Status',
        'Payment Ref',
        'Customer',
        'Phone',
        'Email',
        'City',
        'Address',
        'Notes',
        'Items',
        'Subtotal EGP',
        'Shipping EGP',
        'Total EGP',
      ],
      ...filtered.map((o) => [
        o.number,
        formatDateTime(o.createdAt),
        statusLabel(o.status),
        o.paymentMethod,
        paymentStatusLabel(o.paymentStatus),
        o.paymentRef || '',
        o.customerName,
        o.phone,
        o.email || '',
        o.city,
        o.address,
        o.notes || '',
        o.items
          .map((it) => `${it.name} / ${it.size}${it.color ? ` / ${it.color}` : ''} x${it.qty} (${it.price} EGP)`)
          .join(' ; '),
        o.subtotal,
        o.shipping,
        o.total,
      ]),
    ];
    downloadCsv(`snake-orders-${exportDateStamp()}.csv`, rows);
    onFlash(`تم تصدير ${filtered.length} طلب`);
  }

  return (
    <section className="ap-orders">
      <div className="ap-toolbar ap-orders-toolbar">
        <div className="ap-toolbar-group ap-toolbar-search">
          <label htmlFor="ap-order-search" className="ap-sr-only">
            بحث في الطلبات
          </label>
          <input
            id="ap-order-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث برقم الطلب، الاسم، الهاتف، المدينة، المنتج..."
          />
        </div>
        <div className="ap-toolbar-group">
          <label htmlFor="ap-order-status" className="ap-sr-only">
            حالة الطلب
          </label>
          <select id="ap-order-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="ALL">كل الحالات</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
          <label htmlFor="ap-order-payment" className="ap-sr-only">
            حالة الدفع
          </label>
          <select id="ap-order-payment" value={payment} onChange={(e) => setPayment(e.target.value)}>
            <option value="ALL">كل حالات الدفع</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {paymentStatusLabel(s)}
              </option>
            ))}
          </select>
          <label htmlFor="ap-order-sort" className="ap-sr-only">
            ترتيب الطلبات
          </label>
          <select id="ap-order-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="newest">الأحدث أولًا</option>
            <option value="oldest">الأقدم أولًا</option>
            <option value="total-desc">الأعلى قيمة</option>
            <option value="total-asc">الأقل قيمة</option>
          </select>
        </div>
        <div className="ap-toolbar-actions">
          {hasFilters && (
            <button type="button" className="st-btn st-btn--ghost st-btn--sm ap-orders-reset" onClick={resetFilters}>
              مسح الفلاتر
            </button>
          )}
          <button type="button" className="st-btn st-btn--sm ap-export-orders" onClick={exportCsv}>
            تصدير CSV
          </button>
        </div>
      </div>

      <div className="ap-result-count">
        عرض <b>{filtered.length}</b> من أصل <b>{orders.length}</b> طلب
      </div>

      {filtered.length === 0 ? (
        <div className="st-empty">
          {orders.length === 0
            ? 'لا توجد طلبات حتى الآن.'
            : 'لا توجد طلبات مطابقة للبحث أو الفلاتر الحالية.'}
        </div>
      ) : (
        <div className="st-table-wrap ap-orders-table-wrap">
          <table className="st-table ap-orders-table">
            <thead>
              <tr>
                <th>ORDER</th>
                <th>DATE</th>
                <th>CUSTOMER</th>
                <th>ITEMS</th>
                <th>TOTAL</th>
                <th>PAY</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((o) => (
                <tr key={o.id} className="ap-order-row" data-order-id={o.id}>
                  <td data-label="ORDER">
                    <button
                      type="button"
                      className="ap-order-open"
                      onClick={() => setSelectedId(o.id)}
                      dir="ltr"
                    >
                      {o.number}
                    </button>
                  </td>
                  <td className="st-muted" dir="ltr" data-label="DATE" style={{ whiteSpace: 'nowrap' }}>
                    {formatShortDate(o.createdAt)}
                  </td>
                  <td data-label="CUSTOMER">
                    {o.customerName}
                    <div className="st-muted" dir="ltr">
                      {o.phone}
                    </div>
                    <div className="st-muted">{o.city}</div>
                  </td>
                  <td className="st-muted" data-label="ITEMS">
                    {o.items.map((it) => (
                      <div key={it.id}>
                        {it.name} / {it.size} × {it.qty}
                      </div>
                    ))}
                  </td>
                  <td className="st-price" data-label="TOTAL" style={{ whiteSpace: 'nowrap' }}>
                    {egp(o.total)}
                  </td>
                  <td data-label="PAY">
                    <div className="st-muted">{o.paymentMethod}</div>
                    <span className={`ap-pay-badge is-${o.paymentStatus.toLowerCase()}`}>
                      {paymentStatusLabel(o.paymentStatus)}
                    </span>
                    {o.paymentMethod === 'INSTAPAY' && o.paymentStatus !== 'PAID' && (
                      <button
                        className="st-btn st-btn--sm ap-order-quick-pay"
                        type="button"
                        onClick={() => void updatePayment(o, 'PAID')}
                        disabled={updatingId === o.id}
                        style={{ marginTop: 6 }}
                      >
                        تأكيد الدفع
                      </button>
                    )}
                    {o.paymentMethod === 'INSTAPAY' && o.paymentStatus === 'PAID' && (
                      <button
                        className="st-btn st-btn--ghost st-btn--sm"
                        type="button"
                        onClick={() => void updatePayment(o, 'UNPAID')}
                        disabled={updatingId === o.id}
                        style={{ marginTop: 6 }}
                      >
                        إلغاء التأكيد
                      </button>
                    )}
                  </td>
                  <td data-label="STATUS">
                    <select
                      aria-label={`حالة الطلب ${o.number}`}
                      value={o.status}
                      onChange={(e) => void updateStatus(o, e.target.value)}
                      disabled={updatingId === o.id}
                    >
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {statusLabel(s)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label="ACTIONS">
                    <div className="ap-row-actions">
                      <button
                        type="button"
                        className="st-btn st-btn--ghost st-btn--sm ap-order-details"
                        onClick={() => setSelectedId(o.id)}
                      >
                        تفاصيل
                      </button>
                      <button
                        type="button"
                        className="st-btn st-btn--danger st-btn--sm ap-order-delete-row"
                        onClick={() => setDeleteTarget(o)}
                      >
                        حذف
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div
          className="ap-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
        >
          <div
            className="ap-modal ap-modal--wide ap-order-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`تفاصيل الطلب ${selected.number}`}
          >
            <div className="ap-modal-head">
              <div>
                <span className="ap-kicker">ORDER DETAILS</span>
                <h2 dir="ltr">{selected.number}</h2>
              </div>
              <button
                type="button"
                className="ap-close"
                onClick={() => setSelectedId(null)}
                aria-label="إغلاق"
              >
                ×
              </button>
            </div>
            <div className="ap-modal-body">
              <div className="ap-order-detail-grid">
                <div className="ap-detail-block">
                  <h3>بيانات العميل</h3>
                  <div className="ap-detail-row">
                    <span>الاسم</span>
                    <b>{selected.customerName}</b>
                  </div>
                  <div className="ap-detail-row">
                    <span>الهاتف</span>
                    <b dir="ltr">{selected.phone}</b>
                  </div>
                  {selected.email && (
                    <div className="ap-detail-row">
                      <span>البريد</span>
                      <b dir="ltr">{selected.email}</b>
                    </div>
                  )}
                  <div className="ap-detail-row">
                    <span>المدينة</span>
                    <b>{selected.city}</b>
                  </div>
                  <div className="ap-detail-row ap-detail-row--stack">
                    <span>العنوان</span>
                    <b>{selected.address}</b>
                  </div>
                  {selected.notes && (
                    <div className="ap-detail-row ap-detail-row--stack">
                      <span>ملاحظات العميل</span>
                      <b>{selected.notes}</b>
                    </div>
                  )}
                </div>

                <div className="ap-detail-block">
                  <h3>بيانات الطلب</h3>
                  <div className="ap-detail-row">
                    <span>التاريخ</span>
                    <b dir="ltr">{formatDateTime(selected.createdAt)}</b>
                  </div>
                  <div className="ap-detail-row">
                    <span>طريقة الدفع</span>
                    <b>{selected.paymentMethod}</b>
                  </div>
                  <div className="ap-detail-row">
                    <span>حالة الدفع</span>
                    <b>
                      <span className={`ap-pay-badge is-${selected.paymentStatus.toLowerCase()}`}>
                        {paymentStatusLabel(selected.paymentStatus)}
                      </span>
                    </b>
                  </div>
                  {selected.paymentRef && (
                    <div className="ap-detail-row">
                      <span>مرجع الدفع</span>
                      <b dir="ltr">{selected.paymentRef}</b>
                    </div>
                  )}
                  <div className="ap-detail-row">
                    <span>آخر تحديث</span>
                    <b dir="ltr">{formatDateTime(selected.updatedAt)}</b>
                  </div>
                  <div className="ap-detail-row">
                    <span>حالة الطلب</span>
                    <b>{statusLabel(selected.status)}</b>
                  </div>
                  <a
                    className="ap-link"
                    href={`/order/${selected.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    فتح صفحة الطلب للعميل ↗
                  </a>
                </div>
              </div>

              <div className="ap-order-items">
                <h3>المنتجات</h3>
                {selected.items.map((it) => {
                  const hasImage =
                    !!it.image &&
                    (knownImages === undefined || knownImages.includes(it.image));
                  return (
                  <div className="ap-order-item" key={it.id}>
                    {hasImage && it.image ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={it.image}
                        alt={it.name}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="ap-order-item-placeholder">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/img/brand/snake-logo-black-mark.png" alt="" />
                      </div>
                    )}
                    <div className="ap-order-item-main">
                      <b>{it.name}</b>
                      <span className="st-muted">
                        المقاس {it.size}
                        {it.color ? ` · اللون ${it.color}` : ''} · الكمية {it.qty}
                      </span>
                    </div>
                    <div className="ap-order-item-price" dir="ltr">
                      {egp(it.price)} × {it.qty}
                      <b>{egp(it.price * it.qty)}</b>
                    </div>
                  </div>
                  );
                })}
              </div>

              <div className="ap-order-totals">
                <div>
                  <span>المجموع الفرعي</span>
                  <b>{egp(selected.subtotal)}</b>
                </div>
                <div>
                  <span>الشحن</span>
                  <b>{egp(selected.shipping)}</b>
                </div>
                <div className="ap-order-total-row">
                  <span>الإجمالي</span>
                  <b>{egp(selected.total)}</b>
                </div>
              </div>

              <div className="ap-order-controls">
                <div className="ap-field">
                  <label htmlFor={`order-status-${selected.id}`}>تحديث حالة الطلب</label>
                  <select
                    id={`order-status-${selected.id}`}
                    value={selected.status}
                    onChange={(e) => void updateStatus(selected, e.target.value)}
                    disabled={updatingId === selected.id}
                  >
                    {ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
                {selected.paymentMethod === 'INSTAPAY' && selected.paymentStatus !== 'PAID' && (
                  <button
                    type="button"
                    className="st-btn st-btn--sm ap-order-payment-btn"
                    onClick={() => void updatePayment(selected, 'PAID')}
                    disabled={updatingId === selected.id}
                  >
                    تأكيد استلام الدفع
                  </button>
                )}
                {selected.paymentMethod === 'INSTAPAY' && selected.paymentStatus === 'PAID' && (
                  <button
                    type="button"
                    className="st-btn st-btn--ghost st-btn--sm ap-order-payment-btn"
                    onClick={() => void updatePayment(selected, 'UNPAID')}
                    disabled={updatingId === selected.id}
                  >
                    إلغاء تأكيد الدفع
                  </button>
                )}
              </div>
            </div>
            <div className="ap-modal-foot">
              <button
                type="button"
                className="st-btn st-btn--danger st-btn--sm ap-order-delete"
                onClick={() => setDeleteTarget(selected)}
              >
                حذف الطلب وإرجاع المخزون
              </button>
              <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={() => setSelectedId(null)}>
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`حذف الطلب ${deleteTarget.number}؟`}
          message={`سيتم حذف الطلب نهائيًا وإرجاع كميات المنتجات إلى المخزون (${deleteTarget.items
            .map((it) => `${it.name} / ${it.size} × ${it.qty}`)
            .join('، ')}). لا يمكن التراجع عن الحذف.`}
          busy={busyDelete}
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            if (!busyDelete) setDeleteTarget(null);
          }}
        />
      )}
    </section>
  );
}
