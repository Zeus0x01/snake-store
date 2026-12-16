import fs from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import CopyButton from '@/components/CopyButton';
import { prisma } from '@/lib/db';
import { EGP, egp } from '@/lib/money';
import { instapayConfig } from '@/lib/instapay';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'تفاصيل الطلب — SNAKE',
  robots: { index: false, follow: false },
};

const STATUS_AR: Record<string, string> = {
  PLACED: 'تم التسجيل',
  CONFIRMED: 'تم التأكيد',
  SHIPPED: 'تم الشحن',
  DELIVERED: 'تم التوصيل',
  CANCELLED: 'ملغي',
  AWAITING_PAYMENT: 'بانتظار الدفع',
};

const PAY_AR: Record<string, string> = {
  UNPAID: 'غير مدفوع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REFUNDED: 'مسترد',
};

const METHOD_EN: Record<string, string> = {
  INSTAPAY: 'INSTAPAY',
  COD: 'CASH ON DELIVERY',
  CARD: 'CARD',
  WALLET: 'MOBILE WALLET',
  PAYPAL: 'PAYPAL',
};

const METHOD_AR: Record<string, string> = {
  INSTAPAY: 'InstaPay',
  COD: 'الدفع عند الاستلام',
  CARD: 'بطاقة',
  WALLET: 'محفظة موبايل',
  PAYPAL: 'PayPal',
};

const FALLBACK_IMAGE = '/img/brand/snake-logo-white-mark.png';

