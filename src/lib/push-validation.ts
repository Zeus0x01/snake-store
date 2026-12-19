/**
 * Validation helpers for Web Push subscriptions and admin notification URLs.
 * Pure functions (no Next.js / database imports) so they can be unit tested.
 */

export type PushSubscriptionInput = {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown } | null;
};

export type NormalizedPushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

function validHostForPush(hostname: string) {
  const host = hostname.toLowerCase();
  if (host === 'fcm.googleapis.com') return true;
  if (host === 'updates.push.services.mozilla.com') return true;
  if (host === 'web.push.apple.com' || host.endsWith('.push.apple.com')) return true;
  // Windows Push Notification Service endpoints look like wns2-....notify.windows.com
  if (host.endsWith('.notify.windows.com') && host.length > '.notify.windows.com'.length) return true;
  return false;
}

export function isAllowedPushEndpoint(endpoint: string) {
  if (typeof endpoint !== 'string') return false;
  const trimmed = endpoint.trim();
  if (trimmed.length < 30 || trimmed.length > 2048) return false;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return false;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  if (!validHostForPush(url.hostname)) return false;
  if (!url.pathname || url.pathname === '/') return false;
  return true;
}

function decodeBase64Url(value: string): Buffer | null {
  if (!BASE64URL_RE.test(value) || value.length > 256) return null;
  try {
    return Buffer.from(value, 'base64url');
  } catch {
    return null;
  }
}

export function validatePushSubscription(
  raw: unknown,
): { ok: true; subscription: NormalizedPushSubscription } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'بيانات الاشتراك غير مكتملة' };
  const source = raw as PushSubscriptionInput;
  const endpoint = typeof source.endpoint === 'string' ? source.endpoint.trim() : '';
  const p256dh = typeof source.keys?.p256dh === 'string' ? source.keys.p256dh.trim() : '';
  const auth = typeof source.keys?.auth === 'string' ? source.keys.auth.trim() : '';
  if (!endpoint || !p256dh || !auth) return { ok: false, error: 'بيانات الاشتراك غير مكتملة' };
  if (!isAllowedPushEndpoint(endpoint)) {
    return { ok: false, error: 'عنوان خدمة الإشعارات غير مدعوم' };
  }
  const publicKey = decodeBase64Url(p256dh);
  if (!publicKey || publicKey.length !== 65 || publicKey[0] !== 0x04) {
    return { ok: false, error: 'مفتاح الاشتراك العام غير صالح' };
  }
  const authSecret = decodeBase64Url(auth);
  if (!authSecret || authSecret.length !== 16) {
    return { ok: false, error: 'سر اشتراك الإشعارات غير صالح' };
  }
  return { ok: true, subscription: { endpoint, p256dh, auth } };
}

/**
 * Restrict a notification target to an internal /admin path on the same origin.
 * Falls back to the related order page or the notification center.
 */
export function sanitizeAdminPushUrl(raw: unknown, relatedOrderId?: string | null): string {
  const fallback = relatedOrderId
    ? `/admin/orders/${encodeURIComponent(relatedOrderId)}`
    : '/admin/notifications';
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 500) return fallback;
  const value = raw.trim();
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (value.startsWith('//') || value.includes('\\')) return fallback;
  try {
    const url = new URL(value, 'https://snake.local');
    if (url.origin !== 'https://snake.local') return fallback;
    if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
