function whatsappHref(): string | null {
  const num = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  if (num.length < 10) return null;
  return `https://wa.me/${num}?text=${encodeURIComponent('أهلًا SNAKE، عندي استفسار')}`;
}

export default function SiteFooter() {
  const wa = whatsappHref();

  return (
    <footer className="site-foot">
      <nav className="site-foot-nav" aria-label="روابط الموقع">
        <a href="/shop">SHOP</a>
        <a href="/drops">DROPS</a>
        <a href="/journal">JOURNAL</a>
        <a href="/lookbook">LOOKBOOK</a>
        <a href="/about">ABOUT</a>
        <a href="/size-guide">SIZE GUIDE</a>
        <a href="/track-order">TRACK ORDER</a>
        <a href="/#newsletter">NEWSLETTER</a>
      </nav>
      <div className="site-foot-row mono">
        <span>© 2026 SNAKE — CAIRO</span>
        <span>PAY ON DELIVERY · 14 DAY EXCHANGE</span>
        <span>
          INSTAGRAM
          {wa && (
            <>
              {' / '}
              <a href={wa} target="_blank" rel="noreferrer">
                WHATSAPP
              </a>
            </>
          )}
        </span>
      </div>
      <div className="site-foot-word" aria-hidden="true">
        SNAKE
      </div>
    </footer>
  );
}
