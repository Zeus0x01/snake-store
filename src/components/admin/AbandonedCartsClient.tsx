'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, useDebounced, egp, fmtDateTime } from '@/components/admin/AdminUI';

type CartItem = { productId?: string; name?: string; size?: string; color?: string; qty?: number; price?: number };
type CartRow = {
  id: string;
  token: string;
  customerId: string | null;
  customer: { id: string; name: string; phone: string } | null;
  phone: string | null;
  email: string | null;
  items: unknown;
  subtotal: number;
  status: string;
  recoveredOrderId: string | null;
  recoveredAt: string | null;
  lastActivityAt: string;
  createdAt: string;
};

const STATUS_OPTIONS = [
  { value: '', label: 'كل الحالات' },
  { value: 'OPEN', label: 'مفتوحة' },
  { value: 'CONTACTED', label: 'تم التواصل' },
  { value: 'ABANDONED', label: 'متروكة' },
  { value: 'CLEARED', label: 'مغلقة' },
  { value: 'RECOVERED', label: 'تم استردادها' },
];
const STATUS_LABELS: Record<string, string> = {
  OPEN: 'مفتوحة',
  CONTACTED: 'تم التواصل',
  ABANDONED: 'متروكة',
  CLEARED: 'مغلقة',
  RECOVERED: 'تم استردادها',
};
const STATUS_BADGE: Record<string, string> = {
  OPEN: 'ad-badge--amber',
  CONTACTED: 'ad-badge--blue',
  ABANDONED: 'ad-badge--red',
  CLEARED: 'ad-badge--muted',
  RECOVERED: 'ad-badge--green',
};

function parseItems(raw: unknown): CartItem[] {
  return Array.isArray(raw) ? (raw as CartItem[]) : [];
}

