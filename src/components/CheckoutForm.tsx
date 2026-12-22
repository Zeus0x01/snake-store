'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cartSubtotal, clearCart, getCart, getCartToken, subscribeCart, type CartLine } from '@/lib/cart-client';
import { EGP, egp, shippingFor, type ShippingConfig } from '@/lib/money';
import { colorName } from '@/lib/colors';
import { getAttribution, trackMetaEvent } from '@/lib/meta-client';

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

function shippingForCfg(city: string, subtotal: number, cfg: ShippingConfig) {
  return shippingFor(city, subtotal, cfg);
}

type AppliedCoupon = {
  code: string;
  automatic: boolean;
  discountAmount: number;
  shippingDiscount: number;
};

export default function CheckoutForm({
  instapayEnabled,
  codEnabled = false,
  shipping: shippingCfg = { cairo: 60, other: 90, freeOver: 2500 },
  checkoutNote = '',
  shippingInfo = '',
}: {
  instapayEnabled: boolean;
  codEnabled?: boolean;
  shipping?: ShippingConfig;
  checkoutNote?: string;
  shippingInfo?: string;
}) {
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
  const [paymentMethod, setPaymentMethod] = useState<'INSTAPAY' | 'COD'>('INSTAPAY');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [autoCoupon, setAutoCoupon] = useState<AppliedCoupon | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponMsg, setCouponMsg] = useState('');
  const [couponError, setCouponError] = useState('');
  const initiateTrackedRef = useRef(false);

  useEffect(() => {
    setLines(getCart());
    return subscribeCart((next) => setLines(next));
  }, []);

  useEffect(() => {
    if (initiateTrackedRef.current || !lines || !lines.length) return;
    initiateTrackedRef.current = true;
    trackMetaEvent('InitiateCheckout', {
      content_type: 'product',
      content_ids: [...new Set(lines.map((l) => l.productId))],
      contents: lines.map((l) => ({ id: l.productId, quantity: l.qty, item_price: Number(l.price.toFixed(2)) })),
      num_items: lines.reduce((sum, l) => sum + l.qty, 0),
      value: Number((Number((lines || []).reduce((sum, l) => sum + l.price * l.qty, 0)) || 0).toFixed(2)),
      currency: 'EGP',
    });
  }, [lines]);

  const cartKey = useMemo(
    () => (lines || []).map((l) => `${l.productId}|${l.size}|${l.color || ''}|${l.qty}`).join(';'),
    [lines],
  );

  useEffect(() => {
    setAppliedCoupon(null);
    setAutoCoupon(null);
    setCouponMsg('');
  }, [cartKey]);

  const subtotal = useMemo(() => (lines ? cartSubtotal(lines) : 0), [lines]);
  const shipping = useMemo(
    () => (lines?.length ? shippingForCfg(city, subtotal, shippingCfg) : 0),
    [city, subtotal, lines, shippingCfg],
  );
  const activeCoupon = appliedCoupon ?? autoCoupon;
  const discountAmount = activeCoupon?.discountAmount || 0;
  const shippingDiscount = activeCoupon?.shippingDiscount || 0;
  const total = Math.max(0, subtotal - discountAmount + shipping - shippingDiscount);
  const whatsapp = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  const waHref =
    whatsapp.length >= 10
      ? `https://wa.me/${whatsapp}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار بخصوص الدفع عبر InstaPay')}`
      : null;
  const methodAvailable = paymentMethod === 'COD' ? codEnabled : instapayEnabled;

  useEffect(() => {
    if (!lines?.length) {
      setAutoCoupon(null);
      return;
    }
    if (appliedCoupon) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/discounts/validate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            items: lines.map((l) => ({ productId: l.productId, size: l.size, qty: l.qty })),
            phone: phone.trim(),
            city,
            shipping,
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (
          res.ok &&
          data.ok &&
          data.automatic &&
          (Number(data.discountAmount) > 0 || Number(data.shippingDiscount) > 0)
        ) {
          setAutoCoupon({
            code: String(data.discountCode || data.code || ''),
            automatic: true,
            discountAmount: Number(data.discountAmount) || 0,
            shippingDiscount: Number(data.shippingDiscount) || 0,
          });
        } else {
          setAutoCoupon(null);
        }
      } catch {
        if (!cancelled) setAutoCoupon(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [lines, phone, city, shipping, appliedCoupon]);

  useEffect(() => {
    if (!appliedCoupon) return;
    setAppliedCoupon(null);
    setCouponMsg('');
    setCouponError('');
    // Re-validate explicitly after phone/city changes; server totals are authoritative.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, phone]);

  async function applyCoupon() {
    const code = couponCode.trim().toUpperCase();
    if (!code) return;
    if (!lines?.length) return;
    setCouponBusy(true);
    setCouponError('');
    setCouponMsg('');
    try {
      const res = await fetch('/api/discounts/validate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code,
          phone: phone.trim(),
          city,
          shipping,
          items: lines.map((l) => ({ productId: l.productId, size: l.size, qty: l.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAppliedCoupon(null);
        setCouponError(data.error || 'كود الخصم غير صالح');
      } else {
        const discountAmount = Number(data.discountAmount) || 0;
        const shippingDiscount = Number(data.shippingDiscount) || 0;
        const label = String(data.discountCode || data.code || code);
        setAppliedCoupon({
          code: label,
          automatic: Boolean(data.automatic),
          discountAmount,
          shippingDiscount,
        });
        setCouponCode(label);
        const shippingPart = shippingDiscount > 0 ? ` + خصم شحن ${egp(shippingDiscount)}` : '';
        setCouponMsg(`تم تطبيق الكوبون ${label} — خصم ${egp(discountAmount)}${shippingPart}`);
      }
    } catch {
      setCouponError('تعذّر التحقق من الكوبون — يرجى المحاولة مرة أخرى.');
    } finally {
      setCouponBusy(false);
    }
  }

  function removeCoupon() {
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponMsg('');
    setCouponError('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!lines?.length) {
      setError('السلة فارغة.');
      return;
    }
    if (trap) return;
    if (paymentMethod === 'INSTAPAY' && !instapayEnabled) {
      setError('الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا عبر واتساب.');
      return;
    }
    if (paymentMethod === 'COD' && !codEnabled) {
      setError('الدفع عند الاستلام غير متاح حاليًا.');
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
          paymentMethod,
          discountCode: appliedCoupon?.code || undefined,
          items: lines.map((l) => ({ productId: l.productId, size: l.size, color: l.color || '', qty: l.qty })),
          attribution: getAttribution(),
          cartToken: getCartToken(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'تعذّر تأكيد الطلب — يرجى المحاولة مرة أخرى.');
        setBusy(false);
        return;
      }
      trackMetaEvent(
        'Purchase',
        {
          content_type: 'product',
          content_ids: [...new Set(lines.map((l) => l.productId))],
          contents: lines.map((l) => ({ id: l.productId, quantity: l.qty, item_price: Number(l.price.toFixed(2)) })),
          num_items: lines.reduce((sum, l) => sum + l.qty, 0),
          value: Number((Number(data.total) || 0).toFixed(2)),
          currency: 'EGP',
          order_id: data.number,
        },
        { eventID: `purchase_${data.orderId}` },
      );
      setDone(true);
      clearCart();
      const tokenQuery = data.accessToken ? `?t=${encodeURIComponent(data.accessToken)}` : '';
      router.push(`/order/${data.orderId}${tokenQuery}`);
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
        <div className={`st-pay${codEnabled ? '' : ' st-pay--single'}`} role="group" aria-label="طريقة الدفع">
          <button
            type="button"
            className={`st-pay-opt${paymentMethod === 'INSTAPAY' ? ' is-selected' : ''}`}
            aria-pressed={paymentMethod === 'INSTAPAY'}
            disabled={!instapayEnabled}
            onClick={() => setPaymentMethod('INSTAPAY')}
          >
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
          {codEnabled && (
            <button
              type="button"
              className={`st-pay-opt${paymentMethod === 'COD' ? ' is-selected' : ''}`}
              aria-pressed={paymentMethod === 'COD'}
              onClick={() => setPaymentMethod('COD')}
            >
              <span className="st-pay-dot" />
              <span>
                الدفع عند الاستلام
                <small>تُسدد قيمة الطلب نقدًا عند التسليم.</small>
              </span>
            </button>
          )}
        </div>

        {!methodAvailable && (
          <div className="st-error">
            طريقة الدفع المختارة غير متاحة حاليًا، ولا يمكن تأكيد الطلب حتى يتم تفعيلها.{' '}
            {waHref && (
              <a href={waHref} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                تواصل معنا عبر واتساب
              </a>
            )}
          </div>
        )}

        <div className="pdp-label" style={{ marginTop: 26 }}>
          <span>كود الخصم</span>
          <span style={{ color: 'var(--steel)' }}>PROMO CODE</span>
        </div>
        {appliedCoupon ? (
          <div className="st-sum-row" style={{ alignItems: 'center' }}>
            <span>
              الكوبون المطبق: <b dir="ltr">{appliedCoupon.code}</b>
              {appliedCoupon.shippingDiscount > 0 ? ` + خصم شحن ${egp(appliedCoupon.shippingDiscount)}` : ''}
            </span>
            <button type="button" className="st-btn st-btn--ghost" style={{ padding: '6px 12px', fontSize: 10 }} onClick={removeCoupon}>
              إزالة
            </button>
          </div>
        ) : (
          <>
            {autoCoupon && (
              <div className="st-sum-row" style={{ alignItems: 'center' }}>
                <span>
                  خصم تلقائي مطبق: <b dir="ltr">{autoCoupon.code || 'عرض تلقائي'}</b>
                  {autoCoupon.shippingDiscount > 0 ? ` + خصم شحن ${egp(autoCoupon.shippingDiscount)}` : ''}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
              <input
                className="st-input"
                style={{ flex: 1, direction: 'ltr', textTransform: 'uppercase' }}
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="SNAKE10"
                aria-label="كود الخصم"
              />
              <button type="button" className="st-btn st-btn--ghost" style={{ paddingInline: 18 }} onClick={applyCoupon} disabled={couponBusy || !couponCode.trim()}>
                {couponBusy ? 'جاري التحقق…' : 'تطبيق'}
              </button>
            </div>
          </>
        )}
        {couponError && <div className="st-error">{couponError}</div>}
        {couponMsg && !couponError && <p className="st-note" style={{ color: 'var(--paid, #1f7a4d)' }}>{couponMsg}</p>}

        {error && <div className="st-error">{error}</div>}

        <button
          className="st-btn st-btn--block"
          type="submit"
          disabled={busy || !methodAvailable}
          style={{ marginTop: 18 }}
        >
          {busy ? 'جاري تأكيد الطلب…' : `تأكيد الطلب — ${egp(total)}`}
        </button>
        <p className="st-note">
          {checkoutNote ||
            'بالضغط على «تأكيد الطلب» أنت توافق على سياسة الاستبدال خلال 14 يومًا، ويُحدد الشحن حسب المحافظة. يُسجّل الطلب بحالة «بانتظار الدفع» ولا يتأكد تلقائيًا.'}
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
        {discountAmount > 0 && (
          <div className="st-sum-row">
            <span>
              الخصم {activeCoupon ? `(${activeCoupon.automatic ? 'تلقائي' : activeCoupon.code})` : ''}
            </span>
            <b>− {egp(discountAmount)}</b>
          </div>
        )}
        <div className="st-sum-row">
          <span>الشحن — {city}</span>
          <b>{shipping === 0 ? 'FREE' : egp(shipping)}</b>
        </div>
        {shippingDiscount > 0 && (
          <div className="st-sum-row">
            <span>
              خصم الشحن {activeCoupon ? `(${activeCoupon.automatic ? 'تلقائي' : activeCoupon.code})` : ''}
            </span>
            <b>− {egp(shippingDiscount)}</b>
          </div>
        )}
        <div className="st-sum-total">
          <span>{EGP.format(total)}</span>
          <small>EGP</small>
        </div>
        <Link className="st-link" href="/cart">
          تعديل السلة
        </Link>
        <p className="st-note">
          {shippingInfo || 'توصيل خلال 24–48 ساعة داخل القاهرة والجيزة، و2–4 أيام عمل لباقي المحافظات.'}
        </p>
      </aside>
    </form>
  );
}
