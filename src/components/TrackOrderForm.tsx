'use client';

import { useState } from 'react';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';

type Tracked = {
  number: string;
  status: string;
  fulfillmentStatus?: string | null;
  paymentStatus: string;
  paymentMethod?: string;
  createdAt: string;
  total: number;
  subtotal?: number;
  shipping?: number;
  discountAmount?: number;
  city: string;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  shippingProvider?: string | null;
  estimatedDelivery?: string | null;
  deliveryNotes?: string | null;
  events?: { id: string; type: string; fromStatus?: string | null; toStatus?: string | null; note: string | null; createdAt: string }[];
  items: { name: string; size: string; color: string; qty: number; price: number }[];
};

const STEPS = ['تم الاستلام', 'تم التأكيد', 'قيد التجهيز', 'تم الشحن', 'خارج للتوصيل', 'تم التوصيل'];
const STEP_INDEX: Record<string, number> = {
  AWAITING_PAYMENT: 0,
  PLACED: 0,
  CONFIRMED: 1,
  PROCESSING: 2,
  READY_FOR_SHIPMENT: 2,
  SHIPPED: 3,
  OUT_FOR_DELIVERY: 4,
  DELIVERED: 5,
};

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: 'تم استلام الطلب',
  STATUS_CHANGED: 'تحديث حالة الطلب',
  PAYMENT_STATUS_CHANGED: 'تحديث حالة الدفع',
  PAYMENT_PROOF_SUBMITTED: 'تم إرسال إثبات الدفع',
  PAYMENT_VERIFIED: 'تم تأكيد الدفع',
  SHIPPING_UPDATED: 'تحديث بيانات الشحن',
  FULFILLMENT_CHANGED: 'تحديث التجهيز',
  RETURN_REQUESTED: 'تم تسجيل مرتجع',
  RETURN_APPROVED: 'تمت الموافقة على المرتجع',
  RETURN_RECEIVED: 'تم استلام المرتجع',
  RETURN_COMPLETED: 'اكتمل المرتجع',
  EXCHANGE_REQUESTED: 'تم تسجيل استبدال',
  EXCHANGE_COMPLETED: 'اكتمل الاستبدال',
};

const STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT: 'بانتظار الدفع',
  PLACED: 'تم استلام الطلب',
  CONFIRMED: 'تم التأكيد',
  PROCESSING: 'قيد التجهيز',
  READY_FOR_SHIPMENT: 'جاهز للشحن',
  SHIPPED: 'تم الشحن',
  OUT_FOR_DELIVERY: 'خارج للتوصيل',
  DELIVERED: 'تم التوصيل',
  CANCELLED: 'تم الإلغاء',
  RETURNED: 'تم الإرجاع',
  REFUNDED: 'تم استرداد المبلغ',
};

const FULFILL_LABELS: Record<string, string> = {
  UNFULFILLED: 'غير مجهز',
  PROCESSING: 'قيد التجهيز',
  READY: 'جاهز',
  SHIPPED: 'تم الشحن',
  OUT_FOR_DELIVERY: 'خارج للتوصيل',
  DELIVERED: 'تم التوصيل',
  RETURNED: 'مرتجع',
};

const PAY_LABELS: Record<string, string> = {
  UNPAID: 'بانتظار الدفع',
  PAYMENT_SUBMITTED: 'تم إرسال إثبات الدفع — بانتظار المراجعة',
  UNDER_VERIFICATION: 'قيد مراجعة الدفع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REJECTED: 'تم رفض إثبات الدفع',
  REFUNDED: 'مسترد',
};

