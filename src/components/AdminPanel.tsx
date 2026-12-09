'use client';

import { useState } from 'react';
import { egp } from '@/lib/money';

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

type AdminProduct = {
  id: string;
  slug: string;
  name: string;
  sizes: { size: string; stock: number }[];
};

const STATUSES = ['PLACED', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

export default function AdminPanel({
  orders: initialOrders,
  products: initialProducts,
}: {
  orders: AdminOrder[];
  products: AdminProduct[];
}) {
  const [orders, setOrders] = useState(initialOrders);
  const [products, setProducts] = useState(initialProducts);
  const [note, setNote] = useState('');

  function flash(msg: string) {
    setNote(msg);
    window.setTimeout(() => setNote(''), 1600);
  }

  async function setStatus(id: string, status: string) {
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    if (!res.ok) {
      flash('فشل تحديث الطلب');
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
    flash('اتحدث');
  }

  async function saveStock(productId: string, size: string, stock: number) {
    const res = await fetch('/api/admin/stock', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ productId, size, stock }),
    });
    if (!res.ok) {
      flash('فشل تحديث المخزون');
      return;
    }
    const data = await res.json();
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? { ...p, sizes: p.sizes.map((s) => (s.size === size ? { ...s, stock: data.stock } : s)) }
          : p
      )
    );
    flash('المخزون اتحدث');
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
          خروج
        </button>
      </div>

      <div className="st-admin-grid">
        <section>
          <div className="st-head">
            <h2 className="st-h2">الطلبات</h2>
            <span className="st-count">{String(orders.length).padStart(2, '0')} ORDERS</span>
          </div>
          {orders.length === 0 ? (
            <div className="st-empty">مفيش طلبات لسه.</div>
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

        <section>
          <div className="st-head">
            <h2 className="st-h2">المخزون</h2>
            <span className="st-count">LIVE</span>
          </div>
          <div className="st-stock-grid">
            {products.map((p) => (
              <div className="st-stock" key={p.id}>
                <div className="st-stock-name">
                  <span>{p.name}</span>
                  <a className="st-link" href={`/product/${p.slug}`} style={{ border: 0 }}>
                    ↗
                  </a>
                </div>
                {p.sizes.map((s) => (
                  <label className="st-stock-row" key={s.size}>
                    <span>{s.size}</span>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      defaultValue={s.stock}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v !== s.stock) saveStock(p.id, s.size, v);
                      }}
                    />
                  </label>
                ))}
              </div>
            ))}
          </div>
        </section>
      </div>

      {note && (
        <div className="st-toast" role="status">
          <span className="show">{note}</span>
        </div>
      )}
    </div>
  );
}
