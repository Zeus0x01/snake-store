'use client';

import { useEffect, useState } from 'react';

export default function ComingSoonCountdown({ dropAt }: { dropAt: string | null }) {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!dropAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [dropAt]);

  if (!dropAt) return null;
  const target = new Date(dropAt).getTime();
  if (Number.isNaN(target)) return null;
  const diff = Math.max(0, target - now);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);

  return (
    <div style={{ display: 'flex', gap: 10, justifyContent: 'center', margin: '18px 0', flexWrap: 'wrap' }} aria-live="polite">
      {[
        { label: 'أيام', value: days },
        { label: 'ساعات', value: hours },
        { label: 'دقائق', value: minutes },
        { label: 'ثواني', value: seconds },
      ].map((item) => (
        <div key={item.label} style={{ minWidth: 70, padding: '10px 12px', border: '1px solid currentColor', borderRadius: 10, textAlign: 'center' }}>
          <div style={{ fontSize: 26, fontWeight: 900, lineHeight: 1 }}>{String(item.value).padStart(2, '0')}</div>
          <div style={{ fontSize: 11, marginTop: 4, opacity: 0.7 }}>{item.label}</div>
        </div>
      ))}
    </div>
  );
}