function imageAvailable(src: string | null): boolean {
  if (!src) return false;
  if (/^https?:\/\//i.test(src)) return true;
  if (!src.startsWith('/')) return false;
  try {
    return fs.existsSync(path.join(process.cwd(), 'public', src));
  } catch {
    return false;
  }
}

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) notFound();

  const paid = order.paymentStatus === 'PAID';
  const awaitingInstapay =
    order.paymentMethod === 'INSTAPAY' && order.paymentStatus === 'UNPAID' && order.status !== 'CANCELLED';
  const payConfig = awaitingInstapay ? instapayConfig() : null;

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <div className="st-wrap">
        <div className="st-order">
          <div className="st-order-head">
            <div className="st-kicker">ORDER RECEIVED / SNAKE DROP 01</div>
            <div className="st-number">{order.number}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <span className="st-status">{STATUS_AR[order.status] || order.status}</span>
              <span className={`st-status ${paid ? 'st-status--paid' : ''}`}>
                {PAY_AR[order.paymentStatus] || order.paymentStatus}
              </span>
              <span className="st-status" style={{ borderColor: 'var(--line)', color: 'var(--steel)' }}>
                {METHOD_EN[order.paymentMethod] || order.paymentMethod}
              </span>
            </div>
          </div>

          <p className="st-lead">
            مرحبًا {order.customerName.split(' ')[0]}، تم استلام طلبك بنجاح. سنتواصل معك على {order.phone} لتأكيد
            التوصيل. مدة التجهيز 24–48 ساعة داخل القاهرة والجيزة، والتوصيل لباقي المحافظات خلال 2–4 أيام عمل.
          </p>

          {awaitingInstapay && (
            <div className="st-pay-instapay">
              <div className="st-pay-instapay-top">
                <span className="st-kicker">PAYMENT / INSTAPAY</span>
                <span dir="ltr">{EGP.format(order.total)} EGP</span>
              </div>

              {payConfig?.kind === 'handle' && (
                <>
                  <div className="st-pay-address">
                    <div>
                      <span className="st-kicker">INSTAPAY ADDRESS</span>
                      <code dir="ltr">{payConfig.handle}</code>
                    </div>
                    <CopyButton value={payConfig.handle} label="نسخ العنوان" />
                  </div>
                  <ol className="st-pay-steps">
                    <li>افتح تطبيق InstaPay واختر «تحويل».</li>
                    <li>
                      أدخل عنوان InstaPay أعلاه وحوّل مبلغ <b dir="ltr">{egp(order.total)}</b>.
                    </li>
                    <li>
                      اكتب رقم الطلب <b dir="ltr">{order.number}</b> في خانة الملاحظات.
                    </li>
                    <li>سنراجع التحويل ونؤكد الطلب يدويًا، ويمكنك متابعة حالته من صفحة تتبع الطلب.</li>
                  </ol>
                </>
              )}

              {payConfig?.kind === 'link' && (
                <>
                  <ol className="st-pay-steps">
                    <li>اضغط زر الدفع أدناه وحوّل المبلغ المطلوب عبر InstaPay.</li>
                    <li>
                      اكتب رقم الطلب <b dir="ltr">{order.number}</b> في خانة الملاحظات.
                    </li>
                    <li>سنراجع التحويل ونؤكد الطلب يدويًا بعد التحقق منه.</li>
                  </ol>
                  <a className="st-btn st-btn--block" href={payConfig.url}>
                    ادفع {egp(order.total)} عبر InstaPay ↗
                  </a>
                </>
              )}

              {!payConfig && (
                <div className="st-error">
                  الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا لإكمال الطلب.
                </div>
              )}

              <p className="st-note">
                لا يتأكد الطلب تلقائيًا بعد التحويل. يبقى الطلب بحالة «بانتظار الدفع» حتى نراجع التحويل ونؤكده
                يدويًا.
              </p>
            </div>
          )}

          <dl className="st-meta-grid">
            <div>
              <dt>التوصيل</dt>
              <dd>
                {order.address}
                <br />
                {order.city}
              </dd>
            </div>
            <div>
              <dt>الدفع</dt>
              <dd>
                {METHOD_AR[order.paymentMethod] || order.paymentMethod}
                <br />
                {PAY_AR[order.paymentStatus] || order.paymentStatus}
              </dd>
            </div>
            <div>
              <dt>الهاتف</dt>
              <dd dir="ltr" style={{ textAlign: 'end' }}>
                {order.phone}
              </dd>
            </div>
            <div>
              <dt>التاريخ</dt>
              <dd dir="ltr" style={{ textAlign: 'end' }}>
                {new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(order.createdAt)}
              </dd>
            </div>
            {order.notes && (
              <div className="st-field--full">
                <dt>ملاحظات</dt>
                <dd>{order.notes}</dd>
              </div>
            )}
          </dl>

          <div className="st-lines">
            {order.items.map((it) => {
              const fallback = !imageAvailable(it.image);
              return (
                <div className="st-order-line" key={it.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className={fallback ? 'st-order-thumb--fallback' : undefined}
                    src={fallback ? FALLBACK_IMAGE : (it.image as string)}
                    alt={it.name}
                  />
                  <div>
                    <div className="st-line-name">{it.name}</div>
                    <div className="st-line-sub">
                      SIZE {it.size} · QTY {it.qty} · {egp(it.price)}
                    </div>
                  </div>
                  <div className="st-price">{egp(it.price * it.qty)}</div>
                </div>
              );
            })}
          </div>

          <div style={{ maxWidth: 380, marginInlineStart: 'auto', marginTop: 16 }}>
            <div className="st-sum-row">
              <span>الإجمالي الفرعي</span>
              <b>{egp(order.subtotal)}</b>
            </div>
            <div className="st-sum-row">
              <span>الشحن</span>
              <b>{order.shipping === 0 ? 'FREE' : egp(order.shipping)}</b>
            </div>
            <div className="st-sum-total">
              <span>{EGP.format(order.total)}</span>
              <small>EGP</small>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 22 }}>
            <Link className="st-btn" href="/shop">
              متابعة التسوق
            </Link>
            <Link className="st-btn st-btn--ghost" href="/">
              الصفحة الرئيسية
            </Link>
          </div>
          <p className="st-note">
            احتفظ برقم الطلب {order.number} للرجوع إليه عند الاستفسار عن حالة الطلب.
          </p>
        </div>
      </div>
    </div>
  );
}
