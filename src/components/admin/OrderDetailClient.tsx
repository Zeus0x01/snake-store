'use client';

import Link from 'next/link';
import { useCallback, useRef, useState } from 'react';
import {
  adminFetch,
  useAdminToast,
  egp,
  fmtDateTime,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  FULFILLMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  statusBadgeClass,
  paymentBadgeClass,
} from '@/components/admin/AdminUI';

type OrderEvent = {
  id: string;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  previousValue: string | null;
  newValue: string | null;
  note: string | null;
  visibility: string;
  actorType: string;
  createdAt: string;
  admin: { id: string; name: string; role: string } | null;
};
type Submission = {
  id: string;
  method: string;
  reference: string | null;
  proofUrl: string | null;
  amount: number;
  status: string;
  note: string | null;
  submittedAt: string;
  verifiedAt: string | null;
  rejectionReason: string | null;
};
type OrderFull = {
  id: string;
  number: string;
  status: string;
  fulfillmentStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentRef: string | null;
  paymentVerifiedAt: string | null;
  subtotal: number;
  shipping: number;
  total: number;
  discountAmount: number;
  couponCode: string | null;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  notes: string | null;
  shippingProvider: string | null;
  trackingNumber: string | null;
  shippingCost: number | null;
  dispatchDate: string | null;
  estimatedDelivery: string | null;
  deliveryNotes: string | null;
  cancelReason: string | null;
  restockedAt: string | null;
  createdAt: string;
  updatedAt: string;
  customerId: string | null;
  customer: { id: string; name: string } | null;
  items: { id: number; productId: string; name: string; sku: string | null; size: string; color: string; price: number; qty: number; image: string | null }[];
  events: OrderEvent[];
  adminNotes: { id: string; body: string; createdAt: string; admin: { id: string; name: string } | null }[];
  paymentSubmissions: Submission[];
  refunds?: { id: string; amount: string | number; reason: string; restock: boolean; createdAt: string }[];
};

const TRANSITIONS: Record<string, string[]> = {
  AWAITING_PAYMENT: ['PLACED', 'CONFIRMED', 'CANCELLED'],
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['READY_FOR_SHIPMENT', 'SHIPPED', 'CANCELLED'],
  READY_FOR_SHIPMENT: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED', 'REFUNDED'],
  RETURNED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: 'إنشاء الطلب',
  STATUS_CHANGED: 'تغيير حالة الطلب',
  STATUS_OVERRIDE: 'تجاوز مسار الحالة',
  PAYMENT_STATUS_CHANGED: 'تغيير حالة الدفع',
  PAYMENT_VERIFIED: 'توثيق الدفع',
  FULFILLMENT_CHANGED: 'تحديث حالة التجهيز',
  SHIPPING_UPDATED: 'تحديث بيانات الشحن',
  INTERNAL_NOTE: 'ملاحظة داخلية',
  PAYMENT_SUBMITTED: 'إرسال إثبات دفع',
  PAYMENT_REJECTED: 'رفض إثبات دفع',
};

