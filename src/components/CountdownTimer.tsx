'use client';

import { useEffect, useState } from 'react';

function parts(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

export default function CountdownTimer({ target, label }: { target: string; label?: string }) {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    const targetMs = new Date(target).getTime();
    const tick = () => setRemaining(Math.max(0, targetMs - Date.now()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [target]);

  if (remaining === null) {
    return <div className="drop-countdown" aria-live="polite">{label ? <span>{label}</span> : null}<b>…</b></div>;
  }
  if (remaining <= 0) {
    return <div className="drop-countdown" aria-live="polite">{label ? <span>{label}</span> : null}<b>الآن</b></div>;
  }
  const p = parts(remaining);
  return (
    <div className="drop-countdown" aria-live="polite">
      {label ? <span>{label}</span> : null}
      <b>
        {p.days > 0 ? `${p.days}ي ` : ''}
        {String(p.hours).padStart(2, '0')}:{String(p.minutes).padStart(2, '0')}:{String(p.seconds).padStart(2, '0')}
      </b>
    </div>
  );
}
