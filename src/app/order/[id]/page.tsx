import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import { prisma } from '@/lib/db';
import { EGP, egp } from '@/lib/money';

export const dynamic = 'force-dynamic';

const STATUS_AR: Record<string, string> = {
  PLACED: 'اتسجل',
  CONFIRMED: 'اتأكد',
  SHIPPED: 'اتشحن',
  DELIVERED: 'اتسلم',
  CANCELLED: 'اتلغى',
  AWAITING_PAYMENT: 'مستني الدفع',
};

const PAY_AR: Record<string, string> = {
  UNPAID: 'غير مدفوع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REFUNDED: 'مترجع',
};

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ card?: string }>;
}) {
  const { id } = await params;
  const { card } = await searchParams;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) notFound();

  const paid = order.paymentStatus === 'PAID';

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
                {order.paymentMethod === 'COD' ? 'CASH ON DELIVERY' : 'CARD / PAYMOB'}
              </span>
            </div>
            {card === 'failed' && (
              <div className="st-error" style={{ marginTop: 14 }}>
                بوابة الدفع مش متاحة دلوقتي فالطلب اتحول للدفع عند الاستلام. لو حصل خصم، كلّمنا.
              </div>
            )}
          </div>

          <p className="st-lead">
            تمام يا {order.customerName.split(' ')[0]} — طلبك وصل. هنتواصل معاك على {order.phone} لتأكيد
            التوصيل. التوصيل 24–48 ساعة داخل القاهرة والجيزة، وباقي المحافظات 2–4 أيام عمل.
          </p>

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
                {order.paymentMethod === 'COD' ? 'الدفع عند الاستلام' : 'كارت / Paymob'}
                <br />
                {PAY_AR[order.paymentStatus] || order.paymentStatus}
              </dd>
            </div>
            <div>
              <dt>الموبايل</dt>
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
            {order.items.map((it) => (
              <div className="st-order-line" key={it.id}>
                {it.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.image} alt={it.name} />
                ) : (
                  <div className="st-order-line" />
                )}
                <div>
                  <div className="st-line-name">{it.name}</div>
                  <div className="st-line-sub">
                    SIZE {it.size} · QTY {it.qty} · {egp(it.price)}
                  </div>
                </div>
                <div className="st-price">{egp(it.price * it.qty)}</div>
              </div>
            ))}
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
              كمّل تسوق
            </Link>
            <Link className="st-btn st-btn--ghost" href="/">
              صفحة الدروب
            </Link>
          </div>
          <p className="st-note">
            احتفظ برقم الطلب {order.number}. لأي استفسار كلّمنا على واتساب وابعت الرقم.
          </p>
        </div>
      </div>
    </div>
  );
}
