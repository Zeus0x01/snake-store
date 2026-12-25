import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ProductExperience from '@/components/ProductExperience';
import ProductRail from '@/components/ProductRail';
import { getProductBySlug } from '@/lib/products';
import { egp } from '@/lib/money';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { paymentSummary } from '@/lib/commerce';
import { getCommerceConfig } from '@/server/commerce';
import { getProductDiscovery } from '@/server/recommendations';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [p, commerce] = await Promise.all([getProductBySlug(slug), getCommerceConfig()]);
  if (!p) return { title: 'المنتج غير متاح — SNAKE' };
  return {
    title: `${p.name} — SNAKE DROP 01`,
    description: `${p.name} — ${p.sub}. ${p.price > 0 ? egp(p.price) : 'السعر قريبًا.'} ${paymentSummary(commerce)} التوصيل لكل مصر.`,
    openGraph: { images: [p.images[0] || '/img/shed/burgundy.webp'] },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [gate, p, commerce] = await Promise.all([
    getStorefrontGate(),
    getProductBySlug(slug),
    getCommerceConfig(),
  ]);
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;
  if (!p) notFound();
  const discovery = await getProductDiscovery(p.id);

  const relatedHeading =
    discovery.relatedKind === 'drop' && discovery.dropName
      ? `MORE FROM ${discovery.dropName.toUpperCase()}`
      : 'YOU MAY ALSO LIKE';
  const relatedEyebrow =
    discovery.relatedKind === 'drop'
      ? 'SAME DROP'
      : discovery.relatedKind === 'collection'
        ? 'SAME COLLECTION'
        : 'MORE TO EXPLORE';
  const relatedNote =
    discovery.relatedKind === 'drop'
      ? 'قطع أخرى من نفس الإصدار.'
      : discovery.relatedKind === 'collection'
        ? 'قطع من نفس المجموعة.'
        : 'قطع أخرى متاحة الآن من المتجر.';

  return (
    <div className="st st-pdp-page st-dark-page">
      <StoreHeader commerce={commerce} />
      <main id="main-content" className="st-wrap">
        <nav className="pdp-breadcrumb" aria-label="مسار التنقل">
          <Link href="/shop">SHOP</Link>
          <span aria-hidden="true">/</span>
          {discovery.drop ? (
            <>
              <Link href={`/drops/${discovery.drop.slug}`}>{discovery.drop.name.toUpperCase()}</Link>
              <span aria-hidden="true">/</span>
            </>
          ) : null}
          <span aria-current="page">{p.code}</span>
        </nav>

        <ProductExperience product={p} commerce={commerce} />

        <ProductRail
          id="complete-the-look"
          eyebrow="STYLED WITH"
          heading="COMPLETE THE LOOK"
          note="قطع مختارة لتكمل بها الإطلالة."
          products={discovery.curated}
        />
        <ProductRail
          id="more-to-explore"
          eyebrow={relatedEyebrow}
          heading={relatedHeading}
          note={relatedNote}
          products={discovery.related}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
