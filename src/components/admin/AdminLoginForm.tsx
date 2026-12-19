'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function AdminLoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [showEmail, setShowEmail] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('يرجى إدخال كلمة السر');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(showEmail ? { email, password } : { password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'بيانات الدخول غير صحيحة');
        setLoading(false);
        return;
      }
      router.push('/admin');
      router.refresh();
    } catch {
      setError('تعذّر الاتصال بالسيرفر — حاول مرة أخرى');
      setLoading(false);
    }
  }

  return (
    <div className="ad-login">
      <div className="ad-login-card">
        <div className="ad-login-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/img/brand/snake-logo-black-mark.png" alt="SNAKE" />
          <h1>لوحة تحكم SNAKE</h1>
          <p>ادخل بكلمة السر لإدارة الطلبات والمنتجات والمتجر.</p>
        </div>
        <form onSubmit={submit}>
          {showEmail && (
            <label className="ad-field">
              <span>البريد الإلكتروني</span>
              <input
                className="ad-input ad-input-ltr"
                type="email"
                autoComplete="username"
                placeholder="name@snake.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          <label className="ad-field">
            <span>كلمة السر</span>
            <input
              className="ad-input"
              type="password"
              autoFocus
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <div className="ad-alert ad-alert--err">{error}</div>}
          <button type="submit" className="ad-btn ad-btn--dark ad-btn--block" disabled={loading}>
            {loading ? 'جاري الدخول…' : 'دخول لوحة التحكم'}
          </button>
        </form>
        <div className="ad-login-foot">
          <button
            type="button"
            className="ad-btn ad-btn--ghost ad-btn--sm"
            onClick={() => setShowEmail((v) => !v)}
          >
            {showEmail ? 'الدخول بكلمة السر فقط' : 'لدي حساب ببريد إلكتروني'}
          </button>
          <div style={{ marginTop: 8 }}>
            <Link href="/">← العودة إلى المتجر</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
