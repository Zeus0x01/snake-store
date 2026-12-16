import Link from 'next/link';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';
import { imageSrcSet, sizedImage } from '@/lib/images';
import type { PublicProduct } from '@/lib/product-types';

const FALLBACK_IMAGE = '/img/shed/burgundy.webp';

function cardImage(p: PublicProduct) {
  return p.images[0] || p.frames[0] || FALLBACK_IMAGE;
}

export default function ShopList({ products }: { products: PublicProduct[] }) {
  return (
    <div className={`shop-grid${products.length === 1 ? ' shop-grid--one' : ''}`}>
      {products.map((p, i) => {
        const available = p.sizes.filter((s) => (p.stock[s] ?? 0) > 0);
        const priced = p.price > 0;

        return (
          <article className="shop-piece" key={p.id}>
            <Link className="shop-piece-media" href={`/product/${p.slug}`} aria-label={`${p.name} — عرض المنتج`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={sizedImage(cardImage(p), 800)}
                srcSet={imageSrcSet(cardImage(p))}
                sizes="(max-width: 900px) 100vw, 50vw"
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
                <span className="shop-piece-price">{priced ? egp(p.price) : 'السعر قريبًا'}</span>
                <div className="shop-piece-colors" aria-label="اللون">
                  {p.variants.map((c) => (
                    <i key={c} style={{ background: c }} title={colorName(c)} />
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
                VIEW PIECE <span aria-hidden="true">↗</span>
              </Link>

              <Link className="shop-piece-color-hint" href={`/product/${p.slug}`} lang="ar">
                {p.variants.length > 1
                  ? 'فيه ألوان تانية — دوس هنا'
                  : 'شوف التفاصيل والألوان — دوس هنا'}
              </Link>

              <p className="shop-piece-stock">
                {!priced
                  ? 'PRICE TO BE ANNOUNCED'
                  : available.length > 0
                    ? 'IN STOCK — READY TO SHIP'
                    : 'CURRENTLY UNAVAILABLE'}
              </p>
            </div>
          </article>
        );
      })}
    </div>
  );
}
