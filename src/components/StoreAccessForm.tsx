'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

export default function StoreAccessForm() {
  const router = useRouter();
  const pathname = usePathname();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/store-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'كلمة المرور غير صحيحة');
        setBusy(false);
        return;
      }
      if (pathname && pathname.startsWith('/store-access')) {
        router.push('/');
      }
      router.refresh();
    } catch {
      setError('تعذّر الاتصال بالخادم — يرجى المحاولة مرة أخرى.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ maxWidth: 420, margin: '28px auto 0', textAlign: 'start' }}>
      <label
        htmlFor="store-access-password"
        style={{ display: 'block', fontSize: 12, letterSpacing: '.08em', marginBottom: 8 }}
      >
        كلمة مرور المتجر
      </label>
      <input
        id="store-access-password"
        className="st-input"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        required
        autoFocus
      />
      {error && (
        <div className="st-error" role="alert" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}
      <button className="st-btn st-btn--block" type="submit" disabled={busy || !password} style={{ marginTop: 16 }}>
        {busy ? 'جاري التحقق…' : 'دخول المتجر'}
      </button>
    </form>
  );
}
