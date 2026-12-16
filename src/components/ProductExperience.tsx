'use client';

import { useState } from 'react';
import ProductGallery from './ProductGallery';
import AddToCartPanel from './AddToCartPanel';
import type { PublicProduct } from '@/lib/product-types';

export default function ProductExperience({ product }: { product: PublicProduct }) {
  const [color, setColor] = useState(product.variants?.[0] || '');
  const selectedIndex = product.variants.indexOf(color);

  // Colour photos share the same order as the variants list. Keep the selected
  // colour photo first so the gallery stays in sync with the colour selector.
  const images =
    selectedIndex >= 0 && product.images[selectedIndex]
      ? [product.images[selectedIndex], ...product.images.filter((_, i) => i !== selectedIndex)]
      : product.images;

  return (
    <div className="pdp">
      <ProductGallery key={color || 'default'} images={images} name={product.name} />

      <aside className="pdp-info">
        <div className="pdp-heading">
          <div className="pdp-heading-meta">
            <span>DROP 01 — CAIRO</span>
            <span>{product.badge || 'DROP 01'}</span>
          </div>
          <h1 className="pdp-name">{product.name}</h1>
          <p className="pdp-sub" lang="ar" dir="rtl">
            {product.sub}
          </p>
        </div>

        <AddToCartPanel product={product} color={color} onColorChange={setColor} />
      </aside>
    </div>
  );
}
