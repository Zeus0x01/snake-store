import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import { egp } from '@/lib/money';
import { imageSrcSet, sizedImage } from '@/lib/images';
import type { PublicProduct } from '@/lib/product-types';

const FALLBACK_IMAGE = '/img/shed/burgundy.webp';

function whatsappHref(): string | null {
  const num = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`;
}

function instagramHref(): string | null {
  const url = (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim();
  return /^https?:\/\//.test(url) ? url : null;
}

function pieceImage(p: PublicProduct) {
  return p.images[0] || FALLBACK_IMAGE;
}

function priceLabel(price: number) {
  return price > 0 ? egp(price) : 'السعر قريبًا';
}

export default function Home({ products }: { products: PublicProduct[] }) {
  const hero = products[0];
  const burgundySingle = products.find((p) => p.id === 'single-zip-hoodie');
  const heroImage =
    burgundySingle?.images.find((src) => src.includes('burgundy-single')) ||
    burgundySingle?.images[burgundySingle.images.length - 1] ||
    hero?.images[0] ||
    FALLBACK_IMAGE;
  const burgundy = products.find((p) => p.id === 'shed-zip') || hero;
  const burgundyImage = burgundy?.images[0] || FALLBACK_IMAGE;
  const wa = whatsappHref();
  const instagram = instagramHref();
  const count = String(products.length).padStart(2, '0');

  return (
    <div className="home">
      <StoreHeader overlay />

      <main>
        <section className="home-hero" aria-labelledby="home-hero-title">
          <div className="home-hero-media" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sizedImage(heroImage, 1200)}
              srcSet={imageSrcSet(heroImage)}
              sizes="(max-width: 960px) 100vw, 51vw"
              alt=""
              fetchPriority="high"
            />
          </div>

          <div className="home-hero-copy">
            <div className="home-hero-kicker">
              <span>DROP 01 — CAIRO</span>
              <span>EST. 2026</span>
            </div>

            <h1 className="home-hero-title" id="home-hero-title">
              <span className="home-hero-mark">SNAKE</span>
              <span>FORM AND</span>
              <span>FUNCTION.</span>
            </h1>

            <div className="home-hero-actions">
              <Link className="home-btn home-btn--solid" href="/shop">
                VIEW COLLECTION <span aria-hidden="true">↗</span>
              </Link>
              {hero && (
                <Link className="home-hero-product" href={`/product/${hero.slug}`}>
                  <span>01 / {hero.name}</span>
                  <b>{priceLabel(hero.price)}</b>
                </Link>
              )}
            </div>
          </div>

          <div className="home-hero-foot" aria-hidden="true">
            <span>SCROLL TO EXPLORE</span>
            <i />
          </div>
          <span className="home-hero-count" aria-hidden="true">
            {count} PIECES
          </span>
        </section>

        <section className="home-drop" aria-labelledby="home-drop-title">
          <div className="home-section-head">
            <span>01 — COLLECTION</span>
            <span id="home-drop-title">{count} PIECES / CAIRO</span>
          </div>

          <div className={`home-products${products.length === 1 ? ' is-one' : ''}`}>
            {products.map((p, i) => (
              <article className="home-piece" key={p.id}>
                <Link className="home-piece-media" href={`/product/${p.slug}`} aria-label={`${p.name} — عرض المنتج`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={sizedImage(pieceImage(p), 800)}
                    srcSet={imageSrcSet(pieceImage(p))}
                    sizes="(max-width: 900px) 100vw, 50vw"
                    alt={`${p.name} — ${p.sub}`}
                    loading={i === 0 ? 'eager' : 'lazy'}
                  />
                  <span className="home-piece-badge">{p.badge || 'DROP 01'}</span>
                </Link>

                <div className="home-piece-info">
                  <span className="home-piece-index">
                    {String(i + 1).padStart(2, '0')} / {p.code}
                  </span>
                  <div className="home-piece-name">
                    <h2>
                      <Link href={`/product/${p.slug}`}>{p.name}</Link>
                    </h2>
                    <p lang="ar" dir="rtl">
                      {p.sub}
                    </p>
                  </div>
                  <span className="home-piece-price">{priceLabel(p.price)}</span>
                  <Link className="home-piece-cta" href={`/product/${p.slug}`}>
                    VIEW PIECE <span aria-hidden="true">→</span>
                  </Link>
                  <Link className="home-piece-color-hint" href={`/product/${p.slug}`} lang="ar">
                    {p.variants.length > 1
                      ? 'فيه ألوان تانية — دوس هنا'
                      : 'شوف التفاصيل والألوان — دوس هنا'}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="home-statement" aria-labelledby="home-statement-title">
          <span className="home-section-label">02 — SNAKE</span>
          <h2 className="home-statement-title" id="home-statement-title">
            LESS NOISE.
            <br />
            MORE <em>FORM.</em>
          </h2>
          <div className="home-statement-foot">
            <p lang="ar" dir="rtl">
              قطع مصممة للاستخدام اليومي: قصّات مدروسة، تفاصيل عملية، وإصدار محدود بكميات صغيرة. تركيزنا على
              المنتج نفسه وجودة التفاصيل.
            </p>
            <div className="home-statement-specs" aria-label="معلومات الإصدار">
              <span>
                <b>{count} PIECES</b> DROP 01
              </span>
              <span>
                <b>INSTAPAY</b> PAYMENT
              </span>
              <span>
                <b>24—48H</b> CAIRO DELIVERY
              </span>
            </div>
          </div>
        </section>

        <section className="home-final" aria-labelledby="home-final-title">
          <div className="home-final-media" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sizedImage(burgundyImage, 1200)}
              srcSet={imageSrcSet(burgundyImage)}
              sizes="(max-width: 960px) 100vw, 56vw"
              alt=""
              loading="lazy"
            />
          </div>
          <div className="home-final-inner">
            <div>
              <span className="home-section-label">03 — AVAILABLE NOW</span>
              <h2 id="home-final-title">
                THE DROP
                <br />
                IS LIVE.
              </h2>
            </div>
            <div className="home-final-action">
              <p lang="ar" dir="rtl">
                المجموعة متاحة الآن. الدفع عبر InstaPay، والتوصيل خلال 24–48 ساعة، والاستبدال خلال 14 يومًا وفق
                السياسة.
              </p>
              <Link className="home-btn home-btn--solid" href="/shop">
                VIEW COLLECTION <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        </section>

        <footer className="home-foot">
          <div className="home-foot-top">
            <Link className="home-foot-brand" href="/" aria-label="SNAKE — الرئيسية">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="home-foot-logo" src="/img/brand/snake-logo-white.png" alt="SNAKE" width={1600} height={882} loading="lazy" />
            </Link>
            <nav className="home-foot-nav" aria-label="Footer">
              <Link href="/shop">SHOP</Link>
              <Link href="/about">ABOUT</Link>
              <Link href="/policies">POLICIES</Link>
              <Link href="/track-order">TRACK ORDER</Link>
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer">
                  CONTACT
                </a>
              )}
              {instagram && (
                <a href={instagram} target="_blank" rel="noreferrer">
                  INSTAGRAM
                </a>
              )}
            </nav>
          </div>
          <div className="home-foot-row">
            <span>© 2026 SNAKE — CAIRO</span>
            <span>INSTAPAY · 14 DAY EXCHANGE</span>
          </div>
          <div className="home-foot-word" aria-hidden="true">
            SNAKE
          </div>
        </footer>
      </main>
    </div>
  );
}
