import Link from 'next/link';

function whatsappHref(): string | null {
  const num = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`;
}

function instagramHref(): string | null {
  const url = (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim();
  return /^https?:\/\//.test(url) ? url : null;
}

export default function SiteFooter() {
  const wa = whatsappHref();
  const instagram = instagramHref();

  return (
    <footer className="site-foot">
      <div className="site-foot-top">
        <Link className="site-foot-brand" href="/" aria-label="SNAKE — الرئيسية">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="site-foot-logo" src="/img/brand/snake-logo-white.png" alt="SNAKE" width={1600} height={882} loading="lazy" />
        </Link>
        <nav className="site-foot-nav" aria-label="Footer">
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
      <div className="site-foot-row mono">
        <span>© 2026 SNAKE — CAIRO</span>
        <span>INSTAPAY · 14 DAY EXCHANGE</span>
      </div>
      <div className="site-foot-word" aria-hidden="true">
        SNAKE
      </div>
    </footer>
  );
}
