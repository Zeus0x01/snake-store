import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import ProductGallery from '@/components/ProductGallery';
import AddToCartPanel from '@/components/AddToCartPanel';
import { getProductBySlug, getProducts } from '@/lib/products';
import { egp } from '@/lib/money';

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

  const all = await getProducts();
  const related = all.filter((x) => x.id !== p.id).slice(0, 3);

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="st-section" style={{ paddingBottom: 0 }}>
          <div className="st-kicker">
            <Link href="/shop" className="st-link" style={{ border: 0 }}>
              SHOP
            </Link>{' '}
            / {p.code}
          </div>
        </div>

        <div className="pdp">
          <ProductGallery images={p.images} name={p.name} />
          <div className="pdp-info">
            <h1 className="pdp-name">
              {p.name}
              <em>{p.nameAr} · {p.sub}</em>
            </h1>
            <AddToCartPanel product={p} />
          </div>
        </div>

        <section className="pdp-story">
          <div className="story-row">
            <span className="mono">THE SILHOUETTE</span>
            <h2>{p.name}</h2>
            <p>{p.blurb}</p>
          </div>
          <div className="story-row">
            <span className="mono">THE MATERIAL</span>
            <h2>{p.sub}</h2>
            <p>
              {p.sizeLabel} · {p.sizes.join(' · ')} — {p.care}
            </p>
          </div>
        </section>

        {related.length > 0 && (
          <div className="st-section">
            <div className="st-head">
              <h2 className="st-h2">كمّل الدروب</h2>
              <span className="st-count">03 PIECES</span>
            </div>
            <div className="more-list">
              {related.map((r, i) => (
                <Link className="more-item" href={`/product/${r.slug}`} key={r.id}>
                  <span className="more-idx">{String(i + 1).padStart(2, '0')}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="more-img" src={r.images[0] || r.frames[0]} alt={r.name} loading="lazy" />
                  <span className="more-info">
                    <b>{r.name}</b>
                    <em>
                      {r.nameAr} · {r.sub}
                    </em>
                  </span>
                  <span className="more-price">{egp(r.price)}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
          <SiteFooter />
    </div>
  );
}
