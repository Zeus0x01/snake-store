import Link from 'next/link';
import { getPublicNav } from '@/server/cms';
import { getPublicSettings } from '@/server/settings';

const FALLBACK_FOOTER = [
  { label: 'SHOP', href: '/shop' },
  { label: 'ABOUT', href: '/about' },
  { label: 'POLICIES', href: '/policies' },
  { label: 'TRACK ORDER', href: '/track-order' },
];

function isExternal(href: string) {
  return /^https?:\/\//i.test(href) || href.startsWith('mailto:') || href.startsWith('tel:');
}

export default async function SiteFooter() {
  let nav = FALLBACK_FOOTER as { label: string; href: string }[];
  let waHref: string | null = null;
  let instagramHref: string | null = null;

  try {
    const [footerNav, settings] = await Promise.all([getPublicNav('footer'), getPublicSettings()]);
    if (footerNav.length) nav = footerNav.map((n) => ({ label: n.label, href: n.href }));
    const waNum = String(settings.whatsappNumber || '').replace(/\D/g, '');
    waHref =
      waNum.length >= 10
        ? `https://wa.me/${waNum}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`
        : null;
    const ig = String(settings.instagramUrl || '').trim();
    instagramHref = /^https?:\/\//.test(ig) ? ig : null;
  } catch {
    const waNum = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
    waHref =
      waNum.length >= 10
        ? `https://wa.me/${waNum}?text=${encodeURIComponent('مرحبًا SNAKE، لدي استفسار')}`
        : null;
    const ig = (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim();
    instagramHref = /^https?:\/\//.test(ig) ? ig : null;
  }

  return (
    <footer className="site-foot">
      <div className="site-foot-top">
        <div className="site-foot-brandcol">
          <Link className="site-foot-brand" href="/" aria-label="SNAKE — الرئيسية">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="site-foot-logo" src="/img/brand/snake-logo-white.png" alt="SNAKE" width={1600} height={882} loading="lazy" />
          </Link>
          <p className="site-foot-tag">إصدارات محدودة من القاهرة.</p>
        </div>
        <nav className="site-foot-nav" aria-label="Footer">
          {nav.map((item, i) =>
            isExternal(item.href) ? (
              <a key={`${item.href}-${i}`} href={item.href} target="_blank" rel="noreferrer">
                {item.label}
              </a>
            ) : (
              <Link key={`${item.href}-${i}`} href={item.href}>
                {item.label}
              </Link>
            ),
          )}
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer">
              CONTACT
            </a>
          )}
          {instagramHref && (
            <a href={instagramHref} target="_blank" rel="noreferrer">
              INSTAGRAM
            </a>
          )}
        </nav>
      </div>
      <div className="site-foot-row mono">
        <span>© 2026 SNAKE — CAIRO</span>
        <span>24—48H PREP · 14 DAY EXCHANGE</span>
      </div>
      <div className="site-foot-word" aria-hidden="true">
        SNAKE
      </div>
    </footer>
  );
}
