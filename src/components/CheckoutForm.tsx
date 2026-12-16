'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cartSubtotal, clearCart, getCart, subscribeCart, type CartLine } from '@/lib/cart-client';
import { EGP, egp, shippingFor } from '@/lib/money';
import { colorName } from '@/lib/colors';

const FALLBACK_IMAGE = '/img/brand/snake-logo-white-mark.png';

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

export default function CheckoutForm({ instapayEnabled }: { instapayEnabled: boolean }) {
  const router = useRouter();
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('القاهرة');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [trap, setTrap] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setLines(getCart());
    return subscribeCart((next) => setLines(next));
  }, []);

  const subtotal = useMemo(() => (lines ? cartSubtotal(lines) : 0), [lines]);
  const shipping = useMemo(() => (lines?.length ? shippingFor(city, subtotal) : 0), [city, subtotal, lines]);
  const total = subtotal + shipping;
  const whatsapp = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  const waHref =
    whatsapp.length >= 10
      ? `https://wa.me/${whatsapp}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار بخصوص الدفع عبر InstaPay')}`
      : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!lines?.length) {
      setError('السلة فارغة.');
      return;
    }
    if (trap) return;
    if (!instapayEnabled) {
      setError('الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا عبر واتساب.');
      return;
    }
    if (!/^01[0125]\d{8}$/.test(phone.replace(/\s|-/g, ''))) {
      setError('رقم الهاتف يجب أن يبدأ بـ 01 وأن يكون 11 رقمًا.');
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
          paymentMethod: 'INSTAPAY',
          items: lines.map((l) => ({ productId: l.productId, size: l.size, color: l.color || '', qty: l.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'تعذّر تأكيد الطلب — يرجى المحاولة مرة أخرى.');
        setBusy(false);
        return;
      }
      setDone(true);
      clearCart();
      router.push(`/order/${data.orderId}`);
    } catch {
      setError('تعذّر الاتصال بالخادم — يرجى التحقق من الاتصال والمحاولة مرة أخرى.');
      setBusy(false);
    }
  }

  if (lines === null) return <div className="st-empty">جاري التحميل…</div>;

  if (done) {
    return (
      <div className="st-empty">
        <h2>جارٍ تحويلك إلى صفحة الطلب…</h2>
        <p>ستظهر في صفحة الطلب تعليمات الدفع عبر InstaPay.</p>
      </div>
    );
  }

  if (!lines.length) {
    return (
      <div className="st-empty">
        <h2>السلة فارغة</h2>
        <p>أضف قطعة واحدة على الأقل قبل إتمام الطلب.</p>
        <Link className="st-btn" href="/shop">
          استعرض المجموعة
        </Link>
      </div>
    );
  }

  return (
    <form className="st-two" onSubmit={submit} noValidate>
      <div>
        <div className="st-section" style={{ paddingTop: 0 }}>
          <div className="st-kicker">CHECKOUT / 01</div>
          <h1 className="st-h1">إتمام الطلب.</h1>
          <p className="st-lead">
            نستخدم بياناتك لتجهيز الطلب والتوصيل فقط. الدفع عبر InstaPay فقط: بعد تأكيد الطلب ستنتقل إلى صفحة
            الطلب لعرض تعليمات التحويل.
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
              رقم الهاتف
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
              البريد الإلكتروني (اختياري)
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
              placeholder="ملاحظات التوصيل، رقم عملية InstaPay"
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
              placeholder="الشارع، رقم العقار، الدور، علامة مميزة"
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
        <div className="st-pay st-pay--single" role="group" aria-label="طريقة الدفع">
          <button type="button" className="st-pay-opt" aria-pressed="true" disabled={!instapayEnabled}>
            <span className="st-pay-dot" />
            <span>
              InstaPay
              <small>
                {instapayEnabled
                  ? 'حوّل المبلغ عبر تطبيق InstaPay بعد تأكيد الطلب. يبقى الطلب بحالة «بانتظار الدفع» حتى نراجع التحويل ونؤكده يدويًا.'
                  : 'الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا عبر واتساب.'}
              </small>
            </span>
          </button>
        </div>

        {!instapayEnabled && (
          <div className="st-error">
            الدفع عبر InstaPay غير متاح حاليًا، ولا يمكن تأكيد الطلب حتى يتم تفعيله.{' '}
            {waHref && (
              <a href={waHref} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                تواصل معنا عبر واتساب
              </a>
            )}
          </div>
        )}

        {error && <div className="st-error">{error}</div>}

        <button
          className="st-btn st-btn--block"
          type="submit"
          disabled={busy || !instapayEnabled}
          style={{ marginTop: 18 }}
        >
          {busy ? 'جاري تأكيد الطلب…' : `تأكيد الطلب — ${egp(total)}`}
        </button>
        <p className="st-note">
          بالضغط على «تأكيد الطلب» أنت توافق على سياسة الاستبدال خلال 14 يومًا، ويُحدد الشحن حسب المحافظة. يُسجّل
          الطلب بحالة «بانتظار الدفع» ولا يتأكد تلقائيًا.
        </p>
      </div>

      <aside className="st-summary">
        <h2 className="st-h2">ملخص الطلب</h2>
        {lines.map((l) => (
          <div className="st-sum-row" key={`${l.productId}|${l.size}|${l.color || ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="sum-thumb"
              src={l.image || FALLBACK_IMAGE}
              alt=""
              onError={(e) => {
                if (e.currentTarget.src.endsWith(FALLBACK_IMAGE)) return;
                e.currentTarget.src = FALLBACK_IMAGE;
                e.currentTarget.style.objectFit = 'contain';
                e.currentTarget.style.padding = '6px';
                e.currentTarget.style.background = '#111';
              }}
            />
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
        <p className="st-note">توصيل خلال 24–48 ساعة داخل القاهرة والجيزة، و2–4 أيام عمل لباقي المحافظات.</p>
      </aside>
    </form>
  );
}
