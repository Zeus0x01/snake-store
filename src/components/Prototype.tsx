'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { init } from '@/scripts/prototype';
import Feed3D from '@/components/feed/Feed3D';
import SnakeMotion from '@/components/feed/SnakeMotion';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

export default function Prototype({ products }: { products: PublicProduct[] }) {
  const [nlEmail, setNlEmail] = useState('');
  const [nlTrap, setNlTrap] = useState('');
  const [nlState, setNlState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [nlMsg, setNlMsg] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    init(products);
  }, [products]);

  async function subscribe(e: FormEvent) {
    e.preventDefault();
    if (nlState === 'sending') return;
    setNlState('sending');
    setNlMsg('');
    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: nlEmail, company: nlTrap }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setNlState('error');
        setNlMsg(data.error || 'حصلت مشكلة — جرّب تاني');
        return;
      }
      setNlState('done');
      setNlMsg('اتسجلت. هتوصلك أخبار الدروب الجاي قبل أي حد.');
      setNlEmail('');
    } catch {
      setNlState('error');
      setNlMsg('مش قادرين نوصل للسيرفر — جرّب تاني');
    }
  }

  const bySlug = (slug: string) => products.find((p) => p.slug === slug);
  const combos: [string, string][] = [
    ['viper-hoodie', 'night-shift-tee'],
    ['molt-hoodie', 'fang-longsleeve'],
    ['cold-blood-tee', 'shed-zip'],
  ];
  const lookPairs = combos
    .map(([a, b]) => [bySlug(a), bySlug(b)] as const)
    .filter((pair): pair is [PublicProduct, PublicProduct] => !!pair[0] && !!pair[1]);

  const heroImage = products[0]?.images?.[0] || '/img/viper-hero.webp';

  return (
    <div className="app">
      <div className="grain" aria-hidden="true" />
      <div className="scale-bg" aria-hidden="true" />
      <h1 className="sr-only">SNAKE — DROP 01 / CAIRO — ستريت وير أوفرسايز</h1>

      <svg className="snake-path" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path
          id="snakePath"
          d="M 88 0 Q 70 12 88 25 T 88 50 T 88 75 T 88 100"
          fill="none"
          stroke="var(--verm)"
          strokeWidth="0.35"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <Feed3D products={products} />
      <SnakeMotion />

      <header className="top">
        <a className="brand-mark" href="/" aria-label="SNAKE — الرئيسية">
          SNAKE<sup>®</sup>
        </a>
        <div className="top-actions">
          <a className="top-meta" href="/shop" title="كل القطع">
            DROP 01 <span className="sep">/</span> CAIRO
          </a>
          <nav className="top-nav" aria-label="روابط سريعة">
            <a href="/cart">CART</a>
            <button type="button" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-label="فتح القائمة">
              ☰ MENU
            </button>
          </nav>
        </div>
      </header>

      {menuOpen && (
        <div className="home-menu" role="dialog" aria-label="قائمة الموقع">
          <button type="button" className="home-menu-close" onClick={() => setMenuOpen(false)} aria-label="إغلاق القائمة">
            ✕
          </button>
          <nav>
            <a href="/shop">SHOP</a>
            <a href="/drops">DROPS</a>
            <a href="/journal">JOURNAL</a>
            <a href="/lookbook">LOOKBOOK</a>
            <a href="/campaigns">CAMPAIGNS</a>
            <a href="/about">ABOUT</a>
            <a href="/wishlist">WISHLIST</a>
            <a href="/track-order">TRACK ORDER</a>
            <a href="/size-guide">SIZE GUIDE</a>
            <a href="/cart">CART</a>
          </nav>
        </div>
      )}

      <main id="scroller" className="scroller">
        <section className="hero" aria-label="DROP 01">
          <div className="hero-top">
            <div className="hero-top-l">
              <span>06 PIECES</span>
              <span id="heroCountdown" className="hero-countdown mono">
                —
              </span>
            </div>
            <span>30.04°N 31.23°E</span>
          </div>

          <div className="hero-stage">
            <div className="hero-photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                id="heroSpin"
                className="hero-canvas"
                src={heroImage}
                alt="VIPER HOODIE — DROP 01"
                draggable={false}
              />
            </div>
            <div className="feed-drag feed-drag-hero" data-feed-drag-hero aria-hidden="true" />
          </div>

          <div className="hero-card" id="heroCard">
            <span className="hero-card-name">VIPER HOODIE</span>
            <span className="hero-card-price">
              1,450 <span>EGP</span>
            </span>
            <span className="hero-card-spec mono">450 GSM — OVERSIZE — PIECE 01</span>
            <button className="hero-cta" type="button" id="heroCta">
              SHOP DROP 01 <i>→</i>
            </button>
          </div>

          <div className="hero-word-strip" aria-hidden="true">
            <div className="hero-word hero-word--back">
              <span style={{ ['--i' as string]: 0 } as React.CSSProperties}>S</span>
              <span style={{ ['--i' as string]: 1 } as React.CSSProperties}>N</span>
              <span style={{ ['--i' as string]: 2 } as React.CSSProperties}>A</span>
              <span style={{ ['--i' as string]: 3 } as React.CSSProperties}>K</span>
              <span style={{ ['--i' as string]: 4 } as React.CSSProperties}>E</span>
            </div>
            <div className="hero-word hero-word--front">
              <span style={{ ['--i' as string]: 0 } as React.CSSProperties}>S</span>
              <span style={{ ['--i' as string]: 1 } as React.CSSProperties}>N</span>
              <span style={{ ['--i' as string]: 2 } as React.CSSProperties}>A</span>
              <span style={{ ['--i' as string]: 3 } as React.CSSProperties}>K</span>
              <span style={{ ['--i' as string]: 4 } as React.CSSProperties}>E</span>
            </div>
          </div>

          <div className="hero-foot">
            <div className="hero-line">
              <span className="mono">01 — DROP 01</span>
              <span className="hero-ar">لبس معمول مخصوص ليك</span>
            </div>
            <div className="marquee" aria-hidden="true">
              <div className="marquee-track" id="marqueeTrack" />
            </div>
            <div className="scroll-cue">
              <span>SCROLL</span>
              <i />
            </div>
          </div>
        </section>

        <div className="trust-bar mono" aria-label="ضمانات">
          <span>
            <i>COD</i> دفع عند الاستلام
          </span>
          <span>
            <i>24-48H</i> توصيل
          </span>
          <span>
            <i>14D</i> استبدال
          </span>
          <span>
            <i>60</i> قطعة / تصميم
          </span>
        </div>

        <div id="slides" />

        <section className="feed-end" aria-label="نهاية الدروب" data-testid="feed-end">
          <div className="feed-end-word" aria-hidden="true">
            END
          </div>
          <div className="feed-end-inner">
            <span className="feed-end-kicker mono">06 — END OF DROP</span>
            <h2>
              شوفت الستة.
              <br />
              اختار اللي ليك.
            </h2>
            <p>
              كل القطع متاحة دلوقتي. دفع عند الاستلام، توصيل ٢٤–٤٨ ساعة، واستبدال ١٤ يوم.
            </p>
            <a className="feed-end-cta" href="/shop">
              كل القطع <i>↗</i>
            </a>
            <span className="feed-end-note mono">3D TEST · نفس القالب لكل القطع</span>
          </div>
        </section>

        <section className="mf" aria-label="عن البراند">
          <div className="mf-top mono">
            <span className="mf-kicker">02 — MANIFESTO</span>
            <span className="mf-count">DROP 01 / 06 PIECES</span>
          </div>
          <div className="mf-main">
            <h2 className="mf-title reveal">
              مفيش لوجو.
              <br />
              فيه لبس.
            </h2>
            <p className="mf-body reveal">
              مش هتلاقي حيّة مرسومة على صدرك. القطعة نفسها هي العلامة: وزن القطن، وقصة الكتف،
              والخياطة اللي بتبان من جوه. الدروب الأول ٦ قطع، كل واحدة متعملة مرة واحدة.
            </p>
          </div>
          <div className="mf-side">
            <div className="mf-specs reveal">
              <div>
                <b>450 GSM</b>
                <span>وزن القطن</span>
              </div>
              <div>
                <b>60</b>
                <span>قطعة لكل تصميم</span>
              </div>
              <div>
                <b>OVERSIZE</b>
                <span>القصة</span>
              </div>
              <div>
                <b>2–4 DAYS</b>
                <span>التوصيل</span>
              </div>
            </div>
            <button className="mf-cta reveal" type="button" id="mfCta">
              اشتري الدروب
            </button>
          </div>
          <div className="mf-foot mono">
            <span>PAY ON DELIVERY · 14 DAY EXCHANGE</span>
            <span>CAIRO · EG</span>
          </div>
        </section>

        <section className="ed-details" data-reveal aria-label="تفاصيل الخامة">
          <div className="ed-details-img">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/fabric.webp" alt="خامة القطن التقيلة — SNAKE" loading="lazy" />
          </div>
          <div className="ed-details-body">
            <span className="mono">THE DETAILS — 450 GSM</span>
            <h2>الخامة بتتكلم.</h2>
            <ul className="ed-specs">
              <li>
                <b>450 GSM</b>
                <span>وزن القطن في القطع التقيلة</span>
              </li>
              <li>
                <b>OVERSIZE</b>
                <span>قصة كتف ساقطة وحجم واسع مقصود</span>
              </li>
              <li>
                <b>{products[0]?.care || 'غسيل بارد 30°'}</b>
                <span>تعليمات العناية بالقطعة</span>
              </li>
            </ul>
            <a className="ed-cta" href="/size-guide">
              جدول المقاسات <i>↗</i>
            </a>
          </div>
        </section>

        <section className="ed-campaign" data-reveal aria-label="حملة DROP 01">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={products[0]?.images[0] || '/img/viper-hero.webp'} alt="حملة DROP 01 — القاهرة" loading="lazy" />
          <div className="ed-campaign-body">
            <span className="mono">CAMPAIGN — DROP 01 / CAIRO</span>
            <h2>المدينة التقيلة.</h2>
            <p>أول حملة لـSNAKE: ست قطع، قطن تقيل، وقصة أوفرسايز من شوارع القاهرة.</p>
            <a className="ed-cta" href="/campaigns">
              اكتشف الحملة <i>↗</i>
            </a>
          </div>
        </section>

        {lookPairs.length > 0 && (
          <section className="ed-look" data-reveal aria-label="أكمل اللوك">
            <div className="ed-head mono">
              <span>COMPLETE THE LOOK</span>
              <span>DROP 01 / 06</span>
            </div>
            {lookPairs.map(([a, b]) => (
              <div className="ed-look-row" key={a.slug + b.slug}>
                {[a, b].map((p) => (
                  <a className="ed-look-card" href={`/product/${p.slug}`} key={p.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.images[0] || p.frames[0]} alt={p.name} loading="lazy" />
                    <span>
                      <b>{p.name}</b>
                      <em>{egp(p.price)}</em>
                    </span>
                  </a>
                ))}
                <span className="ed-look-plus" aria-hidden="true">
                  +
                </span>
              </div>
            ))}
          </section>
        )}

        <section className="ed-community" data-reveal aria-label="المجتمع">
          <div className="ed-head mono">
            <span>COMMUNITY — WORN IN CAIRO</span>
            <span>@SNAKE</span>
          </div>
          <div className="ed-community-grid">
            {products.map((p) => (
              <a href={`/product/${p.slug}`} key={p.id} aria-label={p.name}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.images[0] || p.frames[0]} alt={`${p.name} — DROP 01`} loading="lazy" />
              </a>
            ))}
          </div>
          <p className="ed-community-note">
            لابس قطعة من الدروب؟ شاركنا صورتك وهتظهر هنا قريب. تصفح <a href="/lookbook">اللوكبوك</a> كمان.
          </p>
        </section>

        <section className="ed-newsletter" data-reveal aria-label="النشرة البريدية" id="newsletter">
          <span className="mono">NEWSLETTER — DROP 02 SOON</span>
          <h2>اعرف قبل الكل.</h2>
          <p>أخبار الدروب الجاي والوصول المبكر لما ينزل. من غير إزعاج.</p>
          <form onSubmit={subscribe} noValidate className="ed-newsletter-form">
            <input
              type="email"
              className="st-input"
              value={nlEmail}
              onChange={(e) => setNlEmail(e.target.value)}
              placeholder="إيميلك"
              aria-label="الإيميل"
              required
            />
            <input
              type="text"
              value={nlTrap}
              onChange={(e) => setNlTrap(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', height: 0, width: 0 }}
            />
            <button type="submit" className="ed-cta" disabled={nlState === 'sending'}>
              {nlState === 'sending' ? '…' : 'اشترك'}
            </button>
          </form>
          {nlMsg && (
            <p className={nlState === 'error' ? 'ed-newsletter-msg ed-newsletter-msg--error' : 'ed-newsletter-msg'} role="status">
              {nlMsg}
            </p>
          )}
        </section>

        <footer className="foot">
          <div className="foot-top mono">
            <span>03 — CLOSING</span>
            <span>DROP 01 / CAIRO</span>
          </div>
          <div className="foot-close">
            <p className="foot-line reveal">
              القطعة اللي على مقاسك
              <br />
              مستنياك.
            </p>
            <button className="foot-cta reveal" type="button" id="footCta">
              اشتري الدروب <i>↗</i>
            </button>
          </div>
          <div className="foot-rows mono">
            <span>© 2026 SNAKE</span>
            <span>INSTAGRAM / WHATSAPP</span>
          </div>
          <div className="foot-word" aria-hidden="true">
            SNAKE
          </div>
        </footer>
      </main>

      <footer className="bar" id="bar">
        <div className="bar-top">
          <span id="barName" className="bar-name">
            —
          </span>
          <span id="barPrice" className="price">
            —
          </span>
        </div>
        <div id="sizes" className="sizes" role="group" aria-label="المقاس" />
        <button id="sizeGuideBtn" className="sizeguide-btn" type="button">
          SIZE GUIDE
        </button>
        <button id="sizeQuizBtn" className="sizeguide-btn" type="button">
          ما هو مقاسي؟
        </button>
        <button id="cta" className="cta" type="button">
          اطلب دُلوقتي <span className="wa">CHECKOUT</span>
        </button>
      </footer>

      <div className="loader" id="loader">
        <div className="loader-inner">
          <div className="loader-word" aria-label="SNAKE">
            <span style={{ ['--i' as string]: 0 } as React.CSSProperties}>S</span>
            <span style={{ ['--i' as string]: 1 } as React.CSSProperties}>N</span>
            <span style={{ ['--i' as string]: 2 } as React.CSSProperties}>A</span>
            <span style={{ ['--i' as string]: 3 } as React.CSSProperties}>K</span>
            <span style={{ ['--i' as string]: 4 } as React.CSSProperties}>E</span>
          </div>
          <div className="loader-tag" aria-label="Clothes made just for you">
            <span>Clothes</span>
            <span>made</span>
            <span>just</span>
            <span>for</span>
            <span>you</span>
          </div>
          <div className="loader-count" id="loaderCount">
            00
          </div>
          <div className="loader-line">
            <i id="loaderBar" />
          </div>
          <div className="loader-note">DROP 01 — CAIRO</div>
        </div>
      </div>

      <div id="toast" className="toast" role="status" aria-live="polite" />

      <div className="qv" id="quickView" role="dialog" aria-modal="true" aria-hidden="true">
        <div className="qv-box">
          <button className="qv-close" id="qvClose" type="button" aria-label="إغلاق">
            ✕
          </button>
          <div className="qv-body" id="qvBody" />
        </div>
      </div>

      <div className="sq" id="sizeQuiz" role="dialog" aria-modal="true" aria-hidden="true">
        <div className="sq-box">
          <button className="sq-close" id="sqClose" type="button" aria-label="إغلاق">
            ✕
          </button>
          <div className="sq-body" id="sqBody" />
        </div>
      </div>

      <div className="sizeguide" id="sizeGuide" role="dialog" aria-modal="true" aria-hidden="true">
        <div className="sizeguide-box">
          <div className="sizeguide-head">
            <span>SIZE GUIDE (CM) — CHEST × LENGTH</span>
            <button type="button" className="sizeguide-close" id="sizeGuideClose" aria-label="إغلاق">
              ✕
            </button>
          </div>
          <table className="sizeguide-table" id="sizeGuideTable" />
          <p className="sizeguide-note mono">OVERSIZE FIT · SIZE UP IF BETWEEN · 14 DAY EXCHANGE</p>
        </div>
      </div>

      <div className="scroll-progress" id="scrollProgress" aria-hidden="true">
        <i />
      </div>
      <div className="cursor" id="cursor" aria-hidden="true" />
      <button className="back-top" id="backTop" type="button" aria-label="إلى الأعلى">
        ↑
      </button>
      <div className="sticky-cta" id="stickyCta">
        <span className="sticky-cta-name" id="stickyCtaName">
          VIPER HOODIE
        </span>
        <span className="sticky-cta-price" id="stickyCtaPrice">
          1,450 EGP
        </span>
        <button id="stickyCtaBtn" type="button">
          اطلب →
        </button>
      </div>
    </div>
  );
}
