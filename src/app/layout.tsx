import type { Metadata, Viewport } from 'next';
import './globals.css';
import './store.css';
import './feed.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title: 'SNAKE — DROP 01 / CAIRO',
  description:
    'SNAKE DROP 01 — 6 قطع streetwear، 450 GSM، أوفرسايز. دفع عند الاستلام، دفع بالكارت، استبدال 14 يوم.',
  openGraph: {
    title: 'SNAKE — DROP 01',
    description: '6 قطع · 450 GSM · أوفرسايز · القاهرة',
    type: 'website',
    images: ['/img/viper-hero.webp'],
  },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#FBF8F1',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
