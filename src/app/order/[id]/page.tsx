import fs from 'node:fs';
import path from 'node:path';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import CopyButton from '@/components/CopyButton';
import PaymentProofForm from '@/components/PaymentProofForm';
import { prisma } from '@/lib/db';
import { EGP, egp } from '@/lib/money';
import { instapayConfig } from '@/lib/instapay';
import { getTelegramConfig } from '@/server/telegram';
import { getOrCreateOrderTelegramLink } from '@/server/payment-telegram';
import { telegramDeepLink } from '@/lib/payment-telegram';
import { TelegramPaymentPanel } from '@/components/TelegramPaymentPanel';
import { OrderPaymentPoller } from '@/components/OrderPaymentPoller';
import { ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/order-status';
import { trackingUrl } from '@/lib/operations';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'تفاصيل الطلب — SNAKE',
  robots: { index: false, follow: false },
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

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: 'تم استلام الطلب',
  STATUS_CHANGED: 'تحديث حالة الطلب',
  PAYMENT_STATUS_CHANGED: 'تحديث حالة الدفع',
  PAYMENT_PROOF_SUBMITTED: 'تم إرسال إثبات الدفع',
  PAYMENT_VERIFIED: 'تم تأكيد الدفع',
  SHIPPING_UPDATED: 'تحديث بيانات الشحن',
  STATUS_OVERRIDE: 'تحديث حالة الطلب',
};

const FALLBACK_IMAGE = '/img/brand/snake-logo-white-mark.png';

