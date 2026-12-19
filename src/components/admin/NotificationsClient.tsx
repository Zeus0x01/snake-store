'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { adminFetch, useAdminToast, timeAgo, fmtDateTime } from '@/components/admin/AdminUI';
import { enablePushNotifications, pushSupported, sendTestPush } from '@/lib/push-client';

type Notif = {
  id: string;
  type: string;
  category: string;
  title: string;
  body: string;
  relatedOrderId: string | null;
  relatedProductId: string | null;
  createdAt: string;
  read: boolean;
};

export default function NotificationsClient() {
  const toast = useAdminToast();
  const router = useRouter();
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [supported, setSupported] = useState(true);
  const [soundOn, setSoundOn] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ notifications?: Notif[]; unread?: number }>('/api/admin/notifications?limit=100');
    if (res.ok) {
      setNotifs(res.data.notifications || []);
      setUnread(res.data.unread || 0);
    } else toast(res.data.error || 'تعذّر تحميل الإشعارات', true);
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void load();
    setSupported(pushSupported());
    try {
      setSoundOn(window.localStorage.getItem('snake-notif-sound') !== 'off');
    } catch {}
  }, [load]);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    try {
      window.localStorage.setItem('snake-notif-sound', next ? 'on' : 'off');
    } catch {}
    toast(next ? 'تم تفعيل صوت التنبيهات' : 'تم كتم صوت التنبيهات');
  }

  async function markRead(ids: string[]) {
    if (!ids.length) return;
    const res = await adminFetch('/api/admin/notifications', { method: 'PATCH', json: { ids } });
    if (!res.ok) return toast(res.data.error || 'تعذّر التحديث', true);
    setNotifs((list) => list.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)));
    setUnread((u) => Math.max(0, u - ids.filter((id) => notifs.find((n) => n.id === id && !n.read)).length));
  }

  async function markAll() {
    const res = await adminFetch('/api/admin/notifications', { method: 'PATCH', json: { all: true } });
    if (!res.ok) return toast(res.data.error || 'تعذّر التحديث', true);
    setNotifs((list) => list.map((n) => ({ ...n, read: true })));
    setUnread(0);
    toast('تم تعليم كل الإشعارات كمقروءة');
  }

  function openNotif(n: Notif) {
    if (!n.read) void markRead([n.id]);
    if (n.relatedOrderId) router.push(`/admin/orders/${n.relatedOrderId}`);
    else if (n.relatedProductId) router.push(`/admin/products?q=${encodeURIComponent(n.relatedProductId)}`);
  }

  async function enablePush() {
    setBusy('enable');
    const res = await enablePushNotifications();
    setBusy('');
    toast(res.message, !res.ok);
    if (res.ok) void load();
  }

  async function disablePush() {
    setBusy('disable');
    try {
      const reg = await navigator.serviceWorker?.ready;
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await adminFetch('/api/admin/push', { method: 'POST', json: { action: 'unsubscribe', endpoint: sub.endpoint } });
        await sub.unsubscribe().catch(() => undefined);
      } else {
        await adminFetch('/api/admin/push', { method: 'DELETE' });
      }
    } catch {}
    setBusy('');
    toast('تم إلغاء اشتراك إشعارات المتصفح');
  }

  async function testPush() {
    setBusy('test');
    const res = await sendTestPush();
    setBusy('');
    toast(res.message, !res.ok);
    if (res.ok) void load();
  }

  const visible = filter === 'unread' ? notifs.filter((n) => !n.read) : notifs;

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>الإشعارات</h1>
          <p>تنبيهات الطلبات الجديدة، إثباتات الدفع، الدفع المنخفض، والمخزون — داخل اللوحة وعبر Web Push على جهازك.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn" onClick={markAll} disabled={unread === 0}>تعليم الكل كمقروء ({unread})</button>
        </div>
      </div>

      <div className="ad-card" style={{ marginBottom: 14 }}>
        <div className="ad-card-head">
          <div><h2>إشعارات المتصفح (Web Push)</h2><p>تعمل على الكمبيوتر والموبايل بعد تثبيت لوحة الإدارة كتطبيق PWA.</p></div>
          <span className={`ad-badge ${supported ? 'ad-badge--green' : 'ad-badge--red'}`}>{supported ? 'مدعوم على هذا المتصفح' : 'غير مدعوم'}</span>
        </div>
        <div className="ad-card-body ad-row">
          <button type="button" className="ad-btn ad-btn--dark" onClick={enablePush} disabled={!supported || Boolean(busy)}>
            {busy === 'enable' ? 'جاري التفعيل…' : '🔔 تفعيل الإشعارات على هذا الجهاز'}
          </button>
          <button type="button" className="ad-btn" onClick={testPush} disabled={!supported || Boolean(busy)}>
            {busy === 'test' ? 'جاري الإرسال…' : 'إرسال إشعار تجريبي'}
          </button>
          <button type="button" className="ad-btn" onClick={disablePush} disabled={Boolean(busy)}>إلغاء الاشتراك</button>
          <button type="button" className="ad-btn ad-btn--ghost" onClick={toggleSound}>{soundOn ? '🔊 الصوت مفعّل' : '🔇 الصوت مكتوم'}</button>
          {typeof Notification !== 'undefined' && (
            <span className="ad-small ad-muted">حالة الإذن الحالية: {Notification.permission === 'granted' ? 'مسموح' : Notification.permission === 'denied' ? 'مرفوض من المتصفح' : 'لم يُطلب بعد'}</span>
          )}
        </div>
      </div>

      <div className="ad-tabs">
        <button type="button" className={`ad-tab${filter === 'all' ? ' is-active' : ''}`} onClick={() => setFilter('all')}>كل الإشعارات ({notifs.length})</button>
        <button type="button" className={`ad-tab${filter === 'unread' ? ' is-active' : ''}`} onClick={() => setFilter('unread')}>غير المقروءة ({unread})</button>
      </div>

      <div className="ad-card">
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري تحميل الإشعارات…</div>
          ) : visible.length === 0 ? (
            <div className="ad-empty"><b>لا توجد إشعارات</b>{filter === 'unread' ? 'كل الإشعارات مقروءة.' : 'ستظهر هنا إشعارات الطلبات والمخزون تلقائيًا.'}</div>
          ) : (
            <div className="ad-list">
              {visible.map((n) => (
                <div className="ad-list-item" key={n.id} style={{ background: n.read ? undefined : '#f6f8f5', cursor: 'pointer' }} onClick={() => openNotif(n)}>
                  <div className="ad-list-main">
                    <b>
                      {!n.read && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'var(--ad-green)', marginLeft: 7 }} />}
                      {n.title} <span className="ad-badge ad-badge--muted" style={{ marginRight: 6 }}>{n.category}</span>
                    </b>
                    <p>{n.body}</p>
                  </div>
                  <div className="ad-list-side">
                    <span title={fmtDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</span>
                    {n.relatedOrderId && <Link href={`/admin/orders/${n.relatedOrderId}`} className="ad-btn ad-btn--sm" onClick={(e) => e.stopPropagation()}>الطلب ↗</Link>}
                    {!n.read && (
                      <button type="button" className="ad-btn ad-btn--sm" onClick={(e) => { e.stopPropagation(); void markRead([n.id]); }}>تعليم كمقروء</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
