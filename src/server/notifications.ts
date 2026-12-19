import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { prisma } from '@/lib/db';
import { getRawSecret, setRawSecret, getSetting, DEFAULT_NOTIFICATIONS } from '@/server/settings';

export type NotificationInput = {
  type: string;
  category: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  relatedOrderId?: string | null;
  relatedProductId?: string | null;
  dedupeKey?: string | null;
  url?: string;
};

export async function ensureVapidKeys() {
  const envPublic = process.env.VAPID_PUBLIC_KEY;
  const envPrivate = process.env.VAPID_PRIVATE_KEY;
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, subject: process.env.VAPID_SUBJECT || 'mailto:admin@snake.local' };
  }
  let saved = await getRawSecret('secrets:vapid');
  if (!saved || typeof saved.publicKey !== 'string' || typeof saved.privateKey !== 'string') {
    const keys = generateVAPIDKeys();
    saved = { publicKey: keys.publicKey, privateKey: keys.privateKey };
    await setRawSecret('secrets:vapid', saved);
  }
  return {
    publicKey: String(saved.publicKey),
    privateKey: String(saved.privateKey),
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@snake.local',
  };
}

async function deliverPush(notification: { id: string; title: string; body: string; data: unknown; relatedOrderId: string | null }) {
  try {
    const keys = await ensureVapidKeys();
    setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
    const subs = await prisma.pushSubscription.findMany({
      where: { revokedAt: null, admin: { active: true } },
    });
    if (!subs.length) return;
    const payload = JSON.stringify({
      title: notification.title,
      body: notification.body,
      url: notification.relatedOrderId ? `/admin/orders/${notification.relatedOrderId}` : '/admin/notifications',
      notificationId: notification.id,
      data: notification.data || {},
    });
    for (const sub of subs) {
      try {
        await sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          { TTL: 60 * 60 },
        );
        await prisma.notificationDelivery.upsert({
          where: { notificationId_channel_targetKey: { notificationId: notification.id, channel: 'PUSH', targetKey: sub.id } },
          create: { notificationId: notification.id, channel: 'PUSH', targetKey: sub.id, status: 'SENT', sentAt: new Date(), attempts: 1 },
          update: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
        });
      } catch (e) {
        const status = (e as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.update({ where: { id: sub.id }, data: { revokedAt: new Date() } }).catch(() => undefined);
        }
        await prisma.notificationDelivery.upsert({
          where: { notificationId_channel_targetKey: { notificationId: notification.id, channel: 'PUSH', targetKey: sub.id } },
          create: {
            notificationId: notification.id,
            channel: 'PUSH',
            targetKey: sub.id,
            status: 'FAILED',
            attempts: 1,
            lastError: String((e as Error)?.message || e).slice(0, 500),
          },
          update: {
            status: 'FAILED',
            attempts: { increment: 1 },
            lastError: String((e as Error)?.message || e).slice(0, 500),
          },
        }).catch(() => undefined);
      }
    }
  } catch (e) {
    console.error('push delivery failed', e);
  }
}

export async function createNotification(input: NotificationInput, options?: { push?: boolean }) {
  try {
    if (input.dedupeKey) {
      const existing = await prisma.notification.findUnique({ where: { dedupeKey: input.dedupeKey } });
      if (existing) return existing;
    }
    const notification = await prisma.notification.create({
      data: {
        type: input.type,
        category: input.category,
        title: input.title,
        body: input.body,
        data: (input.data || undefined) as never,
        relatedOrderId: input.relatedOrderId || null,
        relatedProductId: input.relatedProductId || null,
        dedupeKey: input.dedupeKey || null,
        deliveries: {
          create: { channel: 'IN_APP', status: 'SENT', targetKey: 'dashboard', sentAt: new Date(), attempts: 1 },
        },
      },
    });
    const prefs = await getSetting<typeof DEFAULT_NOTIFICATIONS>('notifications');
    if (options?.push !== false && prefs.browserPushEnabled) {
      void deliverPush(notification);
    }
    return notification;
  } catch (e) {
    console.error('notification create failed', e);
    return null;
  }
}

export async function notifyNewOrder(order: { id: string; number: string; total: number; customerName: string; city: string }) {
  return createNotification({
    type: 'NEW_ORDER',
    category: 'orders',
    title: `طلب جديد ${order.number}`,
    body: `${order.customerName} — ${order.city} — ${order.total} EGP`,
    data: { orderId: order.id, number: order.number, total: order.total },
    relatedOrderId: order.id,
    dedupeKey: `new-order:${order.id}`,
  });
}

export async function notifyPaymentSubmitted(order: { id: string; number: string }) {
  return createNotification({
    type: 'PAYMENT_SUBMITTED',
    category: 'payments',
    title: `دفعة بانتظار المراجعة — ${order.number}`,
    body: 'تم إرسال بيانات دفع جديدة وتحتاج إلى مراجعة.',
    relatedOrderId: order.id,
    dedupeKey: `payment-submitted:${order.id}:${Date.now()}`,
  });
}

export async function notifyOrderEvent(type: string, title: string, body: string, orderId?: string, dedupeKey?: string) {
  return createNotification({
    type,
    category: 'orders',
    title,
    body,
    relatedOrderId: orderId,
    dedupeKey,
  });
}

export async function notifyLowStock(productId: string, name: string, size: string, stock: number) {
  return createNotification({
    type: stock <= 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK',
    category: 'inventory',
    title: stock <= 0 ? `نفد المخزون — ${name}` : `مخزون منخفض — ${name}`,
    body: `مقاس ${size}: ${stock <= 0 ? 'نفد المخزون' : `متبقي ${stock} قطعة`}`,
    relatedProductId: productId,
    dedupeKey: `stock:${productId}:${size}:${stock <= 0 ? 'out' : 'low'}:${new Date().toISOString().slice(0, 10)}`,
  });
}
