'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DropAccessForm({ slug }: { slug: string }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/drops/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ slug, code }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'كود الوصول غير صحيح');
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setError('تعذّر التحقق من الكود — حاول مرة أخرى');
      setBusy(false);
    }
  }

  return (
    <form className="drop-access-form" onSubmit={submit}>
      <label>
        <span>كود الوصول</span>
        <input
          className="ad-input ad-input-ltr"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="SNAKE-XXXXXXXX"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
      </label>
      {error ? <p className="drop-access-error" role="alert">{error}</p> : null}
      <button type="submit" className="ad-btn ad-btn--dark" disabled={busy || !code.trim()}>
        {busy ? 'جاري التحقق…' : 'دخول الدروب'}
      </button>
    </form>
  );
}
