import Link from 'next/link';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

function cardImage(p: PublicProduct) {
  return p.images[1] || p.images[0] || p.frames[0] || '/img/viper-hero.webp';
}

export default function ShopList({ products }: { products: PublicProduct[] }) {
  return (
    <div className={`shop-grid${products.length === 1 ? ' shop-grid--one' : ''}`}>
      {products.map((p, i) => {
        const available = p.sizes.filter((s) => (p.stock[s] ?? 0) > 0);

        return (
          <article className="shop-piece" key={p.id}>
            <Link className="shop-piece-media" href={`/product/${p.slug}`} aria-label={`${p.name} — view piece`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cardImage(p)}
                alt={`${p.name} — ${p.sub}`}
                loading={i === 0 ? 'eager' : 'lazy'}
                fetchPriority={i === 0 ? 'high' : 'auto'}
              />
              <span className="shop-piece-index">{String(i + 1).padStart(2, '0')}</span>
              <span className="shop-piece-badge">{p.badge || 'DROP 01'}</span>
            </Link>

            <div className="shop-piece-copy">
              <div className="shop-piece-head">
                <span>{p.code}</span>
                <span>{p.sizeLabel}</span>
              </div>

              <h2>
                <Link href={`/product/${p.slug}`}>{p.name}</Link>
              </h2>
              <p className="shop-piece-sub" lang="ar" dir="rtl">
                {p.sub}
              </p>

              <div className="shop-piece-buy">
                <span className="shop-piece-price">{egp(p.price)}</span>
                <div className="shop-piece-colors" aria-label="الألوان">
                  {p.variants.map((c) => (
                    <i key={c} style={{ background: c }} title={c} />
                  ))}
                </div>
              </div>

              <p className="shop-piece-blurb" lang="ar" dir="rtl">
                {p.blurb}
              </p>

              <div className="shop-piece-sizes" aria-label="المقاسات المتاحة">
                {p.sizes.map((s) => {
                  const stock = p.stock[s] ?? 0;
                  return (
                    <Link
                      key={s}
                      className={`shop-size${stock <= 0 ? ' is-sold' : ''}`}
                      href={stock > 0 ? `/product/${p.slug}?size=${s}` : `/product/${p.slug}`}
                      aria-disabled={stock <= 0}
                    >
                      {s}
                      <small>{stock <= 0 ? 'SOLD' : stock <= 3 ? `${stock} LEFT` : 'IN STOCK'}</small>
                    </Link>
                  );
                })}
              </div>

              <Link className="st-btn shop-piece-cta" href={`/product/${p.slug}`}>
                SHOP {p.name} <span aria-hidden="true">↗</span>
              </Link>

              <p className="shop-piece-stock">
                {available.length > 0 ? 'IN STOCK — READY TO SHIP' : 'CURRENTLY SOLD OUT'}
              </p>
            </div>
          </article>
        );
      })}
    </div>
  );
}
