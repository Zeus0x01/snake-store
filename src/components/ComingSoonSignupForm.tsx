'use client';

import { useState } from 'react';

export default function ComingSoonSignupForm() {
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const res = await fetch('/api/coming-soon-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'تعذّر التسجيل — حاول مرة أخرى');
      } else {
        setMessage(data.message || 'تم التسجيل');
        setContact('');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم — حاول مرة أخرى');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label htmlFor="coming-soon-contact" style={{ fontSize: 12, fontWeight: 600 }}>
        رقم الواتساب أو الإيميل
      </label>
      <input
        id="coming-soon-contact"
        type="text"
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        placeholder="07xxxxxxxx أو name@email.com"
        required
        style={{
          padding: '12px 14px',
          border: '1px solid var(--snk-line)',
          background: 'var(--snk-paper)',
          color: 'var(--snk-ink)',
          fontSize: 14,
          fontFamily: 'inherit',
        }}
      />
      <button
        type="submit"
        disabled={busy || !contact.trim()}
        style={{
          padding: '12px 18px',
          border: 'none',
          background: '#3d1a36',
          color: '#f2f1ec',
          fontWeight: 900,
          cursor: busy ? 'wait' : 'pointer',
          fontFamily: 'inherit',
        }}
      >
        {busy ? 'جاري الإرسال…' : 'بلّغني'}
      </button>
      {message && <div role="status" style={{ fontSize: 13, color: '#131210' }}>{message}</div>}
      {error && <div role="alert" style={{ fontSize: 13, color: '#7a1f1f' }}>{error}</div>}
    </form>
  );
}