'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  adminFetch,
  useAdminToast,
  egp,
  fmtDate,
  fmtDateTime,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  statusBadgeClass,
  paymentBadgeClass,
} from '@/components/admin/AdminUI';
import { MAX_CUSTOMER_TAGS, MAX_TAG_LENGTH } from '@/lib/customers';

type CustomerRisk = { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH'; factors: string[] };
type AbandonedCartItem = { productId?: string; name?: string; size?: string; qty?: number; price?: number; color?: string };
type AbandonedCart = {
  id: string;
  token: string;
  status: string;
  items: unknown;
  subtotal: number;
  phone?: string | null;
  email?: string | null;
  lastActivityAt: string;
  recoveredOrderId?: string | null;
};
type CustomerDetail = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  createdAt: string;
  tags: string[];
  customTags?: string[];
  allTags?: string[];
  vipOverride?: boolean | null;
  vip?: boolean;
  isVip?: boolean;
  isReturning?: boolean;
  isNew?: boolean;
  atRisk?: boolean;
  lifetimeValue?: number;
  totalSpent?: number;
  paidSpent?: number;
  segments?: { isVip: boolean; isReturning: boolean; isNew: boolean; atRisk: boolean; tags: string[] };
  metrics?: {
    ordersCount: number;
    nonCancelledOrders: number;
    cancelledOrders: number;
    returnedOrders: number;
    refundedOrders: number;
    unpaidOrders: number;
    paidSpent: number;
    netSpent: number;
    lifetimeValue: number;
    averageOrderValue: number;
  };
  risk?: CustomerRisk;
  stats?: {
    ordersCount: number;
    validOrders: number;
    totalSpent: number;
    paidSpent: number;
    avgOrderValue: number;
    lifetimeValue?: number;
    lastOrderAt?: string | null;
  };
  orders: {
    id: string;
    number: string;
    status: string;
    paymentStatus: string;
    total: number;
    createdAt: string;
    items: { id: number; name: string; size: string; qty: number }[];
    refunds?: { amount: string | number }[];
  }[];
  notes: { id: string; body: string; createdAt: string; admin: { name: string } | null }[];
  redemptions: { id: string; amount: number; createdAt: string; discount: { code: string } }[];
  abandonedCarts?: AbandonedCart[];
};

const RISK_LABELS: Record<string, string> = { LOW: 'منخفض', MEDIUM: 'متوسط', HIGH: 'مرتفع' };
const RISK_BADGE: Record<string, string> = { LOW: 'ad-badge--green', MEDIUM: 'ad-badge--amber', HIGH: 'ad-badge--red' };
const CART_STATUS: Record<string, string> = {
  OPEN: 'مفتوحة',
  CONTACTED: 'تم التواصل',
  ABANDONED: 'متروكة',
  CLEARED: 'مغلقة',
  RECOVERED: 'تم استردادها',
};

function parseCartItems(cart: AbandonedCart): AbandonedCartItem[] {
  return Array.isArray(cart.items) ? (cart.items as AbandonedCartItem[]) : [];
}