export default function AbandonedCartsClient({ canEdit }: { canEdit: boolean }) {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [carts, setCarts] = useState<CartRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dq.trim()) p.set('q', dq.trim());
    if (status) p.set('status', status);
    p.set('page', String(page));
    p.set('pageSize', '20');
    return p.toString();
  }, [dq, status, page]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{
      carts?: CartRow[];
      counts?: Record<string, number>;
      total?: number;
      totalPages?: number;
    }>(`/api/admin/abandoned-carts?${query}`);
    if (res.ok) {
      setCarts(res.data.carts || []);
      setCounts(res.data.counts || {});
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } else {
      toast(res.data.error || 'تعذّر تحميل السلال المتروكة', true);
    }
    setLoading(false);
  }, [query, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, status]);

  async function deleteCart(cart: CartRow) {
    const name = cart.customer?.name || cart.phone || cart.email || `#${cart.token.slice(0, 8)}`;
    if (!window.confirm(`حذف السلة المتروكة للعميل «${name}» نهائيًا؟`)) return;
    setBusyId(cart.id);
    const res = await adminFetch<{ error?: string }>('/api/admin/abandoned-carts', { method: 'DELETE', json: { id: cart.id } });
    setBusyId('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف السلة', true);
      return;
    }
    toast('تم حذف السلة');
    void load();
  }

  async function setCartStatus(id: string, next: 'CONTACTED' | 'CLEARED' | 'ABANDONED') {
    setBusyId(id);
    const res = await adminFetch('/api/admin/abandoned-carts', { method: 'PATCH', json: { id, status: next } });
    setBusyId('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث حالة السلة', true);
      return;
    }
    toast('تم تحديث حالة السلة');
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>السلال المتروكة</h1>
          <p>متابعة سلال العملاء غير المكتملة، وقيمتها، وآخر نشاط، مع إمكانية تسجيل التواصل أو الإغلاق أو الاسترداد التلقائي عند الطلب.</p>
        </div>
        <div className="ad-actions">
          <Link href="/admin/customers" className="ad-btn">→ العملاء</Link>
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat ad-stat--amber">
          <span className="ad-stat-label">مفتوحة</span>
          <span className="ad-stat-value">{counts.OPEN || 0}</span>
          <span className="ad-stat-sub">بانتظار متابعة</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">تم التواصل</span>
          <span className="ad-stat-value">{counts.CONTACTED || 0}</span>
          <span className="ad-stat-sub">تواصل يدوي مسجّل</span>
        </div>
        <div className="ad-stat ad-stat--green">
          <span className="ad-stat-label">تم استردادها</span>
          <span className="ad-stat-value">{counts.RECOVERED || 0}</span>
          <span className="ad-stat-sub">تحوّلت إلى طلب</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">مغلقة / متروكة</span>
          <span className="ad-stat-value">{(counts.CLEARED || 0) + (counts.ABANDONED || 0)}</span>
          <span className="ad-stat-sub">بدون متابعة حالية</span>
        </div>
      </div>

      <div className="ad-filters">
        <input className="ad-input ad-search" placeholder="بحث برقم الهاتف، البريد، اسم العميل، أو رمز السلة…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="ad-row" style={{ gap: 5, flexWrap: 'wrap' }}>
          {STATUS_OPTIONS.map((s) => (
            <button key={s.value} type="button" className={`ad-chip${status === s.value ? ' is-active' : ''}`} onClick={() => setStatus(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="ad-card">
        <div className="ad-card-head">
          <div>
            <h2>قائمة السلال</h2>
            <p>{total} سلة</p>
          </div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل السلال…</div>
          ) : carts.length === 0 ? (
            <div className="ad-empty"><b>لا توجد سلال مطابقة</b>تُسجَّل السلة تلقائيًا عند إضافة العميل لمنتج في المتجر.</div>
          ) : (
            <div className="ad-table-wrap ad-table-wrap--cards">
              <table className="ad-table ad-table--cards">
                <thead>
                  <tr>
                    <th>العميل</th>
                    <th>العناصر</th>
                    <th>القيمة</th>
                    <th>الحالة</th>
                    <th>آخر نشاط</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {carts.map((cart) => {
                    const items = parseItems(cart.items);
                    const qty = items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
                    const phone = cart.customer?.phone || cart.phone || '';
                    const waPhone = phone.replace(/\D/g, '').replace(/^0/, '20');
                    const customerName = cart.customer?.name || 'زائر';
                    return (
                      <tr key={cart.id}>
                        <td data-label="العميل">
                          {cart.customerId ? (
                            <Link href={`/admin/customers/${cart.customerId}`} className="ad-strong">{customerName}</Link>
                          ) : (
                            <span className="ad-strong">{customerName}</span>
                          )}
                          <div className="ad-small ad-muted ad-input-ltr">{phone || '—'}</div>
                          <div className="ad-small ad-muted ad-input-ltr">{cart.email || '—'}</div>
                          <div className="ad-small ad-muted ad-input-ltr" title={cart.token}>#{cart.token.slice(0, 8)}</div>
                        </td>
                        <td data-label="العناصر" className="ad-small">
                          {items.length === 0 ? (
                            <span className="ad-muted">لا عناصر</span>
                          ) : (
                            <>
                              <div>{qty} قطعة · {items.length} صنف</div>
                              <div className="ad-muted" style={{ maxWidth: 260 }}>
                                {items.slice(0, 4).map((i) => `${i.name || 'منتج'} (${i.size || '—'})×${i.qty || 0}`).join('، ')}
                                {items.length > 4 ? '…' : ''}
                              </div>
                            </>
                          )}
                        </td>
                        <td data-label="القيمة" className="ad-num ad-strong">{egp(cart.subtotal)}</td>
                        <td data-label="الحالة">
                          <span className={`ad-badge ${STATUS_BADGE[cart.status] || 'ad-badge--muted'}`}>
                            {STATUS_LABELS[cart.status] || cart.status}
                          </span>
                          {cart.recoveredOrderId && (
                            <div className="ad-small" style={{ marginTop: 4 }}>
                              <Link href={`/admin/orders/${cart.recoveredOrderId}`}>عرض الطلب</Link>
                            </div>
                          )}
                        </td>
                        <td data-label="آخر نشاط" className="ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(cart.lastActivityAt)}</td>
                        <td data-label="إجراءات">
                          <div className="ad-row" style={{ gap: 4, flexWrap: 'wrap' }}>
                            {phone && (
                              <a
                                className="ad-btn ad-btn--sm"
                                href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحبًا ${customerName}، لاحظنا أنك تركت منتجات في سلتك لدى SNAKE. هل تحتاج مساعدة لإتمام الطلب؟`)}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                واتساب
                              </a>
                            )}
                            {canEdit && cart.status !== 'CONTACTED' && (
                              <button type="button" className="ad-btn ad-btn--sm" disabled={busyId === cart.id} onClick={() => void setCartStatus(cart.id, 'CONTACTED')}>
                                تم التواصل
                              </button>
                            )}
                            {canEdit && cart.status !== 'ABANDONED' && (
                              <button type="button" className="ad-btn ad-btn--sm" disabled={busyId === cart.id} onClick={() => void setCartStatus(cart.id, 'ABANDONED')}>
                                متروكة
                              </button>
                            )}
                            {canEdit && cart.status !== 'CLEARED' && (
                              <button type="button" className="ad-btn ad-btn--sm" disabled={busyId === cart.id} onClick={() => void setCartStatus(cart.id, 'CLEARED')}>
                                إغلاق
                              </button>
                            )}
                            {canEdit && (
                              <button type="button" className="ad-btn ad-btn--red ad-btn--sm" disabled={busyId === cart.id} onClick={() => void deleteCart(cart)}>
                                حذف
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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
