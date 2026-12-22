'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AdminToastProvider } from '@/components/admin/AdminUI';
import InstallPrompt from '@/components/admin/InstallPrompt';
import { enablePushNotifications, ensureServiceWorker, pushSupported, resumePushIfGranted } from '@/lib/push-client';

type NavItem = {
  href: string;
  label: string;
  icon: string;
  permission?: string;
  exact?: boolean;
};

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'نظرة عامة',
    items: [
      { href: '/admin', label: 'لوحة التحكم', icon: '▦', permission: 'overview.view', exact: true },
      { href: '/admin/analytics', label: 'التحليلات والتقارير', icon: '↗', permission: 'analytics.view' },
    ],
  },
  {
    label: 'المبيعات',
    items: [
      { href: '/admin/orders', label: 'الطلبات', icon: '▤', permission: 'orders.view' },
      { href: '/admin/customers', label: 'العملاء', icon: '☺', permission: 'customers.view' },
      { href: '/admin/abandoned-carts', label: 'السلال المتروكة', icon: '▢', permission: 'customers.view' },
      { href: '/admin/discounts', label: 'الكوبونات', icon: '◇', permission: 'discounts.manage' },
      { href: '/admin/newsletter', label: 'النشرة البريدية', icon: '✉', permission: 'customers.view' },
    ],
  },
  {
    label: 'الكتالوج',
    items: [
      { href: '/admin/products', label: 'المنتجات', icon: '◫', permission: 'products.view' },
      { href: '/admin/inventory', label: 'المخزون', icon: '▣', permission: 'inventory.view' },
      { href: '/admin/collections', label: 'المجموعات', icon: '❖', permission: 'collections.manage' },
      { href: '/admin/drops', label: 'الدروب', icon: '✦', permission: 'drops.manage' },
      { href: '/admin/lookbooks', label: 'اللوك بوك', icon: '◧', permission: 'lookbooks.manage' },
    ],
  },
  {
    label: 'المالية والنمو',
    items: [
      { href: '/admin/finance', label: 'المالية والربحية', icon: '₤', permission: 'finance.view' },
      { href: '/admin/marketing', label: 'إعلانات Meta', icon: '◎', permission: 'meta.view' },
    ],
  },
  {
    label: 'المحتوى والنظام',
    items: [
      { href: '/admin/content', label: 'محتوى الموقع', icon: '✎', permission: 'content.view' },
      { href: '/admin/scheduler', label: 'جدولة الإطلاق', icon: '◷', permission: 'scheduler.manage' },
      { href: '/admin/notifications', label: 'الإشعارات', icon: '◉', permission: 'notifications.view' },
      { href: '/admin/activity', label: 'سجل النشاط', icon: '≡', permission: 'activity.view' },
      { href: '/admin/settings', label: 'الإعدادات', icon: '⚙', permission: 'settings.manage' },
    ],
  },
  {
    label: 'التحكم',
    items: [
      { href: '/admin/store-control', label: 'التحكم في المتجر', icon: '⊘', permission: 'store.control' },
    ],
  },
];

const MOBILE_NAV: NavItem[] = [
  { href: '/admin', label: 'الرئيسية', icon: '▦', permission: 'overview.view', exact: true },
  { href: '/admin/orders', label: 'الطلبات', icon: '▤', permission: 'orders.view' },
  { href: '/admin/products', label: 'المنتجات', icon: '◫', permission: 'products.view' },
  { href: '/admin/content', label: 'المحتوى', icon: '✎', permission: 'content.view' },
  { href: '/admin/notifications', label: 'الإشعارات', icon: '◉', permission: 'notifications.view' },
];

type AdminMe = { id: string; name: string; email: string; role: string; roleLabel: string };
type Notif = {
  id: string;
  type: string;
  category: string;
  title: string;
  body: string;
  relatedOrderId: string | null;
  createdAt: string;
  read: boolean;
};

function pageTitle(pathname: string) {
  if (pathname === '/admin') return 'لوحة التحكم';
  const all = NAV_GROUPS.flatMap((g) => g.items);
  const found = all.filter((i) => !i.exact && (pathname === i.href || pathname.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0];
  if (found) return found.label;
  if (pathname.startsWith('/admin/orders/')) return 'تفاصيل الطلب';
  if (pathname.startsWith('/admin/customers/')) return 'ملف العميل';
  return 'لوحة التحكم';
}

function beep() {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    setTimeout(() => ctx.close().catch(() => undefined), 600);
  } catch {
    // audio is best-effort only
  }
}

