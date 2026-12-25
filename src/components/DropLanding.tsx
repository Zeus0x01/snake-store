import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import CountdownTimer from '@/components/CountdownTimer';
import DropAccessForm from '@/components/DropAccessForm';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';
import type { DropVisibility } from '@/lib/drop-access';

type DropInfo = {
  id: string;
  slug: string;
  name: string;
  number: number;
  description: string | null;
  coverMediaId: string | null;
  releaseDate: string | null;
  earlyAccessAt: string | null;
  closeAt: string | null;
  requireAccessCode: boolean;
  status: string;
  publishedAt: string | null;
};

function safeMediaUrl(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'http:' || url.protocol === 'https:') return trimmed;
  } catch {
    return null;
  }
  return null;
}

const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: 'قريبًا',
  LIVE: 'متاح الآن',
  SOLD_OUT: 'نفدت الكمية',
  CLOSED: 'انتهى الدروب',
};

export default function DropLanding({
  drop,
  products,
  access,
  now,
}: {
  drop: DropInfo;
  products: PublicProduct[];
  access: DropVisibility;
  now: string;
}) {
  const cover = safeMediaUrl(drop.coverMediaId);
  const nowMs = new Date(now).getTime();
  const releaseMs = drop.releaseDate ? new Date(drop.releaseDate).getTime() : null;
  const earlyMs = drop.earlyAccessAt ? new Date(drop.earlyAccessAt).getTime() : null;
  const closeMs = drop.closeAt ? new Date(drop.closeAt).getTime() : null;
  const showReleaseCountdown = drop.status === 'SCHEDULED' && releaseMs !== null && releaseMs > nowMs;
  const showEarlyCountdown = drop.status === 'SCHEDULED' && earlyMs !== null && earlyMs > nowMs;
  const showCloseCountdown = closeMs !== null && closeMs > nowMs && ['LIVE', 'SOLD_OUT'].includes(drop.status);
  const showAccessForm =
    !access.visible &&
    (drop.requireAccessCode || (drop.status === 'SCHEDULED' && earlyMs !== null && earlyMs <= nowMs));
  const canShowProducts = access.visible && products.length > 0;
  const statusLabel = STATUS_LABEL[drop.status] || drop.status;

  return (
    <>
      <StoreHeader />
      <main id="main-content" className="drop-landing">
        <section className="drop-hero">
          {cover ? (
            <div className="drop-hero-media">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cover} alt={drop.name} fetchPriority="high" decoding="async" />
            </div>
          ) : null}
          <div className="drop-hero-copy">
            <span className="drop-kicker">SNAKE DROP {String(drop.number).padStart(2, '0')} · {statusLabel}</span>
            <h1>{drop.name}</h1>
            {drop.description ? <p>{drop.description}</p> : null}

            <div className="drop-countdowns">
              {showEarlyCountdown && drop.earlyAccessAt ? (
                <CountdownTimer target={drop.earlyAccessAt} label="الوصول المبكر" />
              ) : null}
              {showReleaseCountdown && drop.releaseDate ? (
                <CountdownTimer target={drop.releaseDate} label="موعد الإطلاق" />
              ) : null}
              {showCloseCountdown && drop.closeAt ? (
                <CountdownTimer target={drop.closeAt} label="إغلاق الدروب" />
              ) : null}
            </div>

            {showAccessForm ? (
              <div className="drop-access-box">
                <p>
                  {drop.status === 'SCHEDULED'
                    ? 'هذا الدروب متاح للوصول المبكر بكود خاص.'
                    : 'هذا الدروب محمي بكود وصول.'}
                </p>
                <DropAccessForm slug={drop.slug} />
              </div>
            ) : null}

            {!access.visible && !showAccessForm ? (
              <p className="drop-note">
                {drop.status === 'SCHEDULED'
                  ? 'الدروب لم يبدأ بعد — عُد في الموعد المحدد.'
                  : drop.status === 'CLOSED'
                    ? 'انتهى هذا الدروب. تابعنا للإصدار القادم.'
                    : 'هذا الدروب غير متاح حاليًا.'}
              </p>
            ) : null}

            {access.earlyAccess ? (
              <p className="drop-note">تم منحك وصولًا مبكرًا — المنتجات متاحة الآن.</p>
            ) : null}
          </div>
        </section>

        {canShowProducts ? (
          <section className="drop-products" aria-label="منتجات الدروب">
            <div className="home-section-head">
              <span>DROP {String(drop.number).padStart(2, '0')} PIECES</span>
              <span>{String(products.length).padStart(2, '0')} PIECES</span>
            </div>
            <div className="drop-product-grid">
              {products.map((p) => {
                const totalStock = Object.values(p.stock || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
                const minPrice = p.sizePrices && Object.keys(p.sizePrices).length
                  ? Math.min(...Object.values(p.sizePrices))
                  : p.price;
                const soldOut = Boolean(p.soldOut) || totalStock <= 0;
                return (
                  <Link className="drop-product-card" href={`/product/${p.slug}`} key={p.id}>
                    <div className="drop-product-media">
                      {p.images[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.images[0]} alt={p.name} loading="lazy" decoding="async" />
                      ) : null}
                    </div>
                    <div className="drop-product-copy">
                      <b>{p.name}</b>
                      <span>{p.sub}</span>
                      <span>
                        {soldOut
                          ? 'نفدت الكمية'
                          : totalStock <= 5
                            ? `متبقي ${totalStock} قطع · ${egp(minPrice)}`
                            : egp(minPrice)}
                      </span>
                      <span className="drop-size-line">
                        {p.sizes.map((size) => `${size}: ${(p.stock[size] ?? 0) > 0 ? (p.stock[size] ?? 0) : 'نفد'}`).join(' · ')}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : null}

        <div className="drop-back">
          <Link href="/shop">← العودة للمتجر</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
