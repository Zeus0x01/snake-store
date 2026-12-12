import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

function whatsappHref(): string | null {
  const num = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent('أهلًا SNAKE، عندي استفسار')}`;
}

function instagramHref(): string | null {
  const url = (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim();
  return /^https?:\/\//.test(url) ? url : null;
}

function pieceImage(p: PublicProduct) {
  return p.images[1] || p.images[0] || '/img/viper-hero.webp';
}

export default function Home({ products }: { products: PublicProduct[] }) {
  const heroImage = products[0]?.images[1] || products[0]?.images[0] || '/img/look-05.webp';
  const hero = products[0];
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
            <img src={heroImage} alt="" fetchPriority="high" />
          </div>

          <div className="home-hero-copy">
            <div className="home-hero-kicker">
              <span>DROP 01 — CAIRO</span>
              <span>EST. 2026</span>
            </div>

            <h1 className="home-hero-title" id="home-hero-title">
              <span className="home-hero-mark">SNAKE</span>
              <span>NOT MADE</span>
              <span>TO FOLLOW.</span>
            </h1>

            <p className="home-hero-note" lang="ar" dir="rtl">
              قطن تقيل، قصة واسعة، ومن غير كلام زيادة.
            </p>

            <div className="home-hero-actions">
              <Link className="home-btn home-btn--solid" href="/shop">
                EXPLORE THE DROP <span aria-hidden="true">↗</span>
              </Link>
              {hero && (
                <Link className="home-hero-product" href={`/product/${hero.slug}`}>
                  <span>01 / {hero.name}</span>
                  <b>{egp(hero.price)}</b>
                </Link>
              )}
            </div>
          </div>

          <div className="home-hero-foot" aria-hidden="true">
            <span>SCROLL TO ENTER</span>
            <i />
          </div>
          <span className="home-hero-count" aria-hidden="true">
            {count} PIECES
          </span>
        </section>

        <section className="home-drop" aria-labelledby="home-drop-title">
          <div className="home-section-head">
            <span>01 — THE DROP</span>
            <span id="home-drop-title">{count} PIECES / CAIRO</span>
          </div>

          <div className={`home-products${products.length === 1 ? ' is-one' : ''}`}>
            {products.map((p, i) => (
              <article className="home-piece" key={p.id}>
                <Link className="home-piece-media" href={`/product/${p.slug}`} aria-label={`${p.name} — shop now`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pieceImage(p)} alt={`${p.name} — ${p.sub}`} loading={i === 0 ? 'eager' : 'lazy'} />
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
                  <span className="home-piece-price">{egp(p.price)}</span>
                  <Link className="home-piece-cta" href={`/product/${p.slug}`}>
                    SHOP NOW <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="home-statement" aria-labelledby="home-statement-title">
          <span className="home-section-label">02 — SNAKE</span>
          <h2 className="home-statement-title" id="home-statement-title">
            NO LOGOS.
            <br />
            JUST <em>WEIGHT.</em>
          </h2>
          <div className="home-statement-foot">
            <p lang="ar" dir="rtl">
              مش محتاجين نكتب اسمنا على القطعة عشان تعرف إنها SNAKE. الوزن، القصة، والخياطة هما اللي
              بيتكلموا. إصدار صغير، من غير تكرار.
            </p>
            <div className="home-statement-specs" aria-label="مواصفات الدروب">
              <span>
                <b>450 GSM</b> COTTON
              </span>
              <span>
                <b>OVERSIZE</b> FIT
              </span>
              <span>
                <b>24—48H</b> CAIRO DELIVERY
              </span>
            </div>
          </div>
        </section>

        <section className="home-final" aria-labelledby="home-final-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/img/look-02.webp" alt="" loading="lazy" />
          <div className="home-final-inner">
            <div>
              <span className="home-section-label">03 — CLOSING</span>
              <h2 id="home-final-title">
                ONE DROP.
                <br />
                NO REPEATS.
              </h2>
            </div>
            <div className="home-final-action">
              <p lang="ar" dir="rtl">
                القطع متاحة دلوقتي. دفع عند الاستلام، واستبدال خلال ١٤ يوم.
              </p>
              <Link className="home-btn home-btn--solid" href="/shop">
                SHOP THE DROP <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        </section>

        <footer className="home-foot">
          <div className="home-foot-top">
            <Link className="home-foot-brand" href="/" aria-label="SNAKE — الرئيسية">
              SNAKE<sup>®</sup>
            </Link>
            <nav className="home-foot-nav" aria-label="Footer">
              <Link href="/shop">SHOP</Link>
              <Link href="/about">ABOUT</Link>
              <Link href="/policies">POLICIES</Link>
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
            <span>CASH ON DELIVERY · 14 DAY EXCHANGE</span>
          </div>
          <div className="home-foot-word" aria-hidden="true">
            SNAKE
          </div>
        </footer>
      </main>
    </div>
  );
}
