import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ProductExperience from '@/components/ProductExperience';
import { getProductBySlug } from '@/lib/products';
import { egp } from '@/lib/money';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return { title: 'المنتج غير متاح — SNAKE' };
  return {
    title: `${p.name} — SNAKE DROP 01`,
    description: `${p.name} — ${p.sub}. ${p.price > 0 ? egp(p.price) : 'السعر قريبًا.'} الدفع عبر InstaPay والتوصيل لكل مصر.`,
    openGraph: { images: [p.images[0] || '/img/shed/burgundy.webp'] },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) notFound();

  return (
    <div className="st st-pdp-page st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
        <div className="pdp-breadcrumb">
          <Link href="/shop">SHOP</Link>
          <span>/</span>
          <span>{p.code}</span>
        </div>

        <ProductExperience product={p} />
      </main>
      <SiteFooter />
    </div>
  );
}
