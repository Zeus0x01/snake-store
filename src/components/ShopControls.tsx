'use client';

import Link from 'next/link';
import { useId } from 'react';
import { PRODUCT_SORT_OPTIONS, type ProductSort } from '@/lib/catalog-query';

export default function ShopControls({
  q,
  sort,
  total,
  collectionSlug,
  clearHref,
}: {
  q: string;
  sort: ProductSort;
  total: number;
  collectionSlug?: string | null;
  clearHref: string;
}) {
  const qId = useId();
  const sortId = useId();
  const hasFilters = Boolean(q) || sort !== 'default';

  return (
    <div className="shop-controls-wrap">
      <form className="shop-controls" method="get" action="/shop" role="search" aria-label="بحث وترتيب المنتجات">
        {collectionSlug ? <input type="hidden" name="collection" value={collectionSlug} /> : null}

        <div className="shop-control shop-control--search">
          <label htmlFor={qId}>SEARCH — بحث</label>
          <div className="shop-search-field">
            <input
              id={qId}
              name="q"
              type="search"
              defaultValue={q}
              maxLength={80}
              placeholder="اسم القطعة أو الكود…"
              autoComplete="off"
              enterKeyHint="search"
            />
            <button type="submit" className="shop-search-submit" aria-label="بحث">
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>

        <div className="shop-control shop-control--sort">
          <label htmlFor={sortId}>SORT — ترتيب</label>
          <select
            id={sortId}
            name="sort"
            defaultValue={sort}
            onChange={(e) => {
              const form = e.currentTarget.form;
              if (form) form.requestSubmit();
            }}
          >
            {PRODUCT_SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="shop-controls-meta" role="status" aria-live="polite">
          <span className="shop-controls-count">
            {String(total).padStart(2, '0')} {total === 1 ? 'PIECE' : 'PIECES'}
          </span>
          {hasFilters ? (
            <Link href={clearHref} className="shop-controls-clear">
              مسح البحث والترتيب
            </Link>
          ) : null}
        </div>
      </form>
    </div>
  );
}
