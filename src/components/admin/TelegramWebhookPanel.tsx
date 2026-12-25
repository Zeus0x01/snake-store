'use client';

import { useEffect, useState } from 'react';
import { adminFetch, useAdminToast } from '@/components/admin/AdminUI';

type Status = {
  configured: boolean;
  botUsername: string;
  expectedUrl: string;
  me: { ok: boolean; username?: string; error?: string };
  webhook: { ok: boolean; url?: string; pendingUpdateCount?: number; lastError?: string; error?: string };
};

export default function TelegramWebhookPanel() {
  const toast = useAdminToast();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  async function load() {
    setLoading(true);
    const res = await adminFetch<Status>('/api/admin/telegram/webhook');
    if (res.ok && res.data) setStatus(res.data);
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  async function register() {
    setBusy(true);
    const res = await adminFetch<{ ok: boolean; url?: string; error?: string }>('/api/admin/telegram/webhook', { method: 'POST', json: {} });
    setBusy(false);
    if (res.ok && res.data?.ok) {
      toast('تم تسجيل Webhook بنجاح');
      await load();
    } else {
      toast(res.data?.error || 'تعذّر تسجيل Webhook', true);
    }
  }

  if (loading) return <div className="ad-card">جاري التحميل…</div>;
  if (!status) return null;

  return (
    <div className="ad-card">
      <div className="ad-card-head"><h2>بوت تيليجرام للدفع</h2></div>
      <div className="ad-card-body ad-stack" style={{ fontSize: 13 }}>
        <div>التكوين على السيرفر: {status.configured ? 'نعم' : 'لا'}</div>
        <div>اسم البوت: @{status.botUsername}</div>
        <div>الرابط المتوقع: {status.expectedUrl}</div>
        <div>Webhook مسجل: {status.webhook.url || 'غير مسجل'}</div>
        <div>تحديثات معلقة: {status.webhook.pendingUpdateCount ?? 0}</div>
        {status.webhook.lastError && <div style={{ color: 'var(--ad-red)' }}>آخر خطأ: {status.webhook.lastError}</div>}
        {!status.configured && (
          <div className="ad-alert ad-alert--warn">
            يجب تعيين TELEGRAM_BOT_TOKEN و TELEGRAM_WEBHOOK_SECRET و NEXT_PUBLIC_SITE_URL على السيرفر (لا تُعرض قيمها هنا).
          </div>
        )}
        <button className="ad-btn ad-btn--dark" disabled={busy || !status.configured} onClick={() => void register()}>
          {busy ? 'جاري التسجيل…' : 'تسجيل Webhook'}
        </button>
      </div>
    </div>
  );
}