'use client';

import { useRef, useState } from 'react';
import { egp } from '@/lib/money';
import type { AdminProduct } from '@/lib/admin-types';
import AdminProductCard from './AdminProductCard';

type AdminOrder = {
  id: string;
  number: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  total: number;
  customerName: string;
  phone: string;
  city: string;
  address: string;
  createdAt: string;
  items: { id: number; name: string; size: string; qty: number }[];
};

const STATUSES = ['AWAITING_PAYMENT', 'PLACED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

export default function AdminPanel({
  orders: initialOrders,
  products: initialProducts,
}: {
  orders: AdminOrder[];
  products: AdminProduct[];
}) {
  const [orders, setOrders] = useState(initialOrders);
  const [products, setProducts] = useState(initialProducts);
  const [tab, setTab] = useState<'products' | 'orders'>('products');
  const [note, setNote] = useState('');
  const toastTimer = useRef<number | null>(null);

  function flash(msg: string) {
    setNote(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNote(''), 2200);
  }

  async function setStatus(id: string, status: string) {
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    if (!res.ok) {
      flash('تعذّر تحديث حالة الطلب');
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
    flash('تم تحديث حالة الطلب');
  }

  async function setPaymentStatus(id: string, paymentStatus: 'PAID' | 'UNPAID') {
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, paymentStatus }),
    });
    if (!res.ok) {
      flash('تعذّر تحديث حالة الدفع');
      return;
    }
    const data = await res.json();
    setOrders((prev) =>
      prev.map((o) =>
        o.id === id ? { ...o, paymentStatus: data.paymentStatus || paymentStatus, status: data.status || o.status } : o
      )
    );
    flash(paymentStatus === 'PAID' ? 'تم تأكيد الدفع' : 'تم إلغاء تأكيد الدفع');
  }

  async function logout() {
    await fetch('/api/admin/login', { method: 'DELETE' });
    window.location.reload();
  }

  return (
    <div className="st-admin">
      <div className="st-head">
        <div>
          <div className="st-kicker">SNAKE / ADMIN</div>
          <h1 className="st-h2" style={{ marginBottom: 0 }}>
            لوحة التحكم
          </h1>
        </div>
        <button className="st-btn st-btn--ghost st-btn--sm" type="button" onClick={logout}>
          تسجيل الخروج
        </button>
      </div>

      <div className="ap-tabs" role="tablist" aria-label="أقسام لوحة التحكم">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'products'}
          aria-pressed={tab === 'products'}
          onClick={() => setTab('products')}
        >
          المنتجات <span>{products.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'orders'}
          aria-pressed={tab === 'orders'}
          onClick={() => setTab('orders')}
        >
          الطلبات <span>{orders.length}</span>
        </button>
      </div>

      {tab === 'products' ? (
        <section>
          <div className="ap-banner">
            أي تعديل تحفظه هنا يُحدّث الموقع مباشرة دون الحاجة إلى إعادة نشر. السعر 0 يعني ظهور «السعر قريبًا»
            وإيقاف الشراء مؤقتًا حتى تحدده.
          </div>
          <div className="ap-list">
            {products.map((p) => (
              <AdminProductCard
                key={p.id}
                product={p}
                onFlash={flash}
                onSaved={(next) =>
                  setProducts((prev) => prev.map((item) => (item.id === next.id ? next : item)))
                }
              />
            ))}
          </div>
        </section>
      ) : (
        <section>
          <div className="st-head">
            <h2 className="st-h2">الطلبات</h2>
            <span className="st-count">{String(orders.length).padStart(2, '0')} ORDERS</span>
          </div>
          {orders.length === 0 ? (
            <div className="st-empty">لا توجد طلبات حتى الآن.</div>
          ) : (
            <div className="st-table-wrap">
              <table className="st-table">
                <thead>
                  <tr>
                    <th>ORDER</th>
                    <th>DATE</th>
                    <th>CUSTOMER</th>
                    <th>ITEMS</th>
                    <th>TOTAL</th>
                    <th>PAY</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td data-label="ORDER">
                        <a href={`/order/${o.id}`} style={{ color: 'var(--bone)' }} dir="ltr">
                          {o.number}
                        </a>
                      </td>
                      <td className="st-muted" dir="ltr" data-label="DATE" style={{ whiteSpace: 'nowrap' }}>
                        {new Date(o.createdAt).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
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
                        <div className="st-muted">{o.paymentStatus}</div>
                        {o.paymentMethod === 'INSTAPAY' && o.paymentStatus !== 'PAID' && (
                          <button
                            className="st-btn st-btn--sm"
                            type="button"
                            onClick={() => setPaymentStatus(o.id, 'PAID')}
                            style={{ marginTop: 6 }}
                          >
                            تأكيد الدفع
                          </button>
                        )}
                        {o.paymentMethod === 'INSTAPAY' && o.paymentStatus === 'PAID' && (
                          <button
                            className="st-btn st-btn--ghost st-btn--sm"
                            type="button"
                            onClick={() => setPaymentStatus(o.id, 'UNPAID')}
                            style={{ marginTop: 6 }}
                          >
                            إلغاء التأكيد
                          </button>
                        )}
                      </td>
                      <td data-label="STATUS">
                        <select value={o.status} onChange={(e) => setStatus(o.id, e.target.value)}>
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {note && (
        <div className="st-toast" role="status">
          <span className="show">{note}</span>
        </div>
      )}
    </div>
  );
}
