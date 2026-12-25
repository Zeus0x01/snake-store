import Link from 'next/link';
import { egp } from '@/lib/money';
import { colorName } from '@/lib/colors';
import type { PublicProduct } from '@/lib/product-types';
import QuickAdd from '@/components/QuickAdd';
import ProductCardImage from '@/components/ProductCardImage';

export default function ShopList({ products }: { products: PublicProduct[] }) {
  return (
    <div className={`shop-grid${products.length === 1 ? ' shop-grid--one' : ''}`}>
      {products.map((p, i) => {
        const available = p.sizes.filter((s) => (p.stock[s] ?? 0) > 0);
        const lowStock = available.length > 0 && available.some((s) => (p.stock[s] ?? 0) <= 3);
        const priced = p.price > 0;

        return (
          <article className="shop-piece" key={p.id}>
            <Link className="shop-piece-media" href={`/product/${p.slug}`} aria-label={`${p.name} — عرض المنتج`}>
              <ProductCardImage product={p} sizes="(max-width: 900px) 100vw, 50vw" priority={i === 0} />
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

              <div className="shop-piece-sizes" aria-label="المقاسات المتاحة">
                {p.sizes.map((s) => {
                  const stock = p.stock[s] ?? 0;
                  const low = stock > 0 && stock <= 3;
                  return (
                    <Link
                      key={s}
                      className={`shop-size${stock <= 0 ? ' is-sold' : ''}${low ? ' is-low' : ''}`}
                      href={stock > 0 ? `/product/${p.slug}?size=${s}` : `/product/${p.slug}`}
                      aria-disabled={stock <= 0}
                      aria-label={
                        stock <= 0
                          ? `المقاس ${s} — غير متوفر`
                          : low
                            ? `المقاس ${s} — بقي ${stock} فقط`
                            : `المقاس ${s} — متوفر`
                      }
                      tabIndex={stock <= 0 ? -1 : undefined}
                    >
                      {s}
                      {stock <= 0 ? <small>SOLD</small> : low ? <small>{stock} LEFT</small> : null}
                    </Link>
                  );
                })}
              </div>

              <p
                className={`shop-piece-stock${
                  !priced ? ' is-soon' : available.length > 0 ? (lowStock ? ' is-low' : ' is-available') : ' is-out'
                }`}
              >
                {!priced
                  ? 'PRICE TO BE ANNOUNCED'
                  : available.length > 0
                    ? lowStock
                      ? 'LIMITED STOCK — READY TO SHIP'
                      : 'IN STOCK — READY TO SHIP'
                    : 'CURRENTLY UNAVAILABLE'}
              </p>

              <p className="shop-piece-blurb" lang="ar" dir="rtl">
                {p.blurb}
              </p>

              <Link className="shop-piece-color-hint" href={`/product/${p.slug}`} lang="ar">
                {p.variants.length > 1
                  ? 'فيه ألوان تانية — دوس هنا'
                  : 'شوف التفاصيل والألوان — دوس هنا'}
              </Link>

              <div className="shop-piece-actions">
                <QuickAdd product={p} />
                <Link className="shop-piece-cta" href={`/product/${p.slug}`}>
                  VIEW PIECE <span aria-hidden="true">↗</span>
                </Link>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
