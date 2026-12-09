'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getWishIds, subscribeWish, toggleWishId } from '@/lib/wishlist-client';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

export default function WishlistView({ products }: { products: PublicProduct[] }) {
  const [ids, setIds] = useState<string[] | null>(null);

  useEffect(() => {
    setIds(getWishIds());
    return subscribeWish((next) => setIds(next));
  }, []);

  if (ids === null) return <div className="st-empty">جاري التحميل…</div>;

  const wished = products.filter((p) => ids.includes(p.id));

  if (!wished.length) {
    return (
      <div className="st-empty">
        <h2>المفضلة فاضية</h2>
        <p>دوس على القلب في أي قطعة وهتظهر هنا.</p>
        <Link className="st-btn" href="/shop">
          شوف الدروب
        </Link>
      </div>
    );
  }

  return (
    <div className="more-list">
      {wished.map((p, i) => (
        <div className="more-item" key={p.id}>
          <span className="more-idx">{String(i + 1).padStart(2, '0')}</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="more-img" src={p.images[0] || p.frames[0]} alt={p.name} loading="lazy" />
          <span className="more-info">
            <Link href={`/product/${p.slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
              <b>{p.name}</b>
            </Link>
            <em>
              {p.nameAr} · {p.sub}
            </em>
          </span>
          <span className="more-price">{egp(p.price)}</span>
          <button
            type="button"
            className="st-remove"
            aria-label={`إزالة ${p.name} من المفضلة`}
            onClick={() => setIds(toggleWishId(p.id))}
          >
            حذف
          </button>
        </div>
      ))}
    </div>
  );
}