function toDateInput(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export default function OrderDetailClient({
  initialOrder,
  canEdit,
  canRefund = false,
}: {
  initialOrder: OrderFull;
  canEdit: boolean;
  canRefund?: boolean;
}) {
  const toast = useAdminToast();
  const [order, setOrder] = useState<OrderFull>(initialOrder);
  const [busy, setBusy] = useState('');
  const [nextStatus, setNextStatus] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [manualStatus, setManualStatus] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [paymentRef, setPaymentRef] = useState(order.paymentRef || '');
  const [shipping, setShipping] = useState({
    shippingProvider: order.shippingProvider || '',
    trackingNumber: order.trackingNumber || '',
    shippingCost: order.shippingCost != null ? String(order.shippingCost) : '',
    dispatchDate: toDateInput(order.dispatchDate),
    estimatedDelivery: toDateInput(order.estimatedDelivery),
    deliveryNotes: order.deliveryNotes || '',
  });
  const [note, setNote] = useState('');
  const [showInternalEvents, setShowInternalEvents] = useState(true);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundRestock, setRefundRestock] = useState(false);
  const refundKeyRef = useRef('');

  const refunds = order.refunds || [];
  const totalRefunded = refunds.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const remainingRefundable = Math.max(0, Math.round((order.total - totalRefunded) * 100) / 100);
  const orderPaid = order.paymentStatus === 'PAID' || order.paymentStatus === 'REFUNDED';
  const refundIsFull = refundAmount.trim() !== '' && Math.abs(Number(refundAmount) - remainingRefundable) < 0.005;

  async function submitRefund() {
    if (!canRefund || !orderPaid) return;
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast('أدخل مبلغ استرداد صالحًا', true);
      return;
    }
    if (amount > remainingRefundable) {
      toast(`المبلغ أكبر من المتبقي القابل للاسترداد (${remainingRefundable} EGP)`, true);
      return;
    }
    if (refundReason.trim().length < 2) {
      toast('اكتب سبب الاسترداد', true);
      return;
    }
    if (!window.confirm(`تسجيل استرداد ${amount} EGP لهذا الطلب؟${refundIsFull ? ' سيُعتبر استردادًا كاملًا وتتحول حالة الطلب إلى «مسترد».' : ''}`)) return;
    if (!refundKeyRef.current) {
      refundKeyRef.current = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `refund-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    setBusy('refund');
    const res = await adminFetch<{ error?: string }>(`/api/admin/orders/${order.id}/refund`, {
      method: 'POST',
      json: {
        amount,
        reason: refundReason.trim(),
        restock: refundIsFull && refundRestock && !order.restockedAt,
        idempotencyKey: refundKeyRef.current,
      },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تسجيل الاسترداد', true);
      return;
    }
    refundKeyRef.current = '';
    setRefundReason('');
    setRefundRestock(false);
    await refresh();
    const nextRemaining = Math.max(0, Math.round((order.total - totalRefunded - amount) * 100) / 100);
    setRefundAmount(nextRemaining > 0 ? String(nextRemaining) : '');
    toast('تم تسجيل الاسترداد وتحديث حالة الطلب');
  }

  const refresh = useCallback(async () => {
    const res = await adminFetch<{ order?: OrderFull }>(`/api/admin/orders/${order.id}`);
    if (res.ok && res.data.order) {
      setOrder(res.data.order);
      setNextStatus('');
      setStatusReason('');
    }
  }, [order.id]);

  async function patch(body: Record<string, unknown>, successMessage: string, tag = 'action') {
    if (!canEdit) return false;
    setBusy(tag);
    const res = await adminFetch<{ error?: string }>('/api/admin/orders', {
      method: 'PATCH',
      json: { id: order.id, ...body },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث الطلب', true);
      return false;
    }
    await refresh();
    toast(successMessage);
    return true;
  }

  async function changeStatus() {
    if (!nextStatus) {
      toast('اختر الحالة الجديدة أولًا', true);
      return;
    }
    let reason = statusReason.trim();
    if (nextStatus === 'CANCELLED' && !reason) {
      if (!window.confirm('إلغاء الطلب سيرجّع المخزون تلقائيًا. هل تريد المتابعة بدون كتابة سبب؟')) return;
    }
    if (nextStatus === 'RETURNED' && !window.confirm(`تسجيل الطلب كمرتجع${restock ? ' مع إرجاع المخزون' : ' بدون إرجاع المخزون'}؟`)) return;
    const ok = await patch(
      { status: nextStatus, overrideReason: reason || undefined, restock: nextStatus === 'RETURNED' ? restock : undefined },
      `تم تحديث حالة الطلب إلى «${ORDER_STATUS_LABELS[nextStatus]}»`,
      'status',
    );
    if (ok) setNextStatus('');
  }

  async function changeManualStatus() {
    if (!manualStatus) return;
    if (!manualReason.trim()) {
      toast('اكتب سبب تجاوز مسار الحالة (إلزامي للتغييرات غير القياسية)', true);
      return;
    }
    const ok = await patch({ status: manualStatus, overrideReason: manualReason.trim() }, 'تم تطبيق تغيير الحالة مع تسجيل السبب', 'manual');
    if (ok) {
      setManualStatus('');
      setManualReason('');
    }
  }

  async function confirmPayment() {
    if (!window.confirm('تأكيد استلام مبلغ الطلب؟ سيتم توثيق الدفع واحتسابه ضمن الإيرادات المحصلة.')) return;
    await patch({ paymentStatus: 'PAID', paymentRef: paymentRef.trim() || undefined }, 'تم توثيق الدفع بنجاح', 'pay');
  }

  async function rejectPayment() {
    const reason = window.prompt('سبب رفض إثبات الدفع (سيظهر للعميل في حالة الطلب):');
    if (reason === null) return;
    if (!reason.trim()) {
      toast('سبب الرفض مطلوب', true);
      return;
    }
    await patch({ paymentStatus: 'REJECTED', overrideReason: reason.trim() }, 'تم رفض إثبات الدفع', 'pay');
  }

  async function saveShipping() {
    const cost = shipping.shippingCost.trim() === '' ? null : Number(shipping.shippingCost);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      toast('تكلفة الشحن غير صالحة', true);
      return;
    }
    await patch(
      {
        shippingProvider: shipping.shippingProvider,
        trackingNumber: shipping.trackingNumber,
        shippingCost: cost,
        dispatchDate: shipping.dispatchDate || '',
        estimatedDelivery: shipping.estimatedDelivery || '',
        deliveryNotes: shipping.deliveryNotes,
      },
      'تم حفظ بيانات الشحن',
      'shipping',
    );
  }

  async function savePaymentRef() {
    await patch({ paymentRef: paymentRef.trim() }, 'تم حفظ مرجع الدفع', 'payref');
  }

  async function addNote() {
    if (!note.trim()) {
      toast('اكتب الملاحظة أولًا', true);
      return;
    }
    const ok = await patch({ internalNote: note.trim() }, 'تمت إضافة الملاحظة', 'note');
    if (ok) setNote('');
  }

  async function quickStatus(status: string, body: Record<string, unknown> = {}, msg?: string) {
    await patch({ status, ...body }, msg || `تم نقل الطلب إلى «${ORDER_STATUS_LABELS[status]}»`, `q-${status}`);
  }

  const transitions = TRANSITIONS[order.status] || [];
  const customerHref = order.customerId ? `/admin/customers/${order.customerId}` : null;
  const waPhone = order.phone.replace(/\D/g, '').replace(/^0/, '20');
  const visibleEvents = order.events.filter((e) => showInternalEvents || e.visibility !== 'INTERNAL');

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <div className="ad-row" style={{ marginBottom: 6 }}>
            <Link href="/admin/orders" className="ad-btn ad-btn--sm">→ الطلبات</Link>
            <span className="ad-code" style={{ fontSize: 13 }}>{order.number}</span>
          </div>
          <h1>طلب {order.number}</h1>
          <p>أُنشئ في {fmtDateTime(order.createdAt)} · آخر تحديث {fmtDateTime(order.updatedAt)}</p>
        </div>
        <div className="ad-actions">
          <span className={`ad-badge ${statusBadgeClass(order.status)}`}>{ORDER_STATUS_LABELS[order.status] || order.status}</span>
          <span className={`ad-badge ${paymentBadgeClass(order.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}</span>
          <button type="button" className="ad-btn" onClick={() => window.print()}>طباعة</button>
        </div>
      </div>

      <div className="ad-split">
        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>القطع المطلوبة</h2>
                <p>{order.items.reduce((s, i) => s + i.qty, 0)} قطعة</p>
              </div>
            </div>
            <div className="ad-card-body">
              <div className="ad-order-items">
                {order.items.map((it) => (
                  <div className="ad-order-item" key={it.id}>
                    {it.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="ad-thumb" src={it.image} alt={it.name} />
                    ) : (
                      <div className="ad-thumb" />
                    )}
                    <div className="ad-order-item-info">
                      <b>{it.name}</b>
                      <span>
                        مقاس {it.size}
                        {it.color ? ` · لون ${it.color}` : ''}
                        {it.sku ? ` · SKU ${it.sku}` : ''}
                        {' '}· {it.qty} × {egp(it.price)}
                      </span>
                      <div style={{ marginTop: 4 }}>
                        <Link href={`/admin/products?q=${encodeURIComponent(it.productId)}`} className="ad-small" style={{ textDecoration: 'underline' }}>
                          عرض المنتج
                        </Link>
                      </div>
                    </div>
                    <b className="ad-num">{egp(it.price * it.qty)}</b>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14 }}>
                <dl className="ad-kv">
                  <dt>المجموع الفرعي</dt>
                  <dd className="ad-num">{egp(order.subtotal)}</dd>
                  {order.discountAmount > 0 && (
                    <>
                      <dt>الخصم {order.couponCode ? `(${order.couponCode})` : ''}</dt>
                      <dd className="ad-num" style={{ color: 'var(--ad-green)' }}>− {egp(order.discountAmount)}</dd>
                    </>
                  )}
                  <dt>الشحن</dt>
                  <dd className="ad-num">{egp(order.shipping)}</dd>
                  <dt style={{ fontSize: 13.5, color: 'var(--ad-ink)', fontWeight: 700 }}>الإجمالي</dt>
                  <dd className="ad-num" style={{ fontSize: 17, fontWeight: 800 }}>{egp(order.total)}</dd>
                </dl>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الحالة والتجهيز</h2>
                  <p>الحالة الحالية: {ORDER_STATUS_LABELS[order.status]} · التجهيز: {FULFILLMENT_LABELS[order.fulfillmentStatus] || order.fulfillmentStatus}</p>
                </div>
              </div>
              <div className="ad-card-body ad-stack">
                {transitions.length > 0 ? (
                  <div className="ad-row">
                    <select className="ad-select" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} aria-label="الحالة التالية">
                      <option value="">اختر الحالة التالية…</option>
                      {transitions.map((s) => (
                        <option key={s} value={s}>{ORDER_STATUS_LABELS[s] || s}</option>
                      ))}
                    </select>
                    <input
                      className="ad-input ad-input--grow"
                      placeholder="سبب / ملاحظة (اختياري، إلزامي عند التجاوز أو الإلغاء)"
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                    />
                    {nextStatus === 'RETURNED' && (
                      <label className="ad-check">
                        <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
                        إرجاع المخزون
                      </label>
                    )}
                    <button type="button" className="ad-btn ad-btn--dark" disabled={!nextStatus || Boolean(busy)} onClick={changeStatus}>
                      {busy === 'status' ? 'جاري التحديث…' : 'تحديث الحالة'}
                    </button>
                  </div>
                ) : (
                  <div className="ad-alert ad-alert--info">هذه الحالة نهائية ولا توجد انتقالات قياسية تالية.</div>
                )}

                {['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT'].includes(order.status) && (
                  <div className="ad-row">
                    <span className="ad-small ad-muted">إجراءات سريعة:</span>
                    {order.status === 'CONFIRMED' && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('PROCESSING')}>قيد التجهيز</button>
                    )}
                    {['CONFIRMED', 'PROCESSING'].includes(order.status) && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('READY_FOR_SHIPMENT')}>جاهز للشحن</button>
                    )}
                    {['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT'].includes(order.status) && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('SHIPPED')}>تم الشحن</button>
                    )}
                  </div>
                )}

                {order.restockedAt && (
                  <div className="ad-alert ad-alert--ok">تم إرجاع مخزون هذا الطلب في {fmtDateTime(order.restockedAt)}.</div>
                )}
                {order.cancelReason && <div className="ad-alert ad-alert--err">سبب الإلغاء / الرفض: {order.cancelReason}</div>}

                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ad-muted)' }}>تجاوز مسار الحالة (يتطلب سببًا وسيُسجَّل في سجل النشاط)</summary>
                  <div className="ad-row" style={{ marginTop: 10 }}>
                    <select className="ad-select" value={manualStatus} onChange={(e) => setManualStatus(e.target.value)}>
                      <option value="">أي حالة…</option>
                      {Object.entries(ORDER_STATUS_LABELS)
                        .filter(([k]) => k !== order.status)
                        .map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                    </select>
                    <input
                      className="ad-input ad-input--grow"
                      placeholder="سبب التجاوز (إلزامي)"
                      value={manualReason}
                      onChange={(e) => setManualReason(e.target.value)}
                    />
                    <button type="button" className="ad-btn ad-btn--red" disabled={!manualStatus || !manualReason.trim() || Boolean(busy)} onClick={changeManualStatus}>
                      تطبيق التجاوز
                    </button>
                  </div>
                </details>
              </div>
            </div>
          )}

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الدفع</h2>
                  <p>{PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod} · {PAYMENT_STATUS_LABELS[order.paymentStatus]}</p>
                </div>
                <span className={`ad-badge ${paymentBadgeClass(order.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[order.paymentStatus]}</span>
              </div>
              <div className="ad-card-body ad-stack">
                <div className="ad-row">
                  <label className="ad-field ad-input--grow">
                    <span>مرجع / رقم عملية التحويل</span>
                    <input className="ad-input ad-input-ltr" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="InstaPay reference" />
                  </label>
                  <button type="button" className="ad-btn" disabled={Boolean(busy)} onClick={savePaymentRef}>حفظ المرجع</button>
                </div>
                {order.paymentVerifiedAt && (
                  <div className="ad-small ad-muted">تم توثيق الدفع في {fmtDateTime(order.paymentVerifiedAt)}</div>
                )}
                {order.paymentStatus !== 'PAID' && order.paymentStatus !== 'REFUNDED' && (
                  <div className="ad-row">
                    <button type="button" className="ad-btn ad-btn--green" disabled={Boolean(busy)} onClick={confirmPayment}>
                      {busy === 'pay' ? 'جاري التوثيق…' : '✓ تأكيد استلام الدفع'}
                    </button>
                    <button type="button" className="ad-btn ad-btn--red" disabled={Boolean(busy)} onClick={rejectPayment}>
                      ✕ رفض إثبات الدفع
                    </button>
                  </div>
                )}
                {order.paymentSubmissions.length > 0 && (
                  <div className="ad-stack">
                    <b style={{ fontSize: 12.5 }}>إثباتات الدفع المرسلة ({order.paymentSubmissions.length})</b>
                    {order.paymentSubmissions.map((s) => (
                      <div key={s.id} className="ad-alert ad-alert--info" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                        {s.proofUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a href={s.proofUrl} target="_blank" rel="noreferrer">
                            <img src={s.proofUrl} alt="إثبات الدفع" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--ad-line)' }} />
                          </a>
                        )}
                        <div style={{ flex: 1, minWidth: 160, fontSize: 12 }}>
                          <b>مرجع: {s.reference || '—'}</b>
                          <div>المبلغ: {egp(s.amount)} · الحالة: {s.status}</div>
                          <div>أُرسل: {fmtDateTime(s.submittedAt)}{s.verifiedAt ? ` · تمت المراجعة: ${fmtDateTime(s.verifiedAt)}` : ''}</div>
                          {s.note && <div>ملاحظة العميل: {s.note}</div>}
                          {s.rejectionReason && <div style={{ color: 'var(--ad-red)' }}>سبب الرفض: {s.rejectionReason}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {(canRefund || refunds.length > 0) && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الاسترداد المالي</h2>
                  <p>الاسترداد الكامل يحوّل حالة الطلب إلى «مسترد» ويُسجّل في سجل النشاط. إرجاع المخزون اختياري ويُطبق للاسترداد الكامل فقط.</p>
                </div>
                {refunds.length > 0 && (
                  <span className="ad-badge ad-badge--muted">مسترد: {egp(totalRefunded)} · متبقٍ: {egp(remainingRefundable)}</span>
                )}
              </div>
              <div className="ad-card-body ad-stack">
                {refunds.length > 0 && (
                  <div className="ad-stack">
                    {refunds.map((r) => (
                      <div key={r.id} className="ad-alert ad-alert--info" style={{ fontSize: 12 }}>
                        <b>{egp(Number(r.amount))}</b> · {fmtDateTime(r.createdAt)}
                        {r.restock ? ' · أُعيد المخزون' : ' · بدون إرجاع مخزون'}
                        <div>السبب: {r.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
                {canRefund && orderPaid && remainingRefundable > 0 && (
                  <div className="ad-stack">
                    <div className="ad-row">
                      <label className="ad-field">
                        <span>مبلغ الاسترداد (EGP)</span>
                        <input
                          className="ad-input ad-input-ltr"
                          type="number"
                          min={0}
                          max={remainingRefundable}
                          step="0.01"
                          value={refundAmount}
                          onChange={(e) => { setRefundAmount(e.target.value); refundKeyRef.current = ''; }}
                          placeholder={`حتى ${remainingRefundable}`}
                        />
                      </label>
                      <label className="ad-field ad-input--grow">
                        <span>سبب الاسترداد (إلزامي)</span>
                        <input
                          className="ad-input"
                          value={refundReason}
                          onChange={(e) => { setRefundReason(e.target.value); refundKeyRef.current = ''; }}
                          placeholder="مثال: الطلب مرتجع / عيب في القطعة"
                        />
                      </label>
                    </div>
                    <label className="ad-check" style={{ opacity: refundIsFull && !order.restockedAt ? 1 : 0.6 }}>
                      <input
                        type="checkbox"
                        checked={refundIsFull && !order.restockedAt && refundRestock}
                        disabled={!refundIsFull || Boolean(order.restockedAt)}
                        onChange={(e) => { setRefundRestock(e.target.checked); refundKeyRef.current = ''; }}
                      />
                      إرجاع المخزون {order.restockedAt ? '(تم إرجاع مخزون هذا الطلب مسبقًا)' : '(متاح فقط عند استرداد كامل المبلغ المتبقي)'}
                    </label>
                    <div className="ad-row">
                      <button type="button" className="ad-btn ad-btn--red" disabled={Boolean(busy)} onClick={() => void submitRefund()}>
                        {busy === 'refund' ? 'جاري تسجيل الاسترداد…' : 'تسجيل الاسترداد'}
                      </button>
                    </div>
                  </div>
                )}
                {canRefund && remainingRefundable <= 0 && (
                  <div className="ad-alert ad-alert--ok">تم استرداد كامل قيمة الطلب.</div>
                )}
                {canRefund && remainingRefundable > 0 && !orderPaid && (
                  <p className="ad-muted" style={{ margin: 0, fontSize: 12 }}>
                    لا يمكن تسجيل استرداد إلا بعد تأكيد تحصيل قيمة الطلب (حالة الدفع «مدفوع»).
                  </p>
                )}
                {!canRefund && (
                  <p className="ad-muted" style={{ margin: 0, fontSize: 12 }}>تسجيل الاسترداد يتطلب صلاحية finance.manage.</p>
                )}
              </div>
            </div>
          )}

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الشحن والتتبع</h2>
                  <p>بيانات تظهر للعميل في صفحة تتبع الطلب</p>
                </div>
              </div>
              <div className="ad-card-body">
                <div className="ad-form-grid ad-form-grid--3">
                  <label className="ad-field">
                    <span>شركة الشحن</span>
                    <input className="ad-input" value={shipping.shippingProvider} onChange={(e) => setShipping({ ...shipping, shippingProvider: e.target.value })} placeholder="مثال: Bosta / Aramex" />
                  </label>
                  <label className="ad-field">
                    <span>رقم التتبع</span>
                    <input className="ad-input ad-input-ltr" value={shipping.trackingNumber} onChange={(e) => setShipping({ ...shipping, trackingNumber: e.target.value })} placeholder="Tracking number" />
                  </label>
                  <label className="ad-field">
                    <span>تكلفة الشحن الفعلية (EGP)</span>
                    <input className="ad-input" type="number" min={0} value={shipping.shippingCost} onChange={(e) => setShipping({ ...shipping, shippingCost: e.target.value })} />
                  </label>
                  <label className="ad-field">
                    <span>تاريخ الإرسال</span>
                    <input className="ad-input ad-input-ltr" type="date" value={shipping.dispatchDate} onChange={(e) => setShipping({ ...shipping, dispatchDate: e.target.value })} />
                  </label>
                  <label className="ad-field">
                    <span>موعد التسليم المتوقع</span>
                    <input className="ad-input ad-input-ltr" type="date" value={shipping.estimatedDelivery} onChange={(e) => setShipping({ ...shipping, estimatedDelivery: e.target.value })} />
                  </label>
                  <label className="ad-field ad-span-2">
                    <span>ملاحظات التسليم</span>
                    <input className="ad-input" value={shipping.deliveryNotes} onChange={(e) => setShipping({ ...shipping, deliveryNotes: e.target.value })} placeholder="ملاحظات تظهر للعميل بخصوص التوصيل" />
                  </label>
                </div>
                <div className="ad-row" style={{ marginTop: 12 }}>
                  <button type="button" className="ad-btn ad-btn--dark" disabled={Boolean(busy)} onClick={saveShipping}>
                    {busy === 'shipping' ? 'جاري الحفظ…' : 'حفظ بيانات الشحن'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>الخط الزمني للطلب</h2>
                <p>كل التغييرات موثقة بالتاريخ والمسؤول</p>
              </div>
              <label className="ad-check">
                <input type="checkbox" checked={showInternalEvents} onChange={(e) => setShowInternalEvents(e.target.checked)} />
                إظهار الداخلي
              </label>
            </div>
            <div className="ad-card-body">
              {visibleEvents.length === 0 ? (
                <div className="ad-empty">لا توجد أحداث مسجلة.</div>
              ) : (
                <div className="ad-timeline">
                  {visibleEvents.map((e) => (
                    <div key={e.id} className={`ad-timeline-item${e.visibility === 'CUSTOMER' ? ' is-customer' : ''}`}>
                      <b>
                        {EVENT_LABELS[e.type] || e.type}
                        {e.visibility === 'INTERNAL' && <span className="ad-badge ad-badge--muted" style={{ marginRight: 6 }}>داخلي</span>}
                      </b>
                      <time>{fmtDateTime(e.createdAt)}{e.admin ? ` · ${e.admin.name}` : ''}</time>
                      {(e.fromStatus || e.toStatus) && (
                        <p>
                          {e.fromStatus ? `${ORDER_STATUS_LABELS[e.fromStatus] || e.fromStatus} → ` : ''}
                          {e.toStatus ? ORDER_STATUS_LABELS[e.toStatus] || e.toStatus : ''}
                        </p>
                      )}
                      {(e.previousValue || e.newValue) && (
                        <p>{e.previousValue ? `${PAYMENT_STATUS_LABELS[e.previousValue] || e.previousValue} → ` : ''}{e.newValue ? PAYMENT_STATUS_LABELS[e.newValue] || e.newValue : ''}</p>
                      )}
                      {e.note && <p>{e.note}</p>}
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
              <h2>بيانات العميل</h2>
              {customerHref && <Link href={customerHref} className="ad-btn ad-btn--sm">ملف العميل ↗</Link>}
            </div>
            <div className="ad-card-body ad-stack">
              <dl className="ad-kv">
                <dt>الاسم</dt>
                <dd>{order.customerName}</dd>
                <dt>الهاتف</dt>
                <dd><a href={`tel:${order.phone}`} className="ad-input-ltr" style={{ textDecoration: 'underline' }}>{order.phone}</a></dd>
                {order.email && (<><dt>البريد</dt><dd className="ad-input-ltr">{order.email}</dd></>)}
                <dt>المحافظة</dt>
                <dd>{order.city}</dd>
                <dt>العنوان</dt>
                <dd style={{ fontWeight: 500, lineHeight: 1.7 }}>{order.address}</dd>
                {order.notes && (<><dt>ملاحظات العميل</dt><dd style={{ fontWeight: 500 }}>{order.notes}</dd></>)}
              </dl>
              <div className="ad-row">
                <a className="ad-btn ad-btn--sm" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحبًا ${order.customerName}، بخصوص طلبك ${order.number} من SNAKE`)}`} target="_blank" rel="noreferrer">
                  واتساب
                </a>
                <a className="ad-btn ad-btn--sm" href={`tel:${order.phone}`}>اتصال</a>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <h2>ملاحظات داخلية</h2>
              </div>
              <div className="ad-card-body ad-stack">
                <textarea
                  className="ad-textarea"
                  placeholder="أضف ملاحظة داخلية (لا تظهر للعميل)…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  style={{ minHeight: 70 }}
                />
                <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" disabled={!note.trim() || Boolean(busy)} onClick={addNote}>
                  {busy === 'note' ? 'جاري الإضافة…' : 'إضافة الملاحظة'}
                </button>
                {order.adminNotes.length === 0 ? (
                  <div className="ad-muted">لا توجد ملاحظات داخلية.</div>
                ) : (
                  <div className="ad-list">
                    {order.adminNotes.map((n) => (
                      <div className="ad-list-item" key={n.id} style={{ padding: '9px 0' }}>
                        <div className="ad-list-main">
                          <p style={{ color: 'var(--ad-ink-2)' }}>{n.body}</p>
                          <span className="ad-small ad-muted">{n.admin?.name || 'فريق الإدارة'} · {fmtDateTime(n.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="ad-card">
            <div className="ad-card-head"><h2>ملخص سريع</h2></div>
            <div className="ad-card-body">
              <dl className="ad-kv">
                <dt>حالة الدفع</dt>
                <dd><span className={`ad-badge ${paymentBadgeClass(order.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}</span></dd>
                <dt>حالة الطلب</dt>
                <dd><span className={`ad-badge ${statusBadgeClass(order.status)}`}>{ORDER_STATUS_LABELS[order.status] || order.status}</span></dd>
                <dt>التجهيز</dt>
                <dd>{FULFILLMENT_LABELS[order.fulfillmentStatus] || order.fulfillmentStatus}</dd>
                <dt>طريقة الدفع</dt>
                <dd>{PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}</dd>
                <dt>شركة الشحن</dt>
                <dd>{order.shippingProvider || '—'}</dd>
                <dt>رقم التتبع</dt>
                <dd>{order.trackingNumber || '—'}</dd>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
