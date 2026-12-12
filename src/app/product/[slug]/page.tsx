import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ProductGallery from '@/components/ProductGallery';
import AddToCartPanel from '@/components/AddToCartPanel';
import { getProductBySlug } from '@/lib/products';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await getProductBySlug(slug);
  if (!p) return { title: 'القطعة مش موجودة — SNAKE' };
  return {
    title: `${p.name} — SNAKE DROP 01`,
    description: `${p.name} — ${p.sub} — ${p.price} EGP. دفع عند الاستلام وتوصيل لكل مصر.`,
    openGraph: { images: [p.images[0] || '/img/viper-hero.webp'] },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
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

        <div className="pdp">
          <ProductGallery images={p.images} name={p.name} />

          <aside className="pdp-info">
            <div className="pdp-heading">
              <div className="pdp-heading-meta">
                <span>DROP 01 — CAIRO</span>
                <span>{p.badge || 'AVAILABLE NOW'}</span>
              </div>
              <h1 className="pdp-name">{p.name}</h1>
              <p className="pdp-sub" lang="ar" dir="rtl">
                {p.sub}
              </p>
            </div>

            <AddToCartPanel product={p} />
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
