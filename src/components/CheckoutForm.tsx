'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cartSubtotal, clearCart, getCart, subscribeCart, type CartLine } from '@/lib/cart-client';
import { EGP, egp, shippingFor } from '@/lib/money';
import { colorName } from '@/lib/colors';

const CITIES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'القليوبية',
  'الدقهلية',
  'الشرقية',
  'الغربية',
  'المنوفية',
  'البحيرة',
  'كفر الشيخ',
  'دمياط',
  'بورسعيد',
  'الإسماعيلية',
  'السويس',
  'شمال سيناء',
  'جنوب سيناء',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'الوادي الجديد',
  'مطروح',
];

export default function CheckoutForm({ cardEnabled }: { cardEnabled: boolean }) {
  const router = useRouter();
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('القاهرة');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [method, setMethod] = useState<'COD' | 'CARD'>('COD');
  const [trap, setTrap] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLines(getCart());
    return subscribeCart((next) => setLines(next));
  }, []);

  const subtotal = useMemo(() => (lines ? cartSubtotal(lines) : 0), [lines]);
  const shipping = useMemo(() => (lines?.length ? shippingFor(city, subtotal) : 0), [city, subtotal, lines]);
  const total = subtotal + shipping;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!lines?.length) {
      setError('السلة فاضية.');
      return;
    }
    if (trap) return;
    if (!/^01[0125]\d{8}$/.test(phone.replace(/\s|-/g, ''))) {
      setError('رقم الموبايل لازم يبدأ بـ 01 ويكون 11 رقم.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          customerName: name,
          phone,
          email,
          city,
          address,
          notes,
          paymentMethod: method,
          items: lines.map((l) => ({ productId: l.productId, size: l.size, color: l.color || '', qty: l.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'حصلت مشكلة — جرّب تاني.');
        setBusy(false);
        return;
      }
      clearCart();
      if (data.paymobUrl) {
        window.location.href = data.paymobUrl;
        return;
      }
      router.push(`/order/${data.orderId}${data.paymobError ? '?card=failed' : ''}`);
    } catch {
      setError('مش قادرين نوصل للسيرفر — اتأكد من النت وجرّب تاني.');
      setBusy(false);
    }
  }

  if (lines === null) return <div className="st-empty">جاري التحميل…</div>;

  if (!lines.length) {
    return (
      <div className="st-empty">
        <h2>السلة فاضية</h2>
        <p>مفيش حاجة تدفع عليها.</p>
        <Link className="st-btn" href="/shop">
          شوف الدروب
        </Link>
      </div>
    );
  }

  return (
    <form className="st-two" onSubmit={submit} noValidate>
      <div>
        <div className="st-section" style={{ paddingTop: 0 }}>
          <div className="st-kicker">CHECKOUT / 01</div>
          <h1 className="st-h1">الدفع.</h1>
          <p className="st-lead">
            بياناتك بتستخدم للتوصيل بس. الدفع عند الاستلام متاح، والكارت لما بوابة Paymob تتضبط.
          </p>
        </div>

        <div className="st-form">
          <div className="st-field st-field--full">
            <label className="st-label" htmlFor="co-name">
              الاسم بالكامل
            </label>
            <input
              id="co-name"
              className="st-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="مثال: أحمد سيد"
              required
            />
          </div>
          <div className="st-field">
            <label className="st-label" htmlFor="co-phone">
              الموبايل
            </label>
            <input
              id="co-phone"
              className="st-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              inputMode="numeric"
              placeholder="01xxxxxxxxx"
              required
            />
          </div>
          <div className="st-field">
            <label className="st-label" htmlFor="co-email">
              الإيميل (اختياري)
            </label>
            <input
              id="co-email"
              className="st-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="name@example.com"
            />
          </div>
          <div className="st-field">
            <label className="st-label" htmlFor="co-city">
              المحافظة
            </label>
            <select id="co-city" className="st-select" value={city} onChange={(e) => setCity(e.target.value)}>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="st-field">
            <label className="st-label" htmlFor="co-notes">
              ملاحظات (اختياري)
            </label>
            <input
              id="co-notes"
              className="st-input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="اللون، الوقت المناسب، أي حاجة"
            />
          </div>
          <div className="st-field st-field--full">
            <label className="st-label" htmlFor="co-address">
              العنوان بالتفصيل
            </label>
            <textarea
              id="co-address"
              className="st-textarea"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              autoComplete="street-address"
              placeholder="الشارع، رقم العمارة، الدور، علامة مميزة"
              required
            />
          </div>
          <div className="st-hp" aria-hidden="true">
            <label>
              Company
              <input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
            </label>
          </div>
        </div>

        <div className="pdp-label" style={{ marginTop: 26 }}>
          <span>طريقة الدفع</span>
          <span style={{ color: 'var(--steel)' }}>PAYMENT</span>
        </div>
        <div className="st-pay" role="group" aria-label="طريقة الدفع">
          <button
            type="button"
            className="st-pay-opt"
            aria-pressed={method === 'COD'}
            onClick={() => setMethod('COD')}
          >
            <span className="st-pay-dot" />
            <span>
              الدفع عند الاستلام
              <small>
                {shipping === 0 ? 'تدفع كاش للمندوب لما الطلب يوصل. الشحن مجاني على السلة دي.' : `تدفع كاش للمندوب لما الطلب يوصل. +${egp(shipping)} شحن.`}
              </small>
            </span>
          </button>
          <button
            type="button"
            className="st-pay-opt"
            aria-pressed={method === 'CARD'}
            disabled={!cardEnabled}
            onClick={() => cardEnabled && setMethod('CARD')}
          >
            <span className="st-pay-dot" />
            <span>
              كارت (Paymob)
              <small>
                {cardEnabled
                  ? 'فيزا / ماستركارد — الصفحة الآمنة بتفتح بعد تأكيد الطلب.'
                  : 'هيتفعّل قريبًا — استخدم الدفع عند الاستلام دلوقتي.'}
              </small>
            </span>
          </button>
        </div>

        {error && <div className="st-error">{error}</div>}

        <button className="st-btn st-btn--block" type="submit" disabled={busy} style={{ marginTop: 18 }}>
          {busy ? 'جاري تأكيد الطلب…' : `أكد الطلب — ${egp(total)}`}
        </button>
        <p className="st-note">
          بالضغط على «أكد الطلب» أنت موافق على الشروط: استبدال خلال 14 يوم، والشحن بيتحسب حسب المحافظة.
        </p>
      </div>

      <aside className="st-summary">
        <h2 className="st-h2">طلبك</h2>
        {lines.map((l) => (
          <div className="st-sum-row" key={`${l.productId}|${l.size}|${l.color || ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="sum-thumb" src={l.image} alt="" />
            <span>
              {l.name} × {l.qty}
              <br />
              <span style={{ fontFamily: 'var(--mono)', fontSize: 8, letterSpacing: '.12em' }}>
                SIZE {l.size}
                {l.color ? ` · ${colorName(l.color)}` : ''}
              </span>
            </span>
            <b>{egp(l.price * l.qty)}</b>
          </div>
        ))}
        <div className="st-sum-row">
          <span>الإجمالي الفرعي</span>
          <b>{egp(subtotal)}</b>
        </div>
        <div className="st-sum-row">
          <span>الشحن — {city}</span>
          <b>{shipping === 0 ? 'FREE' : egp(shipping)}</b>
        </div>
        <div className="st-sum-total">
          <span>{EGP.format(total)}</span>
          <small>EGP</small>
        </div>
        <Link className="st-link" href="/cart">
          تعديل السلة
        </Link>
        <p className="st-note">توصيل 24–48 ساعة داخل القاهرة والجيزة، وباقي المحافظات 2–4 أيام.</p>
      </aside>
    </form>
  );
}
