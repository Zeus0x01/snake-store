'use client';

import { useState } from 'react';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';

type Tracked = {
  number: string;
  status: string;
  paymentStatus: string;
  createdAt: string;
  total: number;
  city: string;
  items: { name: string; size: string; color: string; qty: number; price: number }[];
};

const STEPS = ['تم الاستلام', 'تم التأكيد', 'تم الشحن', 'تم التوصيل'];
const STEP_INDEX: Record<string, number> = {
  AWAITING_PAYMENT: 0,
  PLACED: 0,
  CONFIRMED: 1,
  SHIPPED: 2,
  DELIVERED: 3,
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
            {order.paymentStatus
              ? ` · الدفع: ${
                  order.paymentStatus === 'PAID'
                    ? 'مدفوع'
                    : order.paymentStatus === 'REFUNDED'
                      ? 'مسترد'
                      : order.paymentStatus === 'FAILED'
                        ? 'فشل الدفع'
                        : 'بانتظار تأكيد الدفع'
                }`
              : ''}
          </p>
        </div>
      )}
    </div>
  );
}