export default function TrackOrderForm() {
  const [id, setId] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<Tracked | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!id.trim()) {
      setError('يرجى إدخال كود الطلب.');
      return;
    }
    setBusy(true);
    setError('');
    setOrder(null);
    try {
      const phoneQuery = phone.trim() ? `&phone=${encodeURIComponent(phone.trim())}` : '';
      const res = await fetch(`/api/orders/track?id=${encodeURIComponent(id.trim())}${phoneQuery}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'لم نعثر على طلب بهذه البيانات.');
        return;
      }
      setOrder(data.order as Tracked);
    } catch {
      setError('تعذّر الاتصال بالخادم — يرجى المحاولة مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  const cancelled = order?.status === 'CANCELLED';
  const returned = order && ['RETURNED', 'REFUNDED'].includes(order.status);
  const step = order ? (STEP_INDEX[order.status] ?? 0) : -1;

  return (
    <div>
      <form className="st-form" onSubmit={submit} noValidate>
        <div className="st-field">
          <label className="st-label" htmlFor="tr-id">
            كود الطلب
          </label>
          <input
            id="tr-id"
            className="st-input"
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="SNK-2612-XXXXX"
            autoComplete="off"
            required
          />
        </div>
        <div className="st-field">
          <label className="st-label" htmlFor="tr-phone">
            رقم الهاتف (اختياري)
          </label>
          <input
            id="tr-phone"
            className="st-input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="numeric"
            placeholder="01xxxxxxxxx — اختياري"
          />
        </div>
        {error && <div className="st-error st-field--full">{error}</div>}
        <button className="st-btn" type="submit" disabled={busy}>
          {busy ? 'جاري البحث…' : 'تتبّع الطلب'}
        </button>
      </form>

      {order && (
        <div className="track-result" data-testid="track-result">
          <div className="track-head">
            <b>{order.number}</b>
            <span className="mono">{new Date(order.createdAt).toLocaleDateString('ar-EG')}</span>
          </div>
          <p className="st-note" style={{ margin: '8px 0 0' }}>
            حالة الطلب: <b>{STATUS_LABELS[order.status] || order.status}</b>
            {order.fulfillmentStatus ? ` · التجهيز: ${FULFILL_LABELS[order.fulfillmentStatus] || order.fulfillmentStatus}` : ''}
          </p>
          {cancelled ? (
            <p className="track-cancelled">تم إلغاء هذا الطلب. إذا كان ذلك غير متوقع، يرجى التواصل معنا.</p>
          ) : returned ? (
            <p className="track-cancelled">حالة الطلب: {order.status === 'REFUNDED' ? 'تم استرداد المبلغ' : 'تم إرجاع الطلب'}.</p>
          ) : (
            <ol className="track-steps">
              {STEPS.map((label, i) => (
                <li key={label} className={i <= step ? 'done' : ''}>
                  <span className="track-dot" />
                  {label}
                </li>
              ))}
            </ol>
          )}

          {(() => {
            const withCarrier = Boolean(order.shippingProvider);
            const inDelivery = ['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status);
            if (!order.trackingNumber && !withCarrier && !order.estimatedDelivery && !inDelivery) return null;
            return (
              <div className="st-note" style={{ marginTop: 10 }}>
                <p style={{ margin: 0 }}>
                  {withCarrier
                    ? `شركة الشحن: ${order.shippingProvider}`
                    : inDelivery
                      ? 'التوصيل: فريق SNAKE'
                      : ''}
                  {order.trackingNumber ? (
                    <>
                      {withCarrier || inDelivery ? ' · ' : ''}
                      رقم التتبع: <b dir="ltr">{order.trackingNumber}</b>
                    </>
                  ) : null}
                  {order.estimatedDelivery ? (
                    <>
                      <br />
                      التسليم المتوقع: {new Date(order.estimatedDelivery).toLocaleDateString('ar-EG')}
                    </>
                  ) : null}
                </p>
                {order.deliveryNotes ? <p style={{ margin: '6px 0 0' }}>{order.deliveryNotes}</p> : null}
                {order.trackingUrl && order.trackingNumber ? (
                  <a className="st-btn st-btn--ghost st-btn--sm" style={{ marginTop: 8 }} href={order.trackingUrl} target="_blank" rel="noreferrer">
                    تتبع الشحنة لدى شركة الشحن ↗
                  </a>
                ) : null}
              </div>
            );
          })()}

          <div className="st-lines">
            {order.items.map((i, idx) => (
              <div className="st-sum-row" key={idx}>
                <span>
                  {i.name} × {i.qty}
                  <br />
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 8, letterSpacing: '.12em' }}>
                    SIZE {i.size}
                    {i.color ? ` · ${colorName(i.color)}` : ''}
                  </span>
                </span>
                <b>{egp(i.price * i.qty)}</b>
              </div>
            ))}
          </div>
          <p className="st-note">
            المحافظة: {order.city} · الإجمالي: {egp(order.total)}
            {order.paymentStatus ? ` · الدفع: ${PAY_LABELS[order.paymentStatus] || 'بانتظار تأكيد الدفع'}` : ''}
          </p>

          {order.events && order.events.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div className="pdp-label">
                <span>آخر التحديثات</span>
                <span style={{ color: 'var(--steel)' }}>UPDATES</span>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {order.events.slice(0, 5).map((ev) => (
                  <div key={ev.id} className="st-sum-row" style={{ alignItems: 'flex-start', gap: 10 }}>
                    <span>
                      {EVENT_LABELS[ev.type] || 'تحديث الطلب'}
                      {ev.type === 'STATUS_CHANGED' && ev.toStatus ? ` — ${STATUS_LABELS[ev.toStatus] || ev.toStatus}` : ''}
                      {ev.note ? <span style={{ display: 'block', color: 'var(--steel)', fontSize: 12 }}>{ev.note}</span> : null}
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 9, color: 'var(--steel)', whiteSpace: 'nowrap' }}>
                      {new Date(ev.createdAt).toLocaleDateString('ar-EG')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
