import Link from 'next/link';

function whatsappHref(): string | null {
  const num = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent('أهلًا SNAKE، عندي استفسار')}`;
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
          SNAKE<sup>®</sup>
        </Link>
        <nav className="site-foot-nav" aria-label="Footer">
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
      <div className="site-foot-row mono">
        <span>© 2026 SNAKE — CAIRO</span>
        <span>CASH ON DELIVERY · 14 DAY EXCHANGE</span>
      </div>
      <div className="site-foot-word" aria-hidden="true">
        SNAKE
      </div>
    </footer>
  );
}
