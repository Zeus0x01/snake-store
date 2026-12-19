'use client';

import Link from 'next/link';
import { useState } from 'react';
import { adminFetch, useAdminToast, egp, fmtDate, fmtDateTime, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, statusBadgeClass, paymentBadgeClass } from '@/components/admin/AdminUI';

type CustomerDetail = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  createdAt: string;
  orders: {
    id: string;
    number: string;
    status: string;
    paymentStatus: string;
    total: number;
    createdAt: string;
    items: { id: number; name: string; size: string; qty: number }[];
  }[];
  notes: { id: string; body: string; createdAt: string; admin: { name: string } | null }[];
  redemptions: { id: string; amount: number; createdAt: string; discount: { code: string } }[];
};

export default function CustomerDetailClient({ initial, canEdit }: { initial: CustomerDetail; canEdit: boolean }) {
  const toast = useAdminToast();
  const [customer, setCustomer] = useState(initial);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: initial.name, email: initial.email || '', city: initial.city || '' });

  const valid = customer.orders.filter((o) => o.status !== 'CANCELLED');
  const totalSpent = valid.reduce((s, o) => s + o.total, 0);
  const paidSpent = valid.filter((o) => o.paymentStatus === 'PAID').reduce((s, o) => s + o.total, 0);
  const avg = valid.length ? Math.round(totalSpent / valid.length) : 0;
  const waPhone = customer.phone.replace(/\D/g, '').replace(/^0/, '20');

  async function reload() {
    const res = await adminFetch<{ customer?: CustomerDetail }>(`/api/admin/customers/${customer.id}`);
    if (res.ok && res.data.customer) setCustomer(res.data.customer);
  }

  async function addNote() {
    if (!note.trim()) {
      toast('اكتب الملاحظة أولًا', true);
      return;
    }
    setBusy(true);
    const res = await adminFetch(`/api/admin/customers/${customer.id}`, { method: 'PATCH', json: { note: note.trim() } });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إضافة الملاحظة', true);
      return;
    }
    setNote('');
    toast('تمت إضافة الملاحظة');
    void reload();
  }

  async function saveInfo() {
    setBusy(true);
    const res = await adminFetch(`/api/admin/customers/${customer.id}`, {
      method: 'PATCH',
      json: { name: form.name, email: form.email, city: form.city },
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث البيانات', true);
      return;
    }
    toast('تم تحديث بيانات العميل');
    setEditing(false);
    void reload();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <div className="ad-row" style={{ marginBottom: 6 }}>
            <Link href="/admin/customers" className="ad-btn ad-btn--sm">→ العملاء</Link>
          </div>
          <h1>{customer.name}</h1>
          <p>عميل منذ {fmtDate(customer.createdAt)} · آخر طلب {customer.lastOrderAt ? fmtDate(customer.lastOrderAt) : '—'}</p>
        </div>
        <div className="ad-actions">
          <a className="ad-btn" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحبًا ${customer.name}، من فريق SNAKE`)}` } target="_blank" rel="noreferrer">واتساب</a>
          <a className="ad-btn" href={`tel:${customer.phone}`}>اتصال</a>
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat">
          <span className="ad-stat-label">عدد الطلبات</span>
          <span className="ad-stat-value">{customer.orders.length}</span>
          <span className="ad-stat-sub">{valid.length} طلب غير ملغي</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي الإنفاق</span>
          <span className="ad-stat-value">{egp(totalSpent)}</span>
          <span className="ad-stat-sub">قبل/بعد الشحن والخصم</span>
        </div>
        <div className="ad-stat ad-stat--green">
          <span className="ad-stat-label">المحصّل فعليًا</span>
          <span className="ad-stat-value">{egp(paidSpent)}</span>
          <span className="ad-stat-sub">طلبات حالتها مدفوع</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">متوسط الطلب</span>
          <span className="ad-stat-value">{egp(avg)}</span>
          <span className="ad-stat-sub">إجمالي الإنفاق ÷ الطلبات</span>
        </div>
      </div>

      <div className="ad-split">
        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <h2>طلبات العميل</h2>
              <span className="ad-muted">{customer.orders.length} طلب</span>
            </div>
            <div className="ad-card-body ad-card-body--flush">
              {customer.orders.length === 0 ? (
                <div className="ad-empty">لا توجد طلبات لهذا العميل.</div>
              ) : (
                <div className="ad-table-wrap">
                  <table className="ad-table">
                    <thead>
                      <tr>
                        <th>الطلب</th>
                        <th>التاريخ</th>
                        <th>القطع</th>
                        <th>الإجمالي</th>
                        <th>الدفع</th>
                        <th>الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customer.orders.map((o) => (
                        <tr key={o.id}>
                          <td><Link href={`/admin/orders/${o.id}`} className="ad-code ad-strong">{o.number}</Link></td>
                          <td className="ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(o.createdAt)}</td>
                          <td className="ad-small ad-muted" style={{ maxWidth: 230 }}>{o.items.map((i) => `${i.name} (${i.size})×${i.qty}`).join('، ')}</td>
                          <td className="ad-num ad-strong">{egp(o.total)}</td>
                          <td><span className={`ad-badge ${paymentBadgeClass(o.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus}</span></td>
                          <td><span className={`ad-badge ${statusBadgeClass(o.status)}`}>{ORDER_STATUS_LABELS[o.status] || o.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="ad-card">
            <div className="ad-card-head"><h2>استخدام الكوبونات</h2></div>
            <div className="ad-card-body ad-card-body--flush">
              {customer.redemptions.length === 0 ? (
                <div className="ad-empty">لم يستخدم العميل أي كوبون.</div>
              ) : (
                <div className="ad-list">
                  {customer.redemptions.map((r) => (
                    <div className="ad-list-item" key={r.id}>
                      <div className="ad-list-main"><b>{r.discount.code}</b><p>{fmtDateTime(r.createdAt)}</p></div>
                      <div className="ad-list-side"><b>− {egp(r.amount)}</b></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <h2>بيانات التواصل</h2>
              {canEdit && !editing && <button type="button" className="ad-btn ad-btn--sm" onClick={() => setEditing(true)}>تعديل</button>}
            </div>
            <div className="ad-card-body">
              {editing ? (
                <div className="ad-stack">
                  <label className="ad-field"><span>الاسم</span><input className="ad-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                  <label className="ad-field"><span>البريد الإلكتروني</span><input className="ad-input ad-input-ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
                  <label className="ad-field"><span>المحافظة / المدينة</span><input className="ad-input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
                  <div className="ad-row">
                    <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={saveInfo} disabled={busy}>حفظ</button>
                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => setEditing(false)} disabled={busy}>إلغاء</button>
                  </div>
                </div>
              ) : (
                <dl className="ad-kv">
                  <dt>الهاتف</dt><dd className="ad-input-ltr">{customer.phone}</dd>
                  <dt>البريد</dt><dd className="ad-input-ltr">{customer.email || '—'}</dd>
                  <dt>المدينة</dt><dd>{customer.city || '—'}</dd>
                  <dt>أول طلب</dt><dd>{customer.firstOrderAt ? fmtDate(customer.firstOrderAt) : '—'}</dd>
                </dl>
              )}
            </div>
          </div>

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head"><h2>ملاحظات داخلية</h2></div>
              <div className="ad-card-body ad-stack">
                <textarea className="ad-textarea" style={{ minHeight: 70 }} placeholder="ملاحظة عن العميل (لا تظهر له)…" value={note} onChange={(e) => setNote(e.target.value)} />
                <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={addNote} disabled={busy || !note.trim()}>
                  {busy ? 'جاري الحفظ…' : 'إضافة الملاحظة'}
                </button>
                {customer.notes.length === 0 ? (
                  <div className="ad-muted">لا توجد ملاحظات بعد.</div>
                ) : (
                  <div className="ad-list">
                    {customer.notes.map((n) => (
                      <div className="ad-list-item" key={n.id} style={{ padding: '9px 0' }}>
                        <div className="ad-list-main">
                          <p style={{ color: 'var(--ad-ink-2)' }}>{n.body}</p>
                          <span className="ad-small ad-muted">{n.admin?.name || 'الإدارة'} · {fmtDateTime(n.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
