'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { egp } from '@/lib/money';
import type { PublicProduct } from '@/lib/product-types';

const TYPE_LABELS: Record<string, string> = {
  hoodie: 'هودي',
  tee: 'تيشيرت',
  longsleeve: 'لانج سليف',
  zip: 'زيب هودي',
};

type SortKey = 'featured' | 'price-asc' | 'price-desc' | 'name';

function accentStroke(hex: string) {
  const lum =
    (parseInt(hex.slice(1, 3), 16) * 0.2126 +
      parseInt(hex.slice(3, 5), 16) * 0.7152 +
      parseInt(hex.slice(5, 7), 16) * 0.0722) /
    255;
  return lum > 0.7 || lum < 0.12 ? '#8E8B84' : hex;
}

function Padding(n: number) {
  return String(n).padStart(2, '0');
}

function Piece({ p, i }: { p: PublicProduct; i: number }) {
  return (
    <article
      className={'cat-item' + (i % 2 === 1 ? ' flip' : '')}
      style={
        {
          '--accent': p.accent,
          '--accent-stroke': accentStroke(p.accent),
        } as React.CSSProperties
      }
    >
      <div className="cat-head">
        <div className="cat-idx">{Padding(i + 1)}</div>
        <div className="cat-meta">
          <div>
            <b>{p.name}</b>
          </div>
          <div className={p.hot ? 'hot' : ''}>{p.badge}</div>
          <div>{p.code}</div>
        </div>
      </div>

      <Link className="cat-media" href={`/product/${p.slug}`} aria-label={`${p.name} — التفاصيل`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.images[0] || p.frames[0]} alt={`${p.name} — ${p.sub}`} loading={i < 2 ? 'eager' : 'lazy'} />
        {p.images[1] && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="cat-img-alt" src={p.images[1]} alt="" loading="lazy" aria-hidden="true" />
          </>
        )}
      </Link>

      <div className="cat-info">
        <h2>
          <Link href={`/product/${p.slug}`}>{p.name}</Link> <em>{p.nameAr}</em>
        </h2>
        <p>{p.sub}</p>

        <div className="cat-colors">
          <span>COLORS</span>
          {p.variants.map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
        </div>

        <div className="cat-price-row">
          <span className="cat-label">
            {p.sizeLabel} / {p.sizes.join(' · ')}
          </span>
          <span className="cat-price">{egp(p.price)}</span>
        </div>

        <div className="cat-sizes" aria-label="المقاسات المتاحة">
          {p.sizes.map((s) => {
            const stock = p.stock[s] ?? 0;
            if (stock <= 0) {
              return (
                <span className="cat-size sold" key={s}>
                  {s}
                  <span>SOLD</span>
                </span>
              );
            }
            return (
              <Link className="cat-size" key={s} href={`/product/${p.slug}?size=${s}`}>
                {s}
                <span>{stock <= 3 ? `${stock} LEFT` : 'IN STOCK'}</span>
              </Link>
            );
          })}
        </div>

        <div className="cat-actions">
          <Link className="st-btn" href={`/product/${p.slug}`}>
            شوف القطعة / DETAIL
          </Link>
          <Link
            className="st-btn st-btn--ghost"
            href={`/product/${p.slug}?size=${p.sizes.find((s) => (p.stock[s] ?? 0) > 0) || p.sizes[0] || ''}`}
          >
            اشتري دلوقتي
          </Link>
        </div>

        <div className="cat-care">{p.care}</div>
      </div>
    </article>
  );
}

export default function ShopList({ products }: { products: PublicProduct[] }) {
  const [type, setType] = useState('all');
  const [sort, setSort] = useState<SortKey>('featured');
  const [size, setSize] = useState('all');
  const [color, setColor] = useState('');
  const [inStock, setInStock] = useState(false);

  const types = useMemo(() => [...new Set(products.map((p) => p.type))], [products]);
  const sizes = useMemo(() => [...new Set(products.flatMap((p) => p.sizes))], [products]);
  const colors = useMemo(() => [...new Set(products.flatMap((p) => p.variants || []))], [products]);

  const visible = useMemo(() => {
    let filtered = type === 'all' ? [...products] : products.filter((p) => p.type === type);
    if (size !== 'all') filtered = filtered.filter((p) => (p.stock[size] ?? 0) > 0);
    if (color) filtered = filtered.filter((p) => (p.variants || []).includes(color));
    if (inStock) filtered = filtered.filter((p) => p.sizes.some((s) => (p.stock[s] ?? 0) > 0));
    if (sort === 'price-asc') filtered.sort((a, b) => a.price - b.price);
    else if (sort === 'price-desc') filtered.sort((a, b) => b.price - a.price);
    else if (sort === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
    return filtered;
  }, [products, type, sort, size, color, inStock]);

  return (
    <>
      <div className="shop-tools">
        <div className="shop-chips" role="group" aria-label="فلترة حسب النوع">
          <button
            type="button"
            className={'shop-chip' + (type === 'all' ? ' active' : '')}
            aria-pressed={type === 'all'}
            onClick={() => setType('all')}
          >
            الكل
          </button>
          {types.map((t) => (
            <button
              key={t}
              type="button"
              className={'shop-chip' + (type === t ? ' active' : '')}
              aria-pressed={type === t}
              onClick={() => setType(t)}
            >
              {TYPE_LABELS[t] || t}
            </button>
          ))}
        </div>
        <div className="shop-filters">
          <select className="st-select shop-select" value={size} onChange={(e) => setSize(e.target.value)} aria-label="فلترة بالمقاس">
            <option value="all">كل المقاسات</option>
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <div className="shop-colors" role="group" aria-label="فلترة باللون">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                className="shop-color"
                style={{ background: c }}
                aria-pressed={color === c}
                aria-label={`لون ${c}`}
                title={c}
                onClick={() => setColor(color === c ? '' : c)}
              />
            ))}
          </div>
          <label className="shop-stock">
            <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> المتاح بس
          </label>
        </div>
        <label className="shop-sort">
          <span className="st-label" style={{ margin: 0, display: 'inline' }}>
            ترتيب:{' '}
          </span>
          <select
            className="st-select"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label="ترتيب القطع"
          >
            <option value="featured">ترتيب الدروب</option>
            <option value="price-asc">السعر: من الأقل</option>
            <option value="price-desc">السعر: من الأعلى</option>
            <option value="name">الاسم أ-ي</option>
          </select>
        </label>
      </div>

      <div className="cat-list">
        {visible.map((p, i) => (
          <Piece key={p.id} p={p} i={i} />
        ))}
      </div>
      {!visible.length && <p className="st-note">مفيش قطع من النوع ده في الدروب الحالي.</p>}
    </>
  );
}
