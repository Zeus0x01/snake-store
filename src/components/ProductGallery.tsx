'use client';

import { useMemo, useRef, useState } from 'react';

export default function ProductGallery({ images, name }: { images: string[]; name: string }) {
  const list = useMemo(() => [...new Set(images.filter(Boolean))], [images]);
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const touchX = useRef<number | null>(null);
  const main = list[active] || '/img/viper-hero.webp';
  const total = String(list.length || 1).padStart(2, '0');

  function step(dir: number) {
    setActive((a) => {
      const n = list.length;
      if (!n) return 0;
      return (a + dir + n) % n;
    });
    setZoomed(false);
  }

  return (
    <div className="pdp-gallery" data-testid="product-gallery">
      <div className="pdp-main-wrap">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={active}
          className={`pdp-main${zoomed ? ' is-zoomed' : ''}`}
          src={main}
          alt={`${name} — SNAKE DROP 01`}
          role="button"
          tabIndex={0}
          aria-label={zoomed ? 'إغلاق التكبير' : 'تكبير الصورة'}
          onClick={() => setZoomed((z) => !z)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setZoomed((z) => !z);
            }
          }}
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

        <span className="pdp-image-count">
          {String(active + 1).padStart(2, '0')} / {total}
        </span>
        <span className="pdp-zoom-hint" aria-hidden="true">
          {zoomed ? 'CLOSE' : 'CLICK TO ZOOM'}
        </span>

        {list.length > 1 && (
          <>
            <button className="pdp-arrow pdp-arrow--prev" type="button" onClick={() => step(-1)} aria-label="الصورة السابقة">
              ←
            </button>
            <button className="pdp-arrow pdp-arrow--next" type="button" onClick={() => step(1)} aria-label="الصورة التالية">
              →
            </button>
          </>
        )}
      </div>

      {list.length > 1 && (
        <div className="pdp-thumbs" aria-label="صور المنتج">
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
