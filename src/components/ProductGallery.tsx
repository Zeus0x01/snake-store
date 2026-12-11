'use client';

import { useRef, useState } from 'react';

export default function ProductGallery({
  images,
  name,
}: {
  images: string[];
  name: string;
}) {
  const list = images.filter(Boolean);
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const touchX = useRef<number | null>(null);
  const main = list[active] || '/img/viper-hero.webp';

  function step(dir: number) {
    setActive((a) => {
      const n = list.length;
      if (!n) return 0;
      return (a + dir + n) % n;
    });
    setZoomed(false);
  }

  return (
    <div className="pdp-media">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={'pdp-main' + (zoomed ? ' zoomed' : '')}
        src={main}
        alt={`${name} — SNAKE DROP 01`}
        onClick={() => setZoomed((z) => !z)}
        onTouchStart={(e) => {
          touchX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
        }}
      />
      {list.length > 1 && (
        <div className="pdp-thumbs">
          {list.map((src, i) => (
            <button
              key={src + i}
              type="button"
              aria-pressed={i === active}
              aria-label={`صورة ${i + 1}`}
              onClick={() => {
                setActive(i);
                setZoomed(false);
              }}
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
