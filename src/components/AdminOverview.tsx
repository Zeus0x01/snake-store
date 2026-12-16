'use client';

import { useMemo } from 'react';
import { egp } from '@/lib/money';
import type { AdminOrder, AdminProduct, AdminSubscriber } from '@/lib/admin-types';
import { buildCustomers, orderStats } from '@/lib/admin-crm';
import { formatShortDate, paymentStatusLabel, statusLabel } from '@/lib/admin-labels';

export type AdminTab = 'overview' | 'orders' | 'products' | 'customers' | 'newsletter';

export default function AdminOverview({
  orders,
  products,
  subscribers,
  onTab,
}: {
  orders: AdminOrder[];
  products: AdminProduct[];
  subscribers: AdminSubscriber[];
  onTab: (tab: AdminTab) => void;
}) {
  const stats = useMemo(() => orderStats(orders), [orders]);
  const customers = useMemo(() => buildCustomers(orders), [orders]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const order of orders) {
      if (order.status === 'CANCELLED') continue;
      for (const item of order.items) {
        const current = map.get(item.productId) || { name: item.name, qty: 0, revenue: 0 };
        current.name = item.name;
        current.qty += item.qty;
        current.revenue += item.price * item.qty;
        map.set(item.productId, current);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .slice(0, 5);
  }, [orders]);

  const lowStock = useMemo(() => {
    const rows: { productId: string; name: string; size: string; stock: number }[] = [];
    for (const product of products) {
      if (!product.active) continue;
      for (const size of product.sizes) {
        if (size.stock <= 3) {
          rows.push({ productId: product.id, name: product.name, size: size.size, stock: size.stock });
        }
      }
    }
    return rows.sort((a, b) => a.stock - b.stock).slice(0, 8);
  }, [products]);

  const activeProducts = products.filter((p) => p.active).length;
  const recentOrders = orders.slice(0, 6);

  return (
    <section className="ap-overview">
      <div className="ap-kpis">
        <div className="ap-kpi">
          <span>إجمالي الطلبات</span>
          <b>{stats.totalOrders}</b>
          <small>{stats.activeOrders} طلب نشط</small>
        </div>
        <div className="ap-kpi">
          <span>إجمالي المبيعات</span>
          <b>{egp(stats.totalRevenue)}</b>
          <small>مدفوع: {egp(stats.paidRevenue)}</small>
        </div>
        <div className="ap-kpi">
          <span>بانتظار تأكيد الدفع</span>
          <b>{stats.pendingPayments}</b>
          <small>متبقي: {egp(stats.outstandingRevenue)}</small>
        </div>
        <div className="ap-kpi">
          <span>متوسط قيمة الطلب</span>
          <b>{egp(stats.avgOrder)}</b>
          <small>{activeProducts} منتجات منشورة</small>
        </div>
      </div>

      <div className="ap-overview-actions">
        <button type="button" className="st-btn st-btn--sm ap-link-orders" onClick={() => onTab('orders')}>
          إدارة الطلبات
        </button>
        <button type="button" className="st-btn st-btn--ghost st-btn--sm ap-link-products" onClick={() => onTab('products')}>
          إدارة المنتجات
        </button>
        <button type="button" className="st-btn st-btn--ghost st-btn--sm ap-link-customers" onClick={() => onTab('customers')}>
          العملاء ({customers.length})
        </button>
        <button type="button" className="st-btn st-btn--ghost st-btn--sm ap-link-newsletter" onClick={() => onTab('newsletter')}>
          النشرة البريدية ({subscribers.length})
        </button>
      </div>

      <div className="ap-overview-grid">
        <div className="ap-panel">
          <div className="ap-panel-head">
            <div>
              <span className="ap-kicker">RECENT ORDERS</span>
              <h2>أحدث الطلبات</h2>
            </div>
            <button type="button" className="ap-mini-btn" onClick={() => onTab('orders')}>
              كل الطلبات ←
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <div className="st-empty">لا توجد طلبات حتى الآن.</div>
          ) : (
            <div className="ap-recent-list">
              {recentOrders.map((o) => (
                <div className="ap-recent-row" key={o.id}>
                  <div>
                    <b dir="ltr">{o.number}</b>
                    <span>
                      {o.customerName} · {formatShortDate(o.createdAt)}
                    </span>
                  </div>
                  <div className="ap-recent-meta">
                    <span className={`ap-status-badge is-${o.status.toLowerCase()}`}>{statusLabel(o.status)}</span>
                    <b>{egp(o.total)}</b>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="ap-overview-side">
          <div className="ap-panel">
            <div className="ap-panel-head">
              <div>
                <span className="ap-kicker">BEST SELLERS</span>
                <h2>الأكثر مبيعًا</h2>
              </div>
            </div>
            {topProducts.length === 0 ? (
              <div className="ap-panel-empty">ستظهر المنتجات الأكثر مبيعًا بعد أول طلب.</div>
            ) : (
              <ol className="ap-rank-list">
                {topProducts.map((p, i) => (
                  <li key={`${p.name}-${i}`}>
                    <span className="ap-rank-num">{String(i + 1).padStart(2, '0')}</span>
                    <div className="ap-rank-main">
                      <b>{p.name}</b>
                      <span>{p.qty} قطعة مباعة</span>
                    </div>
                    <b>{egp(p.revenue)}</b>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="ap-panel">
            <div className="ap-panel-head">
              <div>
                <span className="ap-kicker">INVENTORY</span>
                <h2>تنبيهات المخزون</h2>
              </div>
              <button type="button" className="ap-mini-btn" onClick={() => onTab('products')}>
                المنتجات ←
              </button>
            </div>
            {lowStock.length === 0 ? (
              <div className="ap-panel-empty">المخزون بحالة جيدة — لا توجد مقاسات منخفضة.</div>
            ) : (
              <div className="ap-stock-list">
                {lowStock.map((row) => (
                  <div className="ap-stock-row" key={`${row.productId}-${row.size}`}>
                    <div>
                      <b>{row.name}</b>
                      <span>مقاس {row.size}</span>
                    </div>
                    <span className={row.stock === 0 ? 'ap-stock-badge is-out' : 'ap-stock-badge is-low'}>
                      {row.stock === 0 ? 'نفد المخزون' : `متبقي ${row.stock}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="ap-overview-foot">
        <span>
          <b>{customers.length}</b> عميل · <b>{subscribers.length}</b> مشترك في النشرة ·{' '}
          <b>{stats.pendingPayments}</b> طلب بانتظار الدفع
        </span>
        <span>
          آخر تحديث للبيانات:{' '}
          {recentOrders[0] ? formatShortDate(recentOrders[0].createdAt) : '—'}
        </span>
      </div>
    </section>
  );
}