export default function AdminShell({
  admin,
  permissions,
  children,
}: {
  admin: AdminMe;
  permissions: string[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [pushBanner, setPushBanner] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const prevUnread = useRef<number | null>(null);
  const canSeeNotifs = permissions.includes('notifications.view');

  const has = useCallback((permission?: string) => !permission || permissions.includes(permission), [permissions]);

  useEffect(() => {
    setMenuOpen(false);
    setNotifOpen(false);
  }, [pathname]);

  useEffect(() => {
    ensureServiceWorker().catch(() => undefined);
    void resumePushIfGranted();
    try {
      const dismissed = window.localStorage.getItem('snake-push-dismissed') === '1';
      const granted = pushSupported() && Notification.permission === 'granted';
      if (pushSupported() && !granted && !dismissed) setPushBanner(true);
    } catch {
      // ignore storage/permission errors
    }
    if (canSeeNotifs) {
      fetch('/api/admin/notifications/preferences', { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.ok && typeof data.soundEnabled === 'boolean') {
            try {
              window.localStorage.setItem('snake-notif-sound', data.soundEnabled ? 'on' : 'off');
            } catch {}
          }
        })
        .catch(() => undefined);
    }
  }, [canSeeNotifs]);

  const loadNotifs = useCallback(async () => {
    if (!canSeeNotifs) return;
    try {
      const res = await fetch('/api/admin/notifications?limit=30', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; notifications?: Notif[]; unread?: number };
      if (!data.ok) return;
      const list = data.notifications || [];
      const prev = prevUnread.current;
      if (prev !== null && (data.unread || 0) > prev) {
        let sound = true;
        try {
          sound = window.localStorage.getItem('snake-notif-sound') !== 'off';
        } catch {}
        if (sound) beep();
      }
      prevUnread.current = data.unread || 0;
      setNotifs(list);
      setUnread(data.unread || 0);
    } catch {
      // ignore polling failures
    }
  }, [canSeeNotifs]);

  useEffect(() => {
    if (!canSeeNotifs) return;
    void loadNotifs();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void loadNotifs();
    }, 15000);
    const onVisible = () => { if (document.visibilityState === 'visible') void loadNotifs(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [canSeeNotifs, loadNotifs]);

  async function markRead(ids: string[], all = false) {
    try {
      await fetch('/api/admin/notifications', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(all ? { all: true } : { ids }),
      });
      setNotifs((list) => list.map((n) => (all || ids.includes(n.id) ? { ...n, read: true } : n)));
      setUnread((u) => (all ? 0 : Math.max(0, u - ids.length)));
      router.refresh();
    } catch {}
  }

  function openNotif(n: Notif) {
    if (!n.read) void markRead([n.id]);
    setNotifOpen(false);
    if (n.relatedOrderId) router.push(`/admin/orders/${n.relatedOrderId}`);
    else router.push('/admin/notifications');
  }

  async function enablePush() {
    setPushBusy(true);
    const result = await enablePushNotifications();
    setPushBusy(false);
    if (result.ok) setPushBanner(false);
    else window.alert(result.message);
  }

  function dismissPush() {
    setPushBanner(false);
    try {
      window.localStorage.setItem('snake-push-dismissed', '1');
    } catch {}
  }

  async function logout() {
    try {
      await fetch('/api/admin/login', { method: 'DELETE', credentials: 'same-origin' });
    } catch {}
    window.location.href = '/admin/login';
  }

  const active = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <AdminToastProvider>
      <div className={`ad-root${menuOpen ? ' is-menu-open' : ''}`}>
        {menuOpen && (
          <div
            onClick={() => setMenuOpen(false)}
            style={{ position: 'fixed', inset: 0, zIndex: 34 }}
            aria-hidden="true"
          />
        )}
        <aside className="ad-side" aria-label="قائمة الإدارة">
          <Link href="/admin" className="ad-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/brand/snake-logo-white-mark.png" alt="SNAKE" />
            <div>
              <b>SNAKE</b>
              <span>ADMIN CONSOLE</span>
            </div>
          </Link>

          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((i) => has(i.permission));
            if (!items.length) return null;
            return (
              <nav className="ad-nav-group" key={group.label} aria-label={group.label}>
                <span className="ad-nav-label">{group.label}</span>
                {items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`ad-nav-link${active(item) ? ' is-active' : ''}`}
                    onClick={() => setMenuOpen(false)}
                  >
                    <span className="ad-nav-ico" aria-hidden="true">{item.icon}</span>
                    <span>{item.label}</span>
                  </Link>
                ))}
              </nav>
            );
          })}

          <div className="ad-side-foot">
            <div className="ad-user-mini">
              <span className="ad-avatar">{admin.name.trim().slice(0, 1) || 'S'}</span>
              <div>
                {admin.name}
                <small>{admin.roleLabel}</small>
              </div>
            </div>
            <Link href="/" target="_blank" className="ad-nav-link" style={{ padding: '7px 8px' }}>
              <span className="ad-nav-ico">↗</span>
              <span>عرض المتجر</span>
            </Link>
            <button type="button" className="ad-btn ad-btn--sm" onClick={logout} style={{ background: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.12)', color: '#e7e2d8' }}>
              تسجيل الخروج
            </button>
          </div>
        </aside>

        <div className="ad-main">
          <header className="ad-top">
            <button type="button" className="ad-menu-btn" aria-label="فتح القائمة" onClick={() => setMenuOpen((v) => !v)}>
              ☰
            </button>
            <span className="ad-top-title">{pageTitle(pathname)}</span>
            <div className="ad-top-spacer" />
            {canSeeNotifs && (
              <button
                type="button"
                className="ad-top-btn"
                aria-label="الإشعارات"
                onClick={() => setNotifOpen((v) => !v)}
              >
                ◉ <span style={{ fontSize: 12 }}>الإشعارات</span>
                {unread > 0 && <span className="ad-dot">{unread > 99 ? '99+' : unread}</span>}
              </button>
            )}
            <Link href="/" target="_blank" className="ad-top-btn" aria-label="عرض المتجر">
              ↗ <span style={{ fontSize: 12 }}>المتجر</span>
            </Link>
          </header>

          {notifOpen && (
            <div className="ad-notif-pop" role="dialog" aria-label="الإشعارات">
              <div className="ad-notif-head">
                <span>الإشعارات {unread > 0 ? `(${unread})` : ''}</span>
                <button
                  type="button"
                  className="ad-btn ad-btn--ghost ad-btn--sm"
                  onClick={() => void markRead([], true)}
                  disabled={!unread}
                >
                  تعليم الكل كمقروء
                </button>
              </div>
              <div className="ad-notif-list">
                {notifs.length === 0 && <div className="ad-empty">لا توجد إشعارات حتى الآن.</div>}
                {notifs.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={`ad-notif-item${n.read ? '' : ' is-unread'}`}
                    onClick={() => openNotif(n)}
                  >
                    <div>
                      <b>{n.title}</b>
                      <p>{n.body}</p>
                      <time>{new Date(n.createdAt).toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
                    </div>
                  </button>
                ))}
              </div>
              <div style={{ padding: 10, borderTop: '1px solid var(--ad-line)', textAlign: 'center' }}>
                <Link href="/admin/notifications" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={() => setNotifOpen(false)}>
                  عرض جميع الإشعارات
                </Link>
              </div>
            </div>
          )}

          <main className="ad-content">
            <InstallPrompt />
            {pushBanner && (
              <div className="ad-push-banner">
                <span style={{ flex: 1, minWidth: 200 }}>
                  🔔 فعّل إشعارات المتصفح لوصول تنبيهات الطلبات الجديدة والمدفوعات فورًا حتى وأنت خارج الصفحة.
                </span>
                <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={enablePush} disabled={pushBusy}>
                  {pushBusy ? 'جاري التفعيل…' : 'تفعيل الإشعارات'}
                </button>
                <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm" onClick={dismissPush}>
                  لاحقًا
                </button>
              </div>
            )}
            {children}
          </main>
        </div>

        <nav className="ad-mobile-nav" aria-label="التنقل السريع">
          {MOBILE_NAV.filter((i) => has(i.permission)).map((item) => (
            <Link key={item.href} href={item.href} className={`ad-mobile-link${active(item) ? ' is-active' : ''}`}>
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </Link>
          ))}
          <button type="button" className="ad-mobile-link ad-mobile-more" onClick={() => setMenuOpen(true)} aria-label="فتح كل الأقسام">
            <span aria-hidden="true">☰</span>
            <span>المزيد</span>
          </button>
        </nav>
      </div>
    </AdminToastProvider>
  );
}
