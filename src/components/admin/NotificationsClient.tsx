'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { adminFetch, useAdminToast, timeAgo, fmtDateTime } from '@/components/admin/AdminUI';
import {
  disablePushNotifications,
  enablePushNotifications,
  hasPushSubscription,
  pushSupported,
  sendTestPush,
} from '@/lib/push-client';
import {
  NOTIFICATION_CATEGORY_LABELS,
  type NotificationEventOption,
} from '@/lib/notification-catalog';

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

type PrefEvent = NotificationEventOption & { enabled: boolean };

export default function NotificationsClient() {
  const toast = useAdminToast();
  const router = useRouter();
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [supported, setSupported] = useState(true);
  const [pushActive, setPushActive] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [prefEvents, setPrefEvents] = useState<PrefEvent[]>([]);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [res, prefRes, active] = await Promise.all([
      adminFetch<{ notifications?: Notif[]; unread?: number }>('/api/admin/notifications?limit=100'),
      adminFetch<{ events?: PrefEvent[]; soundEnabled?: boolean }>('/api/admin/notifications/preferences'),
      hasPushSubscription(),
    ]);
    if (res.ok) {
      setNotifs(res.data.notifications || []);
      setUnread(res.data.unread || 0);
    } else {
      toast(res.data.error || 'تعذّر تحميل الإشعارات', true);
    }
    if (prefRes.ok) {
      setPrefEvents(prefRes.data.events || []);
      const sound = prefRes.data.soundEnabled !== false;
      setSoundOn(sound);
      try {
        window.localStorage.setItem('snake-notif-sound', sound ? 'on' : 'off');
      } catch {}
    }
    setPushActive(active);
    setPrefsLoading(false);
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void load();
    const ok = pushSupported();
    setSupported(ok);
    if (ok && typeof Notification !== 'undefined') setPermission(Notification.permission);
  }, [load]);

  async function toggleSound() {
    const next = !soundOn;
    setBusy('sound');
    setSoundOn(next);
    try {
      window.localStorage.setItem('snake-notif-sound', next ? 'on' : 'off');
    } catch {}
    const res = await adminFetch('/api/admin/notifications/preferences', {
      method: 'PATCH',
      json: { eventType: '_SOUND', sound: next },
    });
    setBusy('');
    if (!res.ok) {
      setSoundOn(!next);
      try {
        window.localStorage.setItem('snake-notif-sound', !next ? 'on' : 'off');
      } catch {}
      toast(res.data.error || 'تعذّر تحديث تفضيل الصوت', true);
      return;
    }
    toast(next ? 'تم تفعيل صوت الإشعارات لحسابك' : 'تم كتم صوت الإشعارات لحسابك');
  }

  async function toggleEvent(type: string, enabled: boolean, label: string) {
    setBusy(`pref:${type}`);
    setPrefEvents((list) => list.map((e) => (e.type === type ? { ...e, enabled } : e)));
    const res = await adminFetch('/api/admin/notifications/preferences', {
      method: 'PATCH',
      json: { eventType: type, enabled },
    });
    setBusy('');
    if (!res.ok) {
      setPrefEvents((list) => list.map((e) => (e.type === type ? { ...e, enabled: !enabled } : e)));
      toast(res.data.error || 'تعذّر تحديث التفضيلات', true);
      return;
    }
    toast(enabled ? `تم تفعيل إشعار «${label}» لحسابك` : `تم كتم إشعار «${label}» على أجهزتك`);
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

  async function deleteNotif(n: Notif) {
    const res = await adminFetch<{ error?: string; deleted?: number }>('/api/admin/notifications', {
      method: 'DELETE',
      json: { ids: [n.id] },
    });
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف الإشعار', true);
      return;
    }
    setNotifs((list) => list.filter((x) => x.id !== n.id));
    if (!n.read) setUnread((u) => Math.max(0, u - 1));
    toast('تم حذف الإشعار');
  }

  async function deleteRead() {
    if (!window.confirm('حذف كل الإشعارات المقروءة؟')) return;
    setBusy('delete-read');
    const res = await adminFetch<{ error?: string; deleted?: number }>('/api/admin/notifications', {
      method: 'DELETE',
      json: { readOnly: true },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف الإشعارات', true);
      return;
    }
    toast(`تم حذف ${res.data.deleted || 0} إشعار مقروء`);
    void load();
  }

  async function deleteAll() {
    if (!window.confirm('حذف جميع الإشعارات نهائيًا؟')) return;
    setBusy('delete-all');
    const res = await adminFetch<{ error?: string; deleted?: number }>('/api/admin/notifications', {
      method: 'DELETE',
      json: { all: true },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف الإشعارات', true);
      return;
    }
    toast(`تم حذف ${res.data.deleted || 0} إشعار`);
    void load();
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
    const res = await disablePushNotifications();
    setBusy('');
    toast(res.message, !res.ok);
    if (res.ok) void load();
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
          <button type="button" className="ad-btn ad-btn--red" onClick={() => void deleteRead()} disabled={Boolean(busy)}>حذف المقروءة</button>
          <button type="button" className="ad-btn ad-btn--red" onClick={() => void deleteAll()} disabled={Boolean(busy)}>حذف الكل</button>
        </div>
      </div>

      <div className="ad-card" style={{ marginBottom: 14 }}>
        <div className="ad-card-head">
          <div><h2>إشعارات المتصفح (Web Push)</h2><p>تعمل على الكمبيوتر والموبايل بعد تثبيت لوحة الإدارة كتطبيق PWA.</p></div>
          <span className={`ad-badge ${!supported ? 'ad-badge--red' : pushActive ? 'ad-badge--green' : 'ad-badge--amber'}`}>
            {!supported ? 'غير مدعوم' : pushActive ? 'الاشتراك مفعّل على هذا الجهاز' : 'غير مفعّل على هذا الجهاز'}
          </span>
        </div>
        <div className="ad-card-body ad-push-actions">
          <button type="button" className="ad-btn ad-btn--dark" data-push-action="enable" onClick={enablePush} disabled={!supported || Boolean(busy)}>
            {busy === 'enable' ? 'جاري التفعيل…' : '🔔 تفعيل الإشعارات على هذا الجهاز'}
          </button>
          <button type="button" className="ad-btn" data-push-action="test" onClick={testPush} disabled={!supported || Boolean(busy) || !pushActive}>
            {busy === 'test' ? 'جاري الإرسال…' : 'إرسال إشعار تجريبي'}
          </button>
          <button type="button" className="ad-btn" data-push-action="disable" onClick={disablePush} disabled={Boolean(busy)}>إلغاء الاشتراك</button>
          <button type="button" className="ad-btn ad-btn--ghost" onClick={toggleSound} disabled={Boolean(busy)}>
            {soundOn ? '🔊 الصوت مفعّل' : '🔇 الصوت مكتوم'}
          </button>
          {permission !== null && (
            <span className="ad-small ad-muted">
              حالة الإذن: {permission === 'granted' ? 'مسموح' : permission === 'denied' ? 'مرفوض من المتصفح' : 'لم يُطلب بعد'}
            </span>
          )}
        </div>
      </div>

      <div className="ad-card ad-prefs-card" style={{ marginBottom: 14 }}>
        <div className="ad-card-head">
          <div>
            <h2>تفضيلات الإشعارات لحسابك</h2>
            <p>اختر الأحداث التي تصلك عبر Web Push. الإشعارات داخل اللوحة تظل محفوظة دائمًا.</p>
          </div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {prefsLoading ? (
            <div className="ad-empty">جاري تحميل التفضيلات…</div>
          ) : prefEvents.length === 0 ? (
            <div className="ad-empty">تعذّر تحميل التفضيلات.</div>
          ) : (
            <div className="ad-pref-list">
              {prefEvents.map((ev) => (
                <div className="ad-pref-row" key={ev.type}>
                  <div className="ad-pref-text">
                    <b>{ev.label}</b>
                    <span>{ev.description}</span>
                  </div>
                  <label className="ad-switch">
                    <input
                      type="checkbox"
                      data-pref={ev.type}
                      aria-label={`إشعار ${ev.label}`}
                      checked={ev.enabled}
                      disabled={busy === `pref:${ev.type}`}
                      onChange={(e) => void toggleEvent(ev.type, e.target.checked, ev.label)}
                    />
                    <span className="ad-switch-slider" aria-hidden="true" />
                  </label>
                </div>
              ))}
              <div className="ad-pref-row">
                <div className="ad-pref-text">
                  <b>صوت الإشعارات</b>
                  <span>تشغيل صوت/اهتزاز إشعارات Web Push على أجهزتك المسجّلة.</span>
                </div>
                <label className="ad-switch">
                  <input
                    type="checkbox"
                    data-pref="_SOUND"
                    aria-label="صوت الإشعارات"
                    checked={soundOn}
                    disabled={busy === 'sound'}
                    onChange={() => void toggleSound()}
                  />
                  <span className="ad-switch-slider" aria-hidden="true" />
                </label>
              </div>
            </div>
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
                      {n.title}{' '}
                      <span className="ad-badge ad-badge--muted" style={{ marginRight: 6 }}>
                        {NOTIFICATION_CATEGORY_LABELS[n.category] || n.category}
                      </span>
                    </b>
                    <p>{n.body}</p>
                  </div>
                  <div className="ad-list-side">
                    <span title={fmtDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</span>
                    {n.relatedOrderId && <Link href={`/admin/orders/${n.relatedOrderId}`} className="ad-btn ad-btn--sm" onClick={(e) => e.stopPropagation()}>الطلب ↗</Link>}
                    {!n.read && (
                      <button type="button" className="ad-btn ad-btn--sm" onClick={(e) => { e.stopPropagation(); void markRead([n.id]); }}>تعليم كمقروء</button>
                    )}
                    <button
                      type="button"
                      className="ad-btn ad-btn--red ad-btn--sm"
                      onClick={(e) => { e.stopPropagation(); void deleteNotif(n); }}
                    >
                      حذف
                    </button>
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
