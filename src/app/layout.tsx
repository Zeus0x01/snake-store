import type { Metadata, Viewport } from 'next';
import SnakeLoader from '@/components/SnakeLoader';
import MetaPixel from '@/components/MetaPixel';
import CartTracker from '@/components/CartTracker';
import './globals.css';
import './store.css';
import './shop.css';
import './home.css';
import './loader.css';
import './brand.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title: 'SNAKE — DROP 01 / CAIRO',
  description:
    'SNAKE DROP 01 — أربع قطع من الملابس بتصميم من القاهرة: هوديان زيپ وطقمان كاملان. الدفع عبر InstaPay والتوصيل خلال 24–48 ساعة.',
  openGraph: {
    title: 'SNAKE — DROP 01',
    description: 'DROP 01 · CAIRO · FOUR PIECES',
    type: 'website',
    images: ['/img/shed/burgundy.webp'],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['/img/shed/burgundy.webp'],
  },
};

export const viewport: Viewport = {
  themeColor: '#0A0A0A',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <SnakeLoader />
        <MetaPixel />
        <CartTracker />
        {children}
      </body>
    </html>
  );
}
