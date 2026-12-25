import Link from 'next/link';
import StoreHeader, { type HeaderNavItem, type HeaderSettings } from '@/components/StoreHeader';
import CountdownTimer from '@/components/CountdownTimer';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';
import { imageSrcSet, sizedImage } from '@/lib/images';
import { paymentShortAr, paymentShortEn, paymentSummary, type CommerceConfig } from '@/lib/commerce';
import type { PublicProduct } from '@/lib/product-types';
import QuickAdd from '@/components/QuickAdd';
import ProductCardImage from '@/components/ProductCardImage';

const FALLBACK_IMAGE = '/img/shed/burgundy.webp';

export type HomeCollection = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  count: number;
  image: string | null;
};

export type HomeDrop = {
  slug: string;
  status: string;
  name: string;
  number: number;
  description: string | null;
  releaseDate: string | null;
  productIds: string[];
};

export type HomeLookbook = {
  id: string;
  title: string;
  slug: string;
  images: { url: string; caption: string | null }[];
};

function str(v: unknown, fallback = '') {
  return typeof v === 'string' ? v : fallback;
}

function strArr(v: unknown, fallback: string[] = []) {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : fallback;
}

function bool(v: unknown, fallback = true) {
  return typeof v === 'boolean' ? v : fallback;
}

function priceLabel(price: number) {
  return price > 0 ? egp(price) : 'السعر قريبًا';
}

