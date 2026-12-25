'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

type Phase = 'playing' | 'leaving' | 'gone';

export default function SnakeLoader() {
  const pathname = usePathname();
  // The brand intro plays on the Home landing only, and only once per browser session,
  // so it never delays deep links, refreshes, or repeat visits.
  const hidden = pathname !== '/';
  const [phase, setPhase] = useState<Phase>('playing');

  useEffect(() => {
    if (hidden) {
      setPhase('gone');
      return;
    }

    try {
      if (window.sessionStorage.getItem('snake-intro-seen')) {
        setPhase('gone');
        return;
      }
      window.sessionStorage.setItem('snake-intro-seen', '1');
    } catch {
      /* storage unavailable — play the intro as usual */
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
  }, [hidden]);

  if (hidden || phase === 'gone') return null;

  return (
    <div
      className={`snake-loader${phase === 'leaving' ? ' is-leaving' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="جاري تحميل SNAKE"
    >
      <span className="snake-loader-bands" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>

      <div className="snake-loader-inner" aria-hidden="true">
        <div className="snake-loader-mark-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="snake-loader-mark"
            src="/img/brand/snake-logo-black-mark.png"
            alt=""
            width={1200}
            height={582}
            fetchPriority="high"
          />
          <span className="snake-loader-shine">
            <i />
          </span>
        </div>

        <span className="snake-loader-swatches" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>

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
