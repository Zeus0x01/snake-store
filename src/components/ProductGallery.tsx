'use client';

import { useState } from 'react';

export default function ProductGallery({
  images,
  name,
}: {
  images: string[];
  name: string;
}) {
  const list = images.filter(Boolean);
  const [active, setActive] = useState(0);
  const main = list[active] || '/img/viper-hero.webp';

  return (
    <div className="pdp-media">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="pdp-main" src={main} alt={`${name} — SNAKE DROP 01`} />
      {list.length > 1 && (
        <div className="pdp-thumbs">
          {list.map((src, i) => (
            <button
              key={src + i}
              type="button"
              aria-pressed={i === active}
              aria-label={`صورة ${i + 1}`}
              onClick={() => setActive(i)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
