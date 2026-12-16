'use client';

import { useMemo, useRef, useState } from 'react';
import type { AdminOrder, AdminProduct, AdminSubscriber } from '@/lib/admin-types';
import { buildCustomers } from '@/lib/admin-crm';
import AdminOverview, { type AdminTab } from './AdminOverview';
import AdminOrders from './AdminOrders';
import AdminProducts from './AdminProducts';
import AdminCustomers from './AdminCustomers';
import AdminNewsletter from './AdminNewsletter';

export default function AdminPanel({
  orders: initialOrders,
  products: initialProducts,
  subscribers,
}: {
  orders: AdminOrder[];
  products: AdminProduct[];
  subscribers: AdminSubscriber[];
}) {
  const [orders, setOrders] = useState(initialOrders);
  const [products, setProducts] = useState(initialProducts);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [note, setNote] = useState('');
  const [focusPhone, setFocusPhone] = useState<{ value: string; key: number } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const customers = useMemo(() => buildCustomers(orders), [orders]);
  const activeProducts = products.filter((p) => p.active).length;

  function flash(msg: string) {
    setNote(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNote(''), 2600);
  }

  async function logout() {
    await fetch('/api/admin/login', { method: 'DELETE' });
    window.location.reload();
  }

  function showCustomerOrders(phone: string) {
    setFocusPhone({ value: phone, key: Date.now() });
    setTab('orders');
  }

  const tabs: { key: AdminTab; label: string; count?: number }[] = [
    { key: 'overview', label: 'نظرة عامة' },
    { key: 'orders', label: 'الطلبات', count: orders.length },
    { key: 'products', label: 'المنتجات', count: activeProducts },
    { key: 'customers', label: 'العملاء', count: customers.length },
    { key: 'newsletter', label: 'النشرة البريدية', count: subscribers.length },
  ];

  return (
    <div className="st-admin">
      <div className="st-head ap-admin-head">
        <div>
          <div className="st-kicker">SNAKE / ADMIN</div>
          <h1 className="st-h2" style={{ marginBottom: 8 }}>
            لوحة التحكم
          </h1>
          <p className="ap-sub">إدارة الطلبات، العملاء، المنتجات والمخزون — كل التعديلات تُنشر مباشرة.</p>
        </div>
        <div className="ap-top-actions">
          <button
            className="st-btn st-btn--ghost st-btn--sm ap-refresh"
            type="button"
            onClick={() => window.location.reload()}
          >
            تحديث البيانات
          </button>
          <a className="st-btn st-btn--ghost st-btn--sm" href="/" target="_blank" rel="noreferrer">
            عرض المتجر ↗
          </a>
          <button className="st-btn st-btn--ghost st-btn--sm" type="button" onClick={logout}>
            تسجيل الخروج
          </button>
        </div>
      </div>

      <div className="ap-tabs" role="tablist" aria-label="أقسام لوحة التحكم">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            aria-pressed={tab === item.key}
            className={`ap-tab ap-tab-${item.key}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
            {item.count !== undefined && <span>{item.count}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <AdminOverview orders={orders} products={products} subscribers={subscribers} onTab={setTab} />
      )}

      {tab === 'orders' && (
        <AdminOrders
          orders={orders}
          focusPhone={focusPhone}
          knownImages={products.flatMap((p) => p.images)}
          onFlash={flash}
          onUpdated={(id, patch) =>
            setOrders((prev) => prev.map((order) => (order.id === id ? { ...order, ...patch } : order)))
          }
          onDeleted={(id) => setOrders((prev) => prev.filter((order) => order.id !== id))}
        />
      )}

      {tab === 'products' && (
        <AdminProducts
          products={products}
          onFlash={flash}
          onSaved={(next) =>
            setProducts((prev) =>
              prev.some((item) => item.id === next.id)
                ? prev.map((item) => (item.id === next.id ? next : item))
                : [...prev, next],
            )
          }
          onArchived={(next) =>
            setProducts((prev) => prev.map((item) => (item.id === next.id ? next : item)))
          }
          onDeleted={(id) => setProducts((prev) => prev.filter((item) => item.id !== id))}
        />
      )}

      {tab === 'customers' && (
        <AdminCustomers orders={orders} onShowOrders={showCustomerOrders} onFlash={flash} />
      )}

      {tab === 'newsletter' && <AdminNewsletter subscribers={subscribers} onFlash={flash} />}

      {note && (
        <div className="st-toast" role="status">
          <span className="show">{note}</span>
        </div>
      )}
    </div>
  );
}