export default function CustomerDetailClient({ initial, canEdit }: { initial: CustomerDetail; canEdit: boolean }) {
  const toast = useAdminToast();
  const router = useRouter();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [customer, setCustomer] = useState(initial);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: initial.name, email: initial.email || '', city: initial.city || '' });
  const [tags, setTags] = useState<string[]>(initial.customTags ?? initial.tags ?? []);
  const [tagInput, setTagInput] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');

  const reload = useCallback(async () => {
    const res = await adminFetch<{ customer?: CustomerDetail }>(`/api/admin/customers/${initial.id}`);
    if (res.ok && res.data.customer) {
      setCustomer(res.data.customer);
      setTags(res.data.customer.customTags ?? res.data.customer.tags ?? []);
    }
  }, [initial.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const valid = customer.orders.filter((o) => o.status !== 'CANCELLED');
  const refundedTotal = customer.orders.reduce(
    (sum, o) => sum + (o.refunds || []).reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0),
    0,
  );
  const totalSpent = customer.metrics?.netSpent ?? customer.stats?.totalSpent ?? valid.reduce((s, o) => s + o.total, 0) - refundedTotal;
  const paidSpent =
    customer.metrics?.paidSpent ??
    customer.stats?.paidSpent ??
    valid.filter((o) => o.paymentStatus === 'PAID').reduce((s, o) => s + o.total, 0);
  const lifetimeValue = customer.lifetimeValue ?? customer.metrics?.lifetimeValue ?? customer.stats?.lifetimeValue ?? paidSpent;
  const avg = customer.metrics?.averageOrderValue ?? customer.stats?.avgOrderValue ?? (valid.length ? Math.round(totalSpent / valid.length) : 0);
  const waPhone = customer.phone.replace(/\D/g, '').replace(/^0/, '20');
  const displayTags = customer.segments?.tags ?? customer.allTags ?? tags;
  const carts = customer.abandonedCarts || [];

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

  async function saveNote(noteId: string) {
    if (!editNoteText.trim()) {
      toast('الملاحظة فارغة', true);
      return;
    }
    setBusy(true);
    const res = await adminFetch(`/api/admin/customers/${customer.id}`, {
      method: 'PATCH',
      json: { updateNote: { id: noteId, body: editNoteText.trim() } },
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تعديل الملاحظة', true);
      return;
    }
    setEditingNoteId(null);
    setEditNoteText('');
    toast('تم تعديل الملاحظة');
    void reload();
  }

  async function deleteNote(noteId: string) {
    if (!window.confirm('حذف هذه الملاحظة نهائيًا؟')) return;
    setBusy(true);
    const res = await adminFetch(`/api/admin/customers/${customer.id}`, {
      method: 'PATCH',
      json: { deleteNoteId: noteId },
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف الملاحظة', true);
      return;
    }
    toast('تم حذف الملاحظة');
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

  async function saveTags(next: string[]) {
    setBusy(true);
    const res = await adminFetch(`/api/admin/customers/${customer.id}`, {
      method: 'PATCH',
      json: { tags: next },
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ الوسوم', true);
      return;
    }
    setTags(next);
    toast('تم حفظ وسوم العميل');
    void reload();
  }

  function addTag() {
    const value = tagInput.trim();
    if (!value) return;
    if (value.length > MAX_TAG_LENGTH) {
      toast(`الوسم أطول من ${MAX_TAG_LENGTH} حرف`, true);
      return;
    }
    if (tags.some((t) => t.toLowerCase() === value.toLowerCase())) {
      setTagInput('');
      return;
    }
    if (tags.length >= MAX_CUSTOMER_TAGS) {
      toast(`الحد الأقصى ${MAX_CUSTOMER_TAGS} وسم للعميل`, true);
      return;
    }
    const next = [...tags, value];
    setTags(next);
    setTagInput('');
    void saveTags(next);
  }

  function removeTag(tag: string) {
    const next = tags.filter((t) => t !== tag);
    setTags(next);
    void saveTags(next);
  }

  async function deleteCustomer() {
    if (!canEdit || deleteBusy) return;
    const ok = window.confirm(`حذف العميل «${customer.name}» نهائيًا؟\nستُحذف ملاحظاته وبياناته الشخصية. طلباته تبقى محفوظة في الطلبات.`);
    if (!ok) return;
    setDeleteBusy(true);
    const res = await adminFetch<{ error?: string }>(`/api/admin/customers/${customer.id}`, { method: 'DELETE' });
    setDeleteBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف العميل', true);
      return;
    }
    toast('تم حذف العميل');
    router.push('/admin/customers');
    router.refresh();
  }

  async function setVipOverride(value: boolean | null) {
    setBusy(true);
    const res = await adminFetch(`/api/admin/customers/${customer.id}`, {
      method: 'PATCH',
      json: { vipOverride: value },
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث حالة VIP', true);
      return;
    }
    toast('تم تحديث حالة VIP');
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
          <div style={{ marginTop: 6, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {customer.vip && <span className="ad-badge ad-badge--amber">VIP</span>}
            {customer.isReturning && <span className="ad-badge ad-badge--green">عميل متكرر</span>}
            {customer.isNew && <span className="ad-badge ad-badge--blue">جديد</span>}
            {customer.atRisk && <span className="ad-badge ad-badge--muted">غير نشط +45 يوم</span>}
            {customer.risk && (
              <span className={`ad-badge ${RISK_BADGE[customer.risk.level] || 'ad-badge--muted'}`} title={(customer.risk.factors || []).join(' · ')}>
                مخاطر: {RISK_LABELS[customer.risk.level] || customer.risk.level} ({customer.risk.score})
              </span>
            )}
          </div>
        </div>
        <div className="ad-actions">
          <a className="ad-btn" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحبًا ${customer.name}، من فريق SNAKE`)}`} target="_blank" rel="noreferrer">واتساب</a>
          <a className="ad-btn" href={`tel:${customer.phone}`}>اتصال</a>
          {canEdit && (
            <button type="button" className="ad-btn ad-btn--red" disabled={deleteBusy} onClick={() => void deleteCustomer()}>
              {deleteBusy ? 'جاري الحذف…' : 'حذف العميل'}
            </button>
          )}
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat">
          <span className="ad-stat-label">عدد الطلبات</span>
          <span className="ad-stat-value">{customer.orders.length}</span>
          <span className="ad-stat-sub">{valid.length} طلب غير ملغي · {customer.metrics?.cancelledOrders ?? 0} ملغي</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي الإنفاق الصافي</span>
          <span className="ad-stat-value">{egp(totalSpent)}</span>
          <span className="ad-stat-sub">بعد المستردات ({egp(refundedTotal)})</span>
        </div>
        <div className="ad-stat ad-stat--green">
          <span className="ad-stat-label">القيمة الدائمة (LTV)</span>
          <span className="ad-stat-value">{egp(lifetimeValue)}</span>
          <span className="ad-stat-sub">المدفوع الصافي · محصّل فعليًا {egp(paidSpent)}</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">متوسط الطلب</span>
          <span className="ad-stat-value">{egp(avg)}</span>
          <span className="ad-stat-sub">{customer.metrics?.unpaidOrders ?? 0} طلب غير مدفوع</span>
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
                  <table className="ad-table ad-table--cards">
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
                          <td data-label="الطلب"><Link href={`/admin/orders/${o.id}`} className="ad-code ad-strong">{o.number}</Link></td>
                          <td data-label="التاريخ" className="ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(o.createdAt)}</td>
                          <td data-label="القطع" className="ad-small ad-muted" style={{ maxWidth: 230 }}>{o.items.map((i) => `${i.name} (${i.size})×${i.qty}`).join('، ')}</td>
                          <td data-label="الإجمالي" className="ad-num ad-strong">{egp(o.total)}</td>
                          <td data-label="الدفع"><span className={`ad-badge ${paymentBadgeClass(o.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus}</span></td>
                          <td data-label="الحالة"><span className={`ad-badge ${statusBadgeClass(o.status)}`}>{ORDER_STATUS_LABELS[o.status] || o.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="ad-card">
            <div className="ad-card-head">
              <h2>السلال المتروكة</h2>
              <Link href="/admin/abandoned-carts" className="ad-btn ad-btn--sm">كل السلال</Link>
            </div>
            <div className="ad-card-body ad-card-body--flush">
              {carts.length === 0 ? (
                <div className="ad-empty">لا توجد سلال متروكة لهذا العميل.</div>
              ) : (
                <div className="ad-list">
                  {carts.map((c) => {
                    const items = parseCartItems(c);
                    return (
                      <div className="ad-list-item" key={c.id}>
                        <div className="ad-list-main">
                          <b>{egp(c.subtotal)} · {items.reduce((s, i) => s + (Number(i.qty) || 0), 0)} قطعة</b>
                          <p>{items.map((i) => `${i.name || 'منتج'} (${i.size || '—'})×${i.qty || 0}`).join('، ') || 'لا عناصر'}</p>
                          <span className="ad-small ad-muted">{fmtDateTime(c.lastActivityAt)}</span>
                        </div>
                        <div className="ad-list-side">
                          <span className="ad-badge ad-badge--muted">{CART_STATUS[c.status] || c.status}</span>
                        </div>
                      </div>
                    );
                  })}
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

          <div className="ad-card">
            <div className="ad-card-head"><h2>الوسوم والتصنيف</h2></div>
            <div className="ad-card-body ad-stack">
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {displayTags.length === 0 && <span className="ad-muted">لا توجد وسوم.</span>}
                {displayTags.map((t) => (
                  <span key={t} className="ad-badge ad-badge--blue">{t}</span>
                ))}
              </div>
              {canEdit && (
                <>
                  <div className="ad-row">
                    <input
                      className="ad-input"
                      placeholder="أضف وسمًا مخصصًا…"
                      value={tagInput}
                      maxLength={MAX_TAG_LENGTH}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                    />
                    <button type="button" className="ad-btn ad-btn--sm" onClick={addTag} disabled={busy || !tagInput.trim()}>إضافة</button>
                  </div>
                  {tags.length > 0 && (
                    <div className="ad-row" style={{ gap: 5, flexWrap: 'wrap' }}>
                      {tags.map((t) => (
                        <button key={t} type="button" className="ad-chip is-active" onClick={() => removeTag(t)} disabled={busy} title="إزالة الوسم">
                          {t} ×
                        </button>
                      ))}
                    </div>
                  )}
                  <div>
                    <div className="ad-small ad-muted" style={{ marginBottom: 4 }}>حالة VIP</div>
                    <div className="ad-row" style={{ gap: 5 }}>
                      <button type="button" className={`ad-chip${customer.vipOverride === null || customer.vipOverride === undefined ? ' is-active' : ''}`} onClick={() => setVipOverride(null)} disabled={busy}>تلقائي</button>
                      <button type="button" className={`ad-chip${customer.vipOverride === true ? ' is-active' : ''}`} onClick={() => setVipOverride(true)} disabled={busy}>VIP يدوي</button>
                      <button type="button" className={`ad-chip${customer.vipOverride === false ? ' is-active' : ''}`} onClick={() => setVipOverride(false)} disabled={busy}>غير VIP</button>
                    </div>
                  </div>
                </>
              )}
              {customer.risk && customer.risk.factors.length > 0 && (
                <div className="ad-small ad-muted">
                  <b>عوامل تقييم المخاطر:</b> {customer.risk.factors.join(' · ')}
                </div>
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
                          {editingNoteId === n.id ? (
                            <div className="ad-stack">
                              <textarea className="ad-textarea" style={{ minHeight: 60 }} value={editNoteText} onChange={(e) => setEditNoteText(e.target.value)} />
                              <div className="ad-row" style={{ gap: 5 }}>
                                <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => void saveNote(n.id)} disabled={busy}>حفظ</button>
                                <button type="button" className="ad-btn ad-btn--sm" onClick={() => { setEditingNoteId(null); setEditNoteText(''); }} disabled={busy}>إلغاء</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <p style={{ color: 'var(--ad-ink-2)' }}>{n.body}</p>
                              <span className="ad-small ad-muted">{n.admin?.name || 'الإدارة'} · {fmtDateTime(n.createdAt)}</span>
                              <div className="ad-row" style={{ gap: 5, marginTop: 4 }}>
                                <button type="button" className="ad-btn ad-btn--sm" onClick={() => { setEditingNoteId(n.id); setEditNoteText(n.body); }} disabled={busy}>تعديل</button>
                                <button type="button" className="ad-btn ad-btn--sm" onClick={() => void deleteNote(n.id)} disabled={busy}>حذف</button>
                              </div>
                            </>
                          )}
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