function imageAvailable(src: string | null): boolean {
  if (!src) return false;
  if (/^https?:\/\//i.test(src) || src.startsWith('data:')) return true;
  if (!src.startsWith('/')) return false;
  try {
    return fs.existsSync(path.join(process.cwd(), 'public', src));
  } catch {
    return false;
  }
}

function fmtDateTime(d: Date) {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

const SUB_STATUS_LABELS: Record<string, string> = {
  PAYMENT_SUBMITTED: 'بانتظار المراجعة',
  UNDER_VERIFICATION: 'قيد المراجعة',
  VERIFIED: 'تم التأكيد',
  REJECTED: 'مرفوض',
};

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const { id } = await params;
  const { t } = await searchParams;
  const token = (t || '').trim();

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      items: true,
      paymentSubmissions: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          reference: true,
          amount: true,
          status: true,
          note: true,
          submittedAt: true,
          verifiedAt: true,
          rejectionReason: true,
        },
      },
      events: {
        where: { visibility: 'CUSTOMER' },
        orderBy: { createdAt: 'desc' },
        take: 20,
      },
    },
  });
  if (!order) notFound();
  if (order.accessToken && order.accessToken !== token) notFound();

  const providers = await prisma.shippingProvider
    .findMany({ where: { active: true }, select: { code: true, name: true, trackingUrlTemplate: true } })
    .catch(() => []);
  const providerKey = String(order.shippingProvider || '').trim().toLowerCase();
  const matchedProvider = providerKey
    ? providers.find((p) => p.code.toLowerCase() === providerKey || p.name.trim().toLowerCase() === providerKey) || null
    : null;
  const trackingHref = trackingUrl(matchedProvider?.trackingUrlTemplate, order.trackingNumber);
  const inDelivery = ['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status);
  const paid = order.paymentStatus === 'PAID';
  const cancelled = order.status === 'CANCELLED';
  const showInstapay = order.paymentMethod === 'INSTAPAY' && !paid && !cancelled && order.paymentStatus !== 'REFUNDED';
  const underReview = ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'].includes(order.paymentStatus);
  const canSubmitProof = ['UNPAID', 'REJECTED', 'FAILED'].includes(order.paymentStatus);
  const tgConfig = showInstapay ? getTelegramConfig() : null;
  const tgLink = tgConfig ? await getOrCreateOrderTelegramLink(order.id) : null;
  const tgDeepLink = tgConfig && tgLink ? telegramDeepLink(tgConfig.username, tgLink.token) : null;
  const payConfig = showInstapay && canSubmitProof && !tgConfig ? instapayConfig() : null;
  const latestSubmission = order.paymentSubmissions[0] || null;
  const lastRejection =
    latestSubmission?.rejectionReason || (order.paymentStatus === 'REJECTED' || order.paymentStatus === 'FAILED' ? 'لم يتم توثيق التحويل' : '');

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main id="main-content" className="st-wrap">
        <div className="st-order">
          <div className="st-order-head">
            <div className="st-kicker">ORDER RECEIVED / SNAKE DROP 01</div>
            <div className="st-number">{order.number}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <span className="st-status">{ORDER_STATUS_LABELS[order.status] || order.status}</span>
              <span className={`st-status ${paid ? 'st-status--paid' : ''}`}>
                {PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}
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

          {showInstapay && (
            <>
              <OrderPaymentPoller orderId={order.id} token={token} active initialPaymentStatus={order.paymentStatus} initialLinkState={tgLink?.state ?? null} />
              <div className="st-pay-instapay">
              <div className="st-pay-instapay-top">
                <span className="st-kicker">PAYMENT / INSTAPAY</span>
                <span dir="ltr">{EGP.format(order.total)} EGP</span>
              </div>

              {underReview ? (
                <>
                  <div className="st-alert-inline" style={{ marginBottom: 12 }}>
                    تم استلام بيانات التحويل وهي الآن قيد المراجعة من فريق SNAKE. سنؤكد الطلب بعد التحقق من الدفع.
                  </div>
                  {latestSubmission && (
                    <p className="st-note" style={{ marginTop: 0 }}>
                      مرجع التحويل: <b dir="ltr">{latestSubmission.reference || '—'}</b> · تاريخ الإرسال:{' '}
                      <span dir="ltr">{fmtDateTime(latestSubmission.submittedAt)}</span>
                    </p>
                  )}
                  {tgConfig && tgDeepLink && (
                    <TelegramPaymentPanel orderNumber={order.number} total={order.total} instapay={instapayConfig()} deepLink={tgDeepLink} linkState={tgLink?.state ?? null} botUsername={tgConfig.username} />
                  )}
                </>
              ) : (
                <>
                  {tgConfig && tgDeepLink && (
                    <TelegramPaymentPanel orderNumber={order.number} total={order.total} instapay={instapayConfig()} deepLink={tgDeepLink} linkState={tgLink?.state ?? null} botUsername={tgConfig.username} />
                  )}

                  {(order.paymentStatus === 'REJECTED' || order.paymentStatus === 'FAILED') && (
                    <div className="st-error">
                      تعذّر توثيق الدفعة السابقة{lastRejection ? `: ${lastRejection}` : ''}. يرجى مراجعة البيانات
                      وإعادة إرسال إثبات التحويل الصحيح.
                    </div>
                  )}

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
                        <li>أرسل مرجع عملية التحويل (وصورة الإثبات إن أمكن) من النموذج بالأسفل.</li>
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
                        <li>أرسل مرجع عملية التحويل (وصورة الإثبات إن أمكن) من النموذج بالأسفل.</li>
                      </ol>
                      <a className="st-btn st-btn--block" href={payConfig.url}>
                        ادفع {egp(order.total)} عبر InstaPay ↗
                      </a>
                    </>
                  )}

                  {!payConfig && !instapayConfig() && (
                    <div className="st-error">
                      الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا لإكمال الطلب.
                    </div>
                  )}

                  <PaymentProofForm orderId={order.id} token={token} amount={order.total} />
                </>
              )}
            </div>
            </>
          )}

          {paid && (
            <div className="st-alert-inline" style={{ marginBottom: 18, borderColor: 'var(--paid, #1f7a4d)' }}>
              تم تأكيد الدفع{order.paymentVerifiedAt ? ` بتاريخ ${fmtDateTime(order.paymentVerifiedAt)}` : ''}. شكرًا لك!
            </div>
          )}

          {(order.trackingNumber || order.shippingProvider || order.estimatedDelivery || inDelivery) && (
            <div className="st-pay-instapay">
              <div className="st-pay-instapay-top">
                <span className="st-kicker">SHIPPING / TRACKING</span>
                <span dir="ltr">{order.trackingNumber || (inDelivery ? 'SNAKE DELIVERY' : '—')}</span>
              </div>
              {order.trackingNumber && (
                <div className="st-pay-address">
                  <div>
                    <span className="st-kicker">TRACKING NUMBER</span>
                    <code dir="ltr">{order.trackingNumber}</code>
                  </div>
                  <CopyButton value={order.trackingNumber} label="نسخ رقم التتبع" />
                </div>
              )}
              <p className="st-note">
                {order.shippingProvider
                  ? `شركة الشحن: ${order.shippingProvider}`
                  : inDelivery
                    ? 'التوصيل: فريق SNAKE'
                    : ''}
                {(order.shippingProvider || inDelivery) && order.estimatedDelivery ? ' · ' : ''}
                {order.estimatedDelivery ? `التسليم المتوقع: ${fmtDateTime(order.estimatedDelivery)}` : ''}
              </p>
              {order.deliveryNotes && <p className="st-note">{order.deliveryNotes}</p>}
              {trackingHref && order.trackingNumber && (
                <a className="st-btn st-btn--ghost" href={trackingHref} target="_blank" rel="noreferrer" style={{ marginTop: 10 }}>
                  تتبع الشحنة لدى شركة الشحن ↗
                </a>
              )}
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
                {PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}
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
                {fmtDateTime(order.createdAt)}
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
            {order.discountAmount > 0 && (
              <div className="st-sum-row">
                <span>الخصم{order.couponCode ? ` (${order.couponCode})` : ''}</span>
                <b>− {egp(order.discountAmount)}</b>
              </div>
            )}
            <div className="st-sum-row">
              <span>الشحن</span>
              <b>{order.shipping === 0 ? 'FREE' : egp(order.shipping)}</b>
            </div>
            <div className="st-sum-total">
              <span>{EGP.format(order.total)}</span>
              <small>EGP</small>
            </div>
          </div>

          {order.paymentSubmissions.length > 0 && (
            <div style={{ marginTop: 26 }}>
              <div className="pdp-label">
                <span>سجل إثباتات الدفع</span>
                <span style={{ color: 'var(--steel)' }}>PAYMENT SUBMISSIONS</span>
              </div>
              <div className="st-stack">
                {order.paymentSubmissions.map((sub) => (
                  <div key={sub.id} className="st-sum-row" style={{ alignItems: 'flex-start', gap: 12 }}>
                    <span>
                      <b dir="ltr">{sub.reference || '—'}</b>
                      <br />
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 9, letterSpacing: '.12em', color: 'var(--steel)' }}>
                        {fmtDateTime(sub.submittedAt)} · {egp(sub.amount)}
                      </span>
                      {sub.rejectionReason && (
                        <>
                          <br />
                          <span style={{ color: 'var(--danger, #e05656)' }}>سبب الرفض: {sub.rejectionReason}</span>
                        </>
                      )}
                    </span>
                    <span className="st-status">{SUB_STATUS_LABELS[sub.status] || sub.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {order.events.length > 0 && (
            <div style={{ marginTop: 26 }}>
              <div className="pdp-label">
                <span>تحديثات الطلب</span>
                <span style={{ color: 'var(--steel)' }}>ORDER TIMELINE</span>
              </div>
              <div className="st-stack">
                {order.events.map((ev) => (
                  <div key={ev.id} className="st-sum-row" style={{ alignItems: 'flex-start', gap: 12 }}>
                    <span>
                      <b>
                        {EVENT_LABELS[ev.type] || ev.type}
                        {ev.type === 'STATUS_CHANGED' && ev.toStatus ? ` — ${ORDER_STATUS_LABELS[ev.toStatus] || ev.toStatus}` : ''}
                      </b>
                      {ev.note && (
                        <>
                          <br />
                          <span style={{ color: 'var(--steel)', fontSize: 12 }}>{ev.note}</span>
                        </>
                      )}
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 9, color: 'var(--steel)', whiteSpace: 'nowrap' }}>
                      {fmtDateTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 22 }}>
            <Link className="st-btn" href="/shop">
              متابعة التسوق
            </Link>
            <Link className="st-btn st-btn--ghost" href="/">
              الصفحة الرئيسية
            </Link>
          </div>
          <p className="st-note">
            احتفظ برابط صفحة الطلب ورقم الطلب {order.number} للرجوع إليه عند الاستفسار عن حالة الطلب. يمكنك أيضًا
            التتبع برقم الطلب والهاتف من صفحة تتبع الطلب.
          </p>
        </div>
      </main>
    </div>
  );
}
