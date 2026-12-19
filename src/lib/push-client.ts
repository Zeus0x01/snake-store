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
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return reg;
}

export async function enablePushNotifications(): Promise<{ ok: boolean; message: string }> {
  if (!pushSupported()) {
    return { ok: false, message: 'إشعارات المتصفح غير مدعومة على هذا الجهاز — استخدم Chrome أو Edge أو ثبّت التطبيق.' };
  }
  try {
    const reg = await ensureServiceWorker();
    if (!reg) return { ok: false, message: 'تعذّر تسجيل Service Worker' };
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, message: 'لم يتم منح إذن الإشعارات. يمكنك تفعيلها من إعدادات المتصفح.' };
    }
    const keyRes = await fetch('/api/admin/push', { credentials: 'same-origin' });
    const keyData = (await keyRes.json()) as { ok?: boolean; publicKey?: string; error?: string };
    if (!keyData.ok || !keyData.publicKey) return { ok: false, message: keyData.error || 'تعذّر جلب مفاتيح الإشعارات' };
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
      });
    }
    const res = await fetch('/api/admin/push', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) return { ok: false, message: data.error || 'تعذّر حفظ الاشتراك' };
    return { ok: true, message: 'تم تفعيل إشعارات المتصفح بنجاح' };
  } catch (e) {
    return { ok: false, message: (e as Error)?.message || 'تعذّر تفعيل الإشعارات' };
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
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(data.ok), message: data.ok ? 'تم إرسال إشعار تجريبي' : data.error || 'فشل الإرسال' };
  } catch {
    return { ok: false, message: 'تعذّر إرسال الإشعار التجريبي' };
  }
}
