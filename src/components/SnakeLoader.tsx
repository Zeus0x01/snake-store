'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

type Phase = 'playing' | 'leaving' | 'gone';

export default function SnakeLoader() {
  const pathname = usePathname();
  const skipRoute = !!pathname && pathname.startsWith('/admin');
  const [phase, setPhase] = useState<Phase>('playing');

  useEffect(() => {
    if (skipRoute) {
      setPhase('gone');
      return;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      const timer = window.setTimeout(() => setPhase('gone'), 240);
      return () => window.clearTimeout(timer);
    }

    const leaveTimer = window.setTimeout(() => setPhase('leaving'), 1120);
    const goneTimer = window.setTimeout(() => setPhase('gone'), 1780);
    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(goneTimer);
    };
  }, [skipRoute]);

  if (skipRoute || phase === 'gone') return null;

  return (
    <div
      className={`snake-loader${phase === 'leaving' ? ' is-leaving' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="جاري تحميل SNAKE"
    >
      <div className="snake-loader-inner" aria-hidden="true">
        <div className="snake-loader-mark-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="snake-loader-mark"
            src="/img/brand/snake-logo-white-mark.png"
            alt=""
            width={1200}
            height={582}
            fetchPriority="high"
          />
          <span className="snake-loader-shine">
            <i />
          </span>
        </div>

        <div className="snake-loader-meta">
          <span>LOADING</span>
          <span className="snake-loader-track">
            <b />
          </span>
          <span>DROP 01 — CAIRO</span>
        </div>
      </div>
    </div>
  );
}
