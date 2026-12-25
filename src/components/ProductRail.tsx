import Link from 'next/link';
import QuickAdd from '@/components/QuickAdd';
import ProductCardImage from '@/components/ProductCardImage';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

export default function ProductRail({
  id,
  eyebrow,
  heading,
  note,
  products,
}: {
  id: string;
  eyebrow: string;
  heading: string;
  note?: string;
  products: PublicProduct[];
}) {
  if (!products.length) return null;
  const titleId = `${id}-title`;

  return (
    <section className="pdp-rail" id={id} aria-labelledby={titleId}>
      <div className="pdp-rail-head">
        <span className="pdp-rail-eyebrow">{eyebrow}</span>
        <h2 id={titleId}>{heading}</h2>
        {note ? (
          <p lang="ar" dir="rtl">
            {note}
          </p>
        ) : null}
      </div>

      <div className="pdp-rail-grid">
        {products.map((p) => {
          const price = p.effectivePrice ?? p.price;
          return (
            <article className="pdp-rail-card" key={p.id}>
              <Link className="pdp-rail-media" href={`/product/${p.slug}`} aria-label={`${p.name} — عرض المنتج`}>
                <ProductCardImage product={p} sizes="(max-width: 899px) 74vw, 25vw" />
                {p.badge ? <span className="pdp-rail-badge">{p.badge}</span> : null}
              </Link>

              <div className="pdp-rail-copy">
                <span className="pdp-rail-code">
                  {p.code} · {p.sizeLabel}
                </span>
                <h3>
                  <Link href={`/product/${p.slug}`}>{p.name}</Link>
                </h3>
                <span className="pdp-rail-price">{price > 0 ? egp(price) : 'السعر قريبًا'}</span>
                <QuickAdd product={p} />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