function waLink(settings?: HeaderSettings) {
  const num = String(settings?.whatsappNumber || '').replace(/\D/g, '');
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`;
}

function igLink(settings?: HeaderSettings) {
  const url = String(settings?.instagramUrl || '').trim();
  return /^https?:\/\//.test(url) ? url : null;
}

export default function Home({
  products,
  sections = [],
  collections = [],
  drop = null,
  lookbooks = [],
  headerNav,
  footerNav,
  settings,
  commerce,
  preview = false,
}: {
  products: PublicProduct[];
  sections?: { id: string; key: string; type: string; name: string; position: number; content: Record<string, unknown> }[];
  collections?: HomeCollection[];
  drop?: HomeDrop | null;
  lookbooks?: HomeLookbook[];
  headerNav?: HeaderNavItem[];
  footerNav?: { label: string; href: string }[];
  settings?: HeaderSettings;
  commerce?: CommerceConfig;
  preview?: boolean;
}) {
  const burgundySingle = products.find((p) => p.id === 'single-zip-hoodie');
  const fallbackHeroImage =
    burgundySingle?.images.find((src) => src.includes('burgundy-single')) ||
    burgundySingle?.images[burgundySingle.images.length - 1] ||
    products[0]?.images[0] ||
    FALLBACK_IMAGE;
  const burgundy = products.find((p) => p.id === 'shed-zip') || products[0];
  const burgundyImage = burgundy?.images[0] || FALLBACK_IMAGE;
  const wa = waLink(settings);
  const instagram = igLink(settings);
  const footerLinks = footerNav && footerNav.length
    ? footerNav
    : [
        { label: 'SHOP', href: '/shop' },
        { label: 'ABOUT', href: '/about' },
        { label: 'POLICIES', href: '/policies' },
        { label: 'TRACK ORDER', href: '/track-order' },
      ];

  // Keep the original section order/design when CMS sections are missing.
  const sectionList = sections.length
    ? sections
    : [
        { id: 'default-hero', key: 'hero', type: 'hero', name: 'hero', position: 0, content: {} },
        { id: 'default-drop', key: 'drop', type: 'products', name: 'products', position: 1, content: {} },
        { id: 'default-statement', key: 'statement', type: 'statement', name: 'statement', position: 2, content: {} },
        { id: 'default-final', key: 'final', type: 'cta', name: 'final', position: 3, content: {} },
      ];

  function renderHero(section: { id: string; content: Record<string, unknown> }, idx: number) {
    const c = section.content;
    const heroProduct = products.find((p) => p.id === str(c.heroProductId)) || products[0];
    const customImage = str(c.heroImage).trim();
    const heroImage = customImage || fallbackHeroImage;
    const mobileHeroImage = str(c.mobileHeroImage).trim();
    const mobileHeroSrc = mobileHeroImage
      ? imageSrcSet(mobileHeroImage) || sizedImage(mobileHeroImage, 800)
      : '';
    const description = str(c.description).trim();
    const titleLines = strArr(c.titleLines, ['SNAKE', 'FORM AND', 'FUNCTION.']);
    const count = String(products.length).padStart(2, '0');

    return (
      <section className="home-hero" aria-labelledby="home-hero-title" key={section.id || idx}>
        <div className="home-hero-media" aria-hidden="true">
          <picture>
            {mobileHeroSrc ? <source media="(max-width: 760px)" srcSet={mobileHeroSrc} /> : null}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sizedImage(heroImage, 1200)}
              srcSet={imageSrcSet(heroImage)}
              sizes="(max-width: 960px) 100vw, 51vw"
              alt=""
              fetchPriority="high"
              decoding="async"
            />
          </picture>
        </div>

        <div className="home-hero-copy">
          <div className="home-hero-kicker">
            <span>{str(c.kickerLeft, 'DROP 01 — CAIRO')}</span>
            <span>{str(c.kickerRight, 'EST. 2026')}</span>
          </div>

          <h1 className="home-hero-title" id="home-hero-title">
            {titleLines.map((line, i) => (
              <span key={i} className={i === 0 ? 'home-hero-mark' : undefined}>
                {line}
              </span>
            ))}
          </h1>

          {description ? (
            <p className="home-hero-desc" dir="auto">
              {description}
            </p>
          ) : null}

          <div className="home-hero-actions">
            <Link className="home-btn home-btn--solid" href={str(c.ctaHref, '/shop') || '/shop'}>
              {str(c.ctaLabel, 'VIEW COLLECTION')} <span aria-hidden="true">↗</span>
            </Link>
            {heroProduct && (
              <Link className="home-hero-product" href={`/product/${heroProduct.slug}`}>
                <span>01 / {heroProduct.name}</span>
              </Link>
            )}
          </div>
        </div>

        <div className="home-hero-foot" aria-hidden="true">
          <span>{str(c.footerText, 'SCROLL TO EXPLORE')}</span>
          <i />
        </div>
        {bool(c.showCount, true) && (
          <span className="home-hero-count" aria-hidden="true">
            {count} PIECES
          </span>
        )}
      </section>
    );
  }

  function renderProducts(section: { id: string; content: Record<string, unknown> }, idx: number) {
    const c = section.content;
    const selectedIds = strArr(c.productIds);
    const shown = selectedIds.length
      ? selectedIds.map((id) => products.find((p) => p.id === id)).filter((p): p is PublicProduct => Boolean(p))
      : products;
    const count = String(shown.length).padStart(2, '0');
    const heading = str(c.heading, 'PIECES / CAIRO');
    const badgeFallback = drop?.name || str(c.badgeFallback, 'DROP 01');
    const showColorHint = bool(c.showColorHint, true);

    return (
      <section className="home-drop" aria-labelledby="home-drop-title" key={section.id || idx}>
        <div className="home-section-head">
          <span>{str(c.label, '01 — COLLECTION')}</span>
          <span id="home-drop-title">
            {drop ? `${drop.name} — ` : ''}
            {count} {heading}
          </span>
        </div>

        <div className={`home-products${shown.length === 1 ? ' is-one' : ''}`}>
          {shown.map((p, i) => (
            <article className="home-piece" key={p.id}>
              <Link className="home-piece-media" href={`/product/${p.slug}`} aria-label={`${p.name} — عرض المنتج`}>
                <ProductCardImage product={p} sizes="(max-width: 900px) 100vw, 50vw" priority={i === 0} />
                <span className="home-piece-badge">{p.badge || badgeFallback}</span>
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
                <div className="home-piece-buy">
                  <span className="home-piece-price">{priceLabel(p.price)}</span>
                  {p.variants.length > 0 && (
                    <span className="home-piece-colors" aria-label="الألوان المتاحة">
                      {p.variants.map((c) => (
                        <i key={c} style={{ background: c }} title={colorName(c)} />
                      ))}
                    </span>
                  )}
                </div>
                {showColorHint && (
                  <Link className="home-piece-color-hint" href={`/product/${p.slug}`} lang="ar">
                    {p.variants.length > 1
                      ? 'فيه ألوان تانية — دوس هنا'
                      : 'شوف التفاصيل والألوان — دوس هنا'}
                  </Link>
                )}
                <div className="home-piece-actions">
                  <QuickAdd product={p} />
                  <Link className="home-piece-cta" href={`/product/${p.slug}`}>
                    VIEW PIECE <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    );
  }

  function renderStatement(section: { id: string; content: Record<string, unknown> }, idx: number) {
    const c = section.content;
    const lines = strArr(c.titleLines, ['LESS NOISE.', 'MORE FORM.']);
    const specs = Array.isArray(c.specs)
      ? (c.specs as { value?: unknown; label?: unknown }[])
          .map((s) => ({ value: str(s.value), label: str(s.label) }))
          .filter((s) => s.value || s.label)
      : [];
    const count = String(products.length).padStart(2, '0');
    const finalSpecs = specs.length
      ? specs
      : [
          { value: `${count} PIECES`, label: 'DROP 01' },
          { value: 'INSTAPAY', label: 'PAYMENT' },
          { value: '24—48H', label: 'CAIRO DELIVERY' },
        ];

    return (
      <section className="home-statement" aria-labelledby="home-statement-title" key={section.id || idx}>
        <span className="home-section-label">{str(c.label, '02 — SNAKE')}</span>
        <h2 className="home-statement-title" id="home-statement-title">
          {lines.map((line, i) => {
            const isLast = i === lines.length - 1;
            if (!isLast) {
              return (
                <span key={i}>
                  {line}
                  <br />
                </span>
              );
            }
            const words = line.split(' ');
            const last = words.length > 1 ? words.pop() : '';
            if (!last) return <span key={i}>{line}</span>;
            return (
              <span key={i}>
                {words.join(' ')} <em>{last}</em>
              </span>
            );
          })}
        </h2>
        <div className="home-statement-foot">
          <p lang="ar" dir="rtl">
            {str(
              c.body,
              'قطع مصممة للاستخدام اليومي: قصّات مدروسة، تفاصيل عملية، وإصدار محدود بكميات صغيرة. تركيزنا على المنتج نفسه وجودة التفاصيل.',
            )}
          </p>
          <div className="home-statement-specs" aria-label="معلومات الإصدار">
            {finalSpecs.map((sp, i) => (
              <span key={i}>
                <b>{sp.value}</b> {sp.label}
              </span>
            ))}
          </div>
        </div>
      </section>
    );
  }

  function renderFinal(section: { id: string; content: Record<string, unknown> }, idx: number) {
    const c = section.content;
    const featured = products.find((p) => p.id === str(c.featuredProductId)) || burgundy;
    const image = str(c.image).trim() || featured?.images[0] || burgundyImage;
    const lines = strArr(c.titleLines, ['THE DROP', 'IS LIVE.']);

    return (
      <section className="home-final" aria-labelledby="home-final-title" key={section.id || idx}>
        <div className="home-final-media" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={sizedImage(image, 1200)}
            srcSet={imageSrcSet(image)}
            sizes="(max-width: 960px) 100vw, 56vw"
            alt=""
            loading="lazy"
          />
        </div>
        <div className="home-final-inner">
          <div>
            <span className="home-section-label">{str(c.label, '03 — AVAILABLE NOW')}</span>
            <h2 id="home-final-title">
              {lines.map((line, i) => (
                <span key={i}>
                  {line}
                  {i < lines.length - 1 ? <br /> : null}
                </span>
              ))}
            </h2>
          </div>
          <div className="home-final-action">
            <p lang="ar" dir="rtl">
              {str(
                c.body,
                'المجموعة متاحة الآن. الدفع عبر InstaPay، والتوصيل خلال 24–48 ساعة، والاستبدال خلال 14 يومًا وفق السياسة.',
              )}
            </p>
            <Link className="home-btn home-btn--solid" href={str(c.ctaHref, '/shop') || '/shop'}>
              {str(c.ctaLabel, 'VIEW COLLECTION')} <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="home">
      {preview ? (
        <div className="snake-preview-banner" data-preview-banner role="status">
          <span>وضع المعاينة: تشاهد المسودة غير المنشورة بصفتك مسؤولًا. الزوار يرون المحتوى المنشور فقط.</span>
          <Link href="/admin/content">رجوع للمحرر</Link>
        </div>
      ) : null}
      <StoreHeader overlay initialNav={headerNav} initialSettings={settings} commerce={commerce} />

      <main id="main-content">
        {sectionList.map((section, idx) => {
          if (section.type === 'hero') return renderHero(section, idx);
          if (section.type === 'products') return renderProducts(section, idx);
          if (section.type === 'statement') return renderStatement(section, idx);
          if (section.type === 'cta') return renderFinal(section, idx);
          return null;
        })}

        {collections.length > 0 && (
          <section className="home-collections" aria-label="المجموعات">
            <div className="home-section-head">
              <span>COLLECTIONS</span>
              <span>{String(collections.length).padStart(2, '0')} EDITS</span>
            </div>
            <div className="home-collection-grid">
              {collections.map((c) => (
                <Link className="home-collection-card" href={`/shop?collection=${encodeURIComponent(c.slug)}`} key={c.id}>
                  <div className="home-collection-media">
                    {c.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.image} alt={c.name} loading="lazy" decoding="async" />
                    ) : null}
                  </div>
                  <div className="home-collection-copy">
                    <b>{c.name}</b>
                    <span>{String(c.count).padStart(2, '0')} PIECES ↗</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {drop && (
          <section className="home-ribbon" aria-label="الإصدار الحالي">
            <span>CURRENT DROP</span>
            <b><Link href={`/drops/${drop.slug}`}>{drop.name} ↗</Link></b>
            {drop.status === 'SCHEDULED' && drop.releaseDate ? (
              <CountdownTimer target={drop.releaseDate} label="RELEASE" />
            ) : drop.releaseDate ? (
              <span dir="ltr">
                RELEASE {new Date(drop.releaseDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
              </span>
            ) : null}
            {drop.description && <p lang="ar" dir="rtl">{drop.description}</p>}
          </section>
        )}

        {lookbooks.length > 0 && (
          <section className="home-lookbooks" aria-label="اللوك بوك">
            <div className="home-section-head">
              <span>LOOKBOOK</span>
              <span>{String(lookbooks.length).padStart(2, '0')} STORIES</span>
            </div>
            {lookbooks.map((lb) => (
              <div className="home-lookbook" key={lb.id}>
                <h3>{lb.title}</h3>
                <div className="home-lookbook-grid">
                  {lb.images.map((im, i) => (
                    <figure key={i}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={im.url} alt={im.caption || lb.title} loading="lazy" decoding="async" />
                      {im.caption ? <figcaption>{im.caption}</figcaption> : null}
                    </figure>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        <section className="home-facts" aria-label="معلومات الشراء والشحن">
          <div className="home-fact">
            <b>توصيل خلال 24–48 ساعة</b>
            <span>القاهرة والجيزة خلال 24–48 ساعة من تأكيد الدفع، وباقي المحافظات خلال 2–4 أيام عمل.</span>
          </div>
          <div className="home-fact">
            <b>استبدال خلال 14 يومًا</b>
            <span>القطعة بحالتها الأصلية، غير مستخدمة، مع البطاقة والغلاف.</span>
          </div>
          <div className="home-fact">
            <b>{commerce ? paymentShortAr(commerce) : 'الدفع عبر InstaPay'}</b>
            <span>{commerce ? paymentSummary(commerce) : 'يتم تأكيد الطلب بعد مراجعة التحويل.'}</span>
          </div>
        </section>

        <footer className="home-foot">
          <div className="home-foot-top">
            <div className="home-foot-brandcol">
              <Link className="home-foot-brand" href="/" aria-label="SNAKE — الرئيسية">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="home-foot-logo" src="/img/brand/snake-logo-white.png" alt="SNAKE" width={1600} height={882} loading="lazy" decoding="async" />
              </Link>
              <p className="home-foot-tag" lang="ar" dir="rtl">
                إصدارات محدودة من القاهرة.
              </p>
            </div>
            <nav className="home-foot-nav" aria-label="Footer">
              {footerLinks.map((item, i) =>
                /^https?:\/\//i.test(item.href) ? (
                  <a key={`${item.href}-${i}`} href={item.href} target="_blank" rel="noreferrer">
                    {item.label}
                  </a>
                ) : (
                  <Link key={`${item.href}-${i}`} href={item.href}>
                    {item.label}
                  </Link>
                ),
              )}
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
            <span>{commerce ? paymentShortEn(commerce) : 'INSTAPAY'} · 14 DAY EXCHANGE</span>
          </div>
          <div className="home-foot-word" aria-hidden="true">
            SNAKE
          </div>
        </footer>
      </main>
    </div>
  );
}
