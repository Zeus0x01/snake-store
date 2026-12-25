'use client';

import { useEffect, useState } from 'react';
import ProductGallery from './ProductGallery';
import AddToCartPanel from './AddToCartPanel';
import { trackMetaEvent } from '@/lib/meta-client';
import type { PublicProduct } from '@/lib/product-types';
import type { CommerceConfig } from '@/lib/commerce';

export default function ProductExperience({
  product,
  commerce,
}: {
  product: PublicProduct;
  commerce: CommerceConfig;
}) {
  const [color, setColor] = useState(product.variants?.[0] || '');
  const selectedIndex = product.variants.indexOf(color);

  useEffect(() => {
    trackMetaEvent('ViewContent', {
      content_type: 'product',
      content_ids: [product.id],
      content_name: product.name,
      content_category: product.code,
      value: Number((Math.max(0, product.price) || 0).toFixed(2)),
      currency: 'EGP',
    });
  }, [product.id, product.name, product.code, product.price]);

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

        <AddToCartPanel product={product} color={color} onColorChange={setColor} commerce={commerce} />
      </aside>
    </div>
  );
}
