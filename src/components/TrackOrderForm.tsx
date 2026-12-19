'use client';

import { useState } from 'react';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';

type Tracked = {
  number: string;
  status: string;
  paymentStatus: string;
  paymentMethod?: string;
  createdAt: string;
  total: number;
  subtotal?: number;
  shipping?: number;
  discountAmount?: number;
  city: string;
  trackingNumber?: string | null;
  shippingProvider?: string | null;
  estimatedDelivery?: string | null;
  events?: { id: string; type: string; note: string | null; createdAt: string }[];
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
    setBusy(true);
    setError('');
    setOrder(null);
    try {
      const res = await fetch(`/api/orders/track?id=${encodeURIComponent(id.trim())}&phone=${encodeURIComponent(phone.trim())}`);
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
            رقم الطلب
          </label>
          <input
            id="tr-id"
            className="st-input"
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="SNK-2612-XXXXX"
            required
          />
        </div>
        <div className="st-field">
          <label className="st-label" htmlFor="tr-phone">
            رقم الهاتف
          </label>
          <input
            id="tr-phone"
            className="st-input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="numeric"
            placeholder="01xxxxxxxxx"
            required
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

          {(order.trackingNumber || order.shippingProvider) && (
            <p className="st-note" style={{ marginTop: 10 }}>
              {order.shippingProvider ? `شركة الشحن: ${order.shippingProvider}` : ''}
              {order.shippingProvider && order.trackingNumber ? ' · ' : ''}
              {order.trackingNumber ? (
                <>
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
          )}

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
