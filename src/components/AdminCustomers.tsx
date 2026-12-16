'use client';

import { useMemo, useState } from 'react';
import { egp } from '@/lib/money';
import type { AdminOrder } from '@/lib/admin-types';
import { buildCustomers } from '@/lib/admin-crm';
import { formatShortDate } from '@/lib/admin-labels';
import { downloadCsv, exportDateStamp } from '@/lib/csv';

export default function AdminCustomers({
  orders,
  onShowOrders,
  onFlash,
}: {
  orders: AdminOrder[];
  onShowOrders: (phone: string) => void;
  onFlash: (message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const customers = useMemo(() => buildCustomers(orders), [orders]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      [c.name, c.phone, c.city, c.email].join(' ').toLowerCase().includes(q),
    );
  }, [customers, query]);

  const repeatCount = customers.filter((c) => c.ordersCount > 1).length;
  const totalSpent = customers.reduce((sum, c) => sum + c.totalSpent, 0);

  function exportCsv() {
    const rows: (string | number)[][] = [
      ['Customer', 'Phone', 'Email', 'City', 'Orders', 'Items', 'Total Spent EGP', 'Paid EGP', 'Last Order', 'Last Order Date'],
      ...filtered.map((c) => [
        c.name,
        c.phone,
        c.email,
        c.city,
        c.ordersCount,
        c.itemsCount,
        c.totalSpent,
        c.paidTotal,
        c.lastOrderNumber,
        formatShortDate(c.lastOrderAt),
      ]),
    ];
    downloadCsv(`snake-customers-${exportDateStamp()}.csv`, rows);
    onFlash(`تم تصدير ${filtered.length} عميل`);
  }

  return (
    <section className="ap-customers">
      <div className="ap-mini-stats">
        <div className="ap-mini-stat">
          <span>إجمالي العملاء</span>
          <b>{customers.length}</b>
        </div>
        <div className="ap-mini-stat">
          <span>عملاء متكررون</span>
          <b>{repeatCount}</b>
        </div>
        <div className="ap-mini-stat">
          <span>إجمالي إنفاق العملاء</span>
          <b>{egp(totalSpent)}</b>
        </div>
      </div>

      <div className="ap-toolbar">
        <div className="ap-toolbar-group ap-toolbar-search">
          <label htmlFor="ap-customer-search" className="ap-sr-only">
            بحث في العملاء
          </label>
          <input
            id="ap-customer-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث بالاسم، الهاتف، المدينة..."
          />
        </div>
        <div className="ap-toolbar-actions">
          <button type="button" className="st-btn st-btn--sm ap-export-customers" onClick={exportCsv}>
            تصدير CSV
          </button>
        </div>
      </div>

      <div className="ap-result-count">
        عرض <b>{filtered.length}</b> من أصل <b>{customers.length}</b> عميل
      </div>

      {filtered.length === 0 ? (
        <div className="st-empty">
          {customers.length === 0 ? 'لا يوجد عملاء بعد — سيظهرون تلقائيًا بعد أول طلب.' : 'لا يوجد عملاء مطابقون للبحث.'}
        </div>
      ) : (
        <div className="st-table-wrap">
          <table className="st-table ap-customers-table">
            <thead>
              <tr>
                <th>CUSTOMER</th>
                <th>PHONE</th>
                <th>CITY</th>
                <th>ORDERS</th>
                <th>TOTAL SPENT</th>
                <th>LAST ORDER</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.key} className="ap-customer-row" data-phone={c.phone}>
                  <td data-label="CUSTOMER">
                    <b>{c.name}</b>
                    {c.email && (
                      <div className="st-muted" dir="ltr">
                        {c.email}
                      </div>
                    )}
                  </td>
                  <td dir="ltr" data-label="PHONE">
                    {c.phone}
                  </td>
                  <td data-label="CITY">{c.city}</td>
                  <td data-label="ORDERS">
                    {c.ordersCount}
                    <div className="st-muted">{c.itemsCount} قطعة</div>
                  </td>
                  <td className="st-price" data-label="TOTAL SPENT">
                    {egp(c.totalSpent)}
                    <div className="st-muted">مدفوع: {egp(c.paidTotal)}</div>
                  </td>
                  <td className="st-muted" data-label="LAST ORDER">
                    <div dir="ltr">{c.lastOrderNumber}</div>
                    <div dir="ltr">{formatShortDate(c.lastOrderAt)}</div>
                  </td>
                  <td data-label="ACTIONS">
                    <button
                      type="button"
                      className="st-btn st-btn--ghost st-btn--sm ap-show-customer-orders"
                      onClick={() => onShowOrders(c.phone)}
                    >
                      عرض الطلبات
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
