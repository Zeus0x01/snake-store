'use client';

import { useState } from 'react';

export default function AdminLogin() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (res.ok) {
      window.location.reload();
      return;
    }
    const data = await res.json().catch(() => ({}));
    setError(data.error || 'مش قادر أدخل');
    setBusy(false);
  }

  return (
    <form className="st-login" onSubmit={submit}>
      <div className="st-kicker">SNAKE / ADMIN</div>
      <h1 className="st-h2">دخول الإدارة</h1>
      <div className="st-field">
        <label className="st-label" htmlFor="admin-pw">
          الباسورد
        </label>
        <input
          id="admin-pw"
          className="st-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
        />
      </div>
      {error && <div className="st-error">{error}</div>}
      <button className="st-btn st-btn--block" type="submit" disabled={busy} style={{ marginTop: 14 }}>
        {busy ? '…' : 'دخول'}
      </button>
      <p className="st-note">الباسورد في ملف .env (ADMIN_PASSWORD). غيّره في الإنتاج.</p>
    </form>
  );
}
