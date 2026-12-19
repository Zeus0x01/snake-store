'use client';

export function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function ensureServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  return reg;
}

async function fetchPublicKey() {
  const keyRes = await fetch('/api/admin/push', { credentials: 'same-origin', cache: 'no-store' });
  const keyData = (await keyRes.json()) as { ok?: boolean; publicKey?: string; error?: string };
  if (!keyData.ok || !keyData.publicKey) throw new Error(keyData.error || 'تعذّر جلب مفاتيح الإشعارات');
  return keyData.publicKey;
}

async function saveSubscription(sub: PushSubscription) {
  const res = await fetch('/api/admin/push', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'تعذّر حفظ الاشتراك');
  return true;
}

export async function enablePushNotifications(): Promise<{ ok: boolean; message: string }> {
  if (!pushSupported()) {
    return { ok: false, message: 'إشعارات المتصفح غير مدعومة على هذا الجهاز — استخدم Chrome أو Edge أو ثبّت التطبيق.' };
  }
  try {
    const reg = await ensureServiceWorker();
    if (!reg) return { ok: false, message: 'تعذّر تسجيل Service Worker' };
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, message: 'لم يتم منح إذن الإشعارات. يمكنك تفعيلها من إعدادات المتصفح.' };
    }
    const publicKey = await fetchPublicKey();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    await saveSubscription(sub);
    return { ok: true, message: 'تم تفعيل إشعارات المتصفح بنجاح' };
  } catch (e) {
    return { ok: false, message: (e as Error)?.message || 'تعذّر تفعيل الإشعارات' };
  }
}

/** Re-register an existing browser subscription after login if permission is already granted (no prompt). */
export async function resumePushIfGranted(): Promise<{ ok: boolean; active: boolean }> {
  if (!pushSupported() || Notification.permission !== 'granted') return { ok: true, active: false };
  try {
    const reg = await ensureServiceWorker();
    if (!reg) return { ok: false, active: false };
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return { ok: true, active: false };
    await saveSubscription(sub);
    return { ok: true, active: true };
  } catch {
    return { ok: false, active: false };
  }
}

export async function hasPushSubscription(): Promise<boolean> {
  if (!pushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}

export async function disablePushNotifications(): Promise<{ ok: boolean; message: string }> {
  try {
    const reg = await ensureServiceWorker();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      const res = await fetch('/api/admin/push', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unsubscribe', endpoint: sub.endpoint }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        return { ok: false, message: data.error || 'تعذّر إلغاء الاشتراك' };
      }
      await sub.unsubscribe().catch(() => undefined);
    } else {
      const res = await fetch('/api/admin/push', { method: 'DELETE', credentials: 'same-origin' });
      if (!res.ok) return { ok: false, message: 'تعذّر إلغاء الاشتراك' };
    }
    return { ok: true, message: 'تم إلغاء اشتراك إشعارات المتصفح' };
  } catch (e) {
    return { ok: false, message: (e as Error)?.message || 'تعذّر إلغاء الاشتراك' };
  }
}

export async function sendTestPush(): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch('/api/admin/push', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'test' }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; delivered?: number };
    return {
      ok: Boolean(data.ok),
      message: data.ok ? `تم إرسال الإشعار التجريبي وتسليمه (${data.delivered ?? 1})` : data.error || 'فشل الإرسال',
    };
  } catch {
    return { ok: false, message: 'تعذّر إرسال الإشعار التجريبي' };
  }
}
