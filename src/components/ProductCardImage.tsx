'use client';

import { useEffect, useState } from 'react';
import { imageSrcSet, sizedImage } from '@/lib/images';
import type { PublicProduct } from '@/lib/product-types';

const FALLBACK_IMAGE = '/img/shed/burgundy.webp';

export default function ProductCardImage({
  product,
  sizes,
  priority = false,
}: {
  product: PublicProduct;
  sizes: string;
  priority?: boolean;
}) {
  const [image, setImage] = useState(product.images[0] || product.frames[0] || FALLBACK_IMAGE);
  const [swapping, setSwapping] = useState(false);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ productId?: string; image?: string }>).detail;
      if (detail?.productId === product.id && detail.image) {
        setImage((current) => {
          if (current !== detail.image) setSwapping(true);
          return detail.image as string;
        });
      }
    };
    window.addEventListener('snake:product-color', handler);
    return () => window.removeEventListener('snake:product-color', handler);
  }, [product.id]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={image}
      className={swapping ? 'pci-img is-swapping' : 'pci-img'}
      src={sizedImage(image, 800)}
      srcSet={imageSrcSet(image)}
      sizes={sizes}
      alt={`${product.name} — ${product.sub}`}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
    />
  );
}
