import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import type { Notification } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getRawSecret, setRawSecret, getSetting, DEFAULT_NOTIFICATIONS } from '@/server/settings';
import { sanitizeAdminPushUrl, validatePushSubscription } from '@/lib/push-validation';
import { PUSH_SOUND_PREF_KEY } from '@/lib/notification-catalog';
import { decryptSecret } from '@/lib/secrets';
import { buildExpoPushMessage, isExpoPushToken, sendExpoPushMessages, type ExpoPushMessage } from '@/server/expo-push';

export type PushPayloadInput = {
  title: string;
  body: string;
  url?: string;
  data?: Record<string, string | number | boolean | null>;
};

export type NotificationInput = {
  type: string;
  category: string;
  title: string;
  body: string;
  /** Rich authenticated in-app data. Never forwarded to Web Push. */
  data?: Record<string, unknown>;
  relatedOrderId?: string | null;
  relatedProductId?: string | null;
  dedupeKey?: string | null;
  url?: string;
  /** Safe, customer-data-free payload for OS/browser notifications. */
  push?: PushPayloadInput;
};

export type PushDeliveryResult = {
  attempted: number;
  delivered: number;
  failed: number;
  skipped: number;
};

export type NotificationDeliveryOptions = {
  push?: boolean;
  onlyAdminId?: string;
  /** Used by caller-scoped test pushes: bypass master switch/preferences but still deliver only to active subscriptions. */
  force?: boolean;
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

function safePushBody(body: string) {
  const clean = String(body || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return clean.slice(0, 220) || 'لديك تحديث جديد في لوحة SNAKE.';
}

function safePushTitle(title: string) {
  const clean = String(title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return clean.slice(0, 90) || 'SNAKE Admin';
}

async function deliverPush(
  notification: Pick<Notification, 'id' | 'type' | 'relatedOrderId'>,
  push: PushPayloadInput,
  options?: NotificationDeliveryOptions,
): Promise<PushDeliveryResult> {
  const result: PushDeliveryResult = { attempted: 0, delivered: 0, failed: 0, skipped: 0 };
  try {
    const force = Boolean(options?.force);
    const settings = await getSetting<typeof DEFAULT_NOTIFICATIONS>('notifications');
    if (!force && !settings.browserPushEnabled) return result;

    const keys = await ensureVapidKeys();
    setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);

    const subs = await prisma.pushSubscription.findMany({
      where: {
        revokedAt: null,
        admin: { active: true },
        ...(options?.onlyAdminId ? { adminId: options.onlyAdminId } : {}),
      },
    });
    if (!subs.length) return result;

    const adminIds = [...new Set(subs.map((s) => s.adminId))];
    const prefs = force
      ? []
      : await prisma.notificationPreference.findMany({
          where: {
            adminId: { in: adminIds },
            channel: 'PUSH',
            eventType: { in: [notification.type, PUSH_SOUND_PREF_KEY] },
          },
          select: { adminId: true, eventType: true, enabled: true, sound: true },
        });
    const prefByAdmin = new Map<string, { enabled?: boolean; sound?: boolean }>();
    for (const pref of prefs) {
      const current = prefByAdmin.get(pref.adminId) || {};
      if (pref.eventType === PUSH_SOUND_PREF_KEY) current.sound = pref.sound;
      else current.enabled = pref.enabled;
      prefByAdmin.set(pref.adminId, current);
    }

    const alreadySent = await prisma.notificationDelivery.findMany({
      where: {
        notificationId: notification.id,
        channel: 'PUSH',
        status: 'SENT',
        targetKey: { in: subs.map((s) => s.id) },
      },
      select: { targetKey: true },
    });
    const sentKeys = new Set(alreadySent.map((d) => d.targetKey));

    const title = safePushTitle(push.title);
    const body = safePushBody(push.body);
    const url = sanitizeAdminPushUrl(push.url, notification.relatedOrderId);
    const baseData = push.data && typeof push.data === 'object' ? push.data : {};

    await Promise.all(
      subs.map(async (sub) => {
        if (sentKeys.has(sub.id)) {
          result.skipped += 1;
          return;
        }
        const valid = validatePushSubscription({
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        });
        if (!valid.ok) {
          result.skipped += 1;
          await prisma.pushSubscription
            .update({ where: { id: sub.id }, data: { revokedAt: new Date() } })
            .catch(() => undefined);
          return;
        }
        const pref = prefByAdmin.get(sub.adminId);
        if (!force && pref?.enabled === false) {
          result.skipped += 1;
          return;
        }
        const sound = force ? true : pref?.sound !== false;
        const payload = JSON.stringify({
          title,
          body,
          url,
          notificationId: notification.id,
          data: { ...baseData, sound },
        });
        if (payload.length > 3800) {
          result.skipped += 1;
          return;
        }
        result.attempted += 1;
        try {
          await sendNotification(
            {
              endpoint: valid.subscription.endpoint,
              keys: { p256dh: valid.subscription.p256dh, auth: valid.subscription.auth },
            },
            payload,
            { TTL: 60 * 60, urgency: 'high' },
          );
          await prisma.notificationDelivery.upsert({
            where: {
              notificationId_channel_targetKey: {
                notificationId: notification.id,
                channel: 'PUSH',
                targetKey: sub.id,
              },
            },
            create: {
              notificationId: notification.id,
              channel: 'PUSH',
              targetKey: sub.id,
              status: 'SENT',
              sentAt: new Date(),
              attempts: 1,
            },
            update: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
          });
          result.delivered += 1;
        } catch (e) {
          const status = (e as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            await prisma.pushSubscription
              .update({ where: { id: sub.id }, data: { revokedAt: new Date() } })
              .catch(() => undefined);
          }
          await prisma.notificationDelivery
            .upsert({
              where: {
                notificationId_channel_targetKey: {
                  notificationId: notification.id,
                  channel: 'PUSH',
                  targetKey: sub.id,
                },
              },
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
            })
            .catch(() => undefined);
          result.failed += 1;
        }
      }),
    );
    return result;
  } catch (e) {
    console.error('push delivery failed', e);
    return result;
  }
}

/**
 * Delivers a notification to registered native devices (Expo Push).
 * Respects per-admin push preferences; revokes devices that Expo reports as unregistered.
 * Returns null when the recipient has no active devices.
 */
async function deliverExpoPush(
  notification: Pick<Notification, 'id' | 'type' | 'relatedOrderId'>,
  push: PushPayloadInput,
  options?: NotificationDeliveryOptions,
): Promise<PushDeliveryResult | null> {
  const result: PushDeliveryResult = { attempted: 0, delivered: 0, failed: 0, skipped: 0 };
  try {
    const force = Boolean(options?.force);
    const devices = await prisma.pushDevice.findMany({
      where: {
        revokedAt: null,
        enabled: true,
        admin: { active: true },
        ...(options?.onlyAdminId ? { adminId: options.onlyAdminId } : {}),
      },
    });
    if (!devices.length) return null;

    const adminIds = [...new Set(devices.map((d) => d.adminId))];
    const prefs = force
      ? []
      : await prisma.notificationPreference.findMany({
          where: {
            adminId: { in: adminIds },
            channel: 'PUSH',
            eventType: { in: [notification.type, PUSH_SOUND_PREF_KEY] },
          },
          select: { adminId: true, eventType: true, enabled: true, sound: true },
        });
    const prefByAdmin = new Map<string, { enabled?: boolean; sound?: boolean }>();
    for (const pref of prefs) {
      const current = prefByAdmin.get(pref.adminId) || {};
      if (pref.eventType === PUSH_SOUND_PREF_KEY) current.sound = pref.sound;
      else current.enabled = pref.enabled;
      prefByAdmin.set(pref.adminId, current);
    }

    const alreadySent = await prisma.notificationDelivery.findMany({
      where: {
        notificationId: notification.id,
        channel: 'EXPO',
        status: 'SENT',
        targetKey: { in: devices.map((d) => d.id) },
      },
      select: { targetKey: true },
    });
    const sentKeys = new Set(alreadySent.map((d) => d.targetKey));

    const title = safePushTitle(push.title);
    const body = safePushBody(push.body);
    const url = sanitizeAdminPushUrl(push.url, notification.relatedOrderId);
    const baseData = push.data && typeof push.data === 'object' ? push.data : {};

    const targets: { deviceId: string; adminId: string }[] = [];
    const messages: ExpoPushMessage[] = [];
    for (const device of devices) {
      if (sentKeys.has(device.id)) {
        result.skipped += 1;
        continue;
      }
      const pref = prefByAdmin.get(device.adminId);
      if (!force && pref?.enabled === false) {
        result.skipped += 1;
        continue;
      }
      let token = '';
      try {
        token = decryptSecret(device.tokenEnc);
      } catch {
        token = '';
      }
      if (!isExpoPushToken(token)) {
        result.skipped += 1;
        await prisma.pushDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } }).catch(() => undefined);
        continue;
      }
      const sound = force ? true : pref?.sound !== false;
      targets.push({ deviceId: device.id, adminId: device.adminId });
      messages.push(
        buildExpoPushMessage({
          token,
          title,
          body,
          sound,
          data: { ...baseData, url, notificationId: notification.id, sound },
        }),
      );
    }

    if (!messages.length) return result;
    result.attempted += messages.length;
    const tickets = await sendExpoPushMessages(messages);

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      const ticket = tickets[i];
      try {
        if (ticket?.ok) {
          await prisma.notificationDelivery.upsert({
            where: {
              notificationId_channel_targetKey: { notificationId: notification.id, channel: 'EXPO', targetKey: target.deviceId },
            },
            create: {
              notificationId: notification.id,
              channel: 'EXPO',
              targetKey: target.deviceId,
              status: 'SENT',
              sentAt: new Date(),
              attempts: 1,
            },
            update: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
          });
          result.delivered += 1;
        } else {
          if (ticket?.deviceNotRegistered) {
            await prisma.pushDevice
              .update({ where: { id: target.deviceId }, data: { revokedAt: new Date() } })
              .catch(() => undefined);
          }
          const lastError = String(ticket?.error || 'Expo push failed').slice(0, 500);
          await prisma.notificationDelivery
            .upsert({
              where: {
                notificationId_channel_targetKey: { notificationId: notification.id, channel: 'EXPO', targetKey: target.deviceId },
              },
              create: {
                notificationId: notification.id,
                channel: 'EXPO',
                targetKey: target.deviceId,
                status: 'FAILED',
                attempts: 1,
                lastError,
              },
              update: { status: 'FAILED', attempts: { increment: 1 }, lastError },
            })
            .catch(() => undefined);
          result.failed += 1;
        }
      } catch (e) {
        console.error('expo push delivery record failed', e);
      }
    }
    return result;
  } catch (e) {
    console.error('expo push delivery failed', e);
    return null;
  }
}

export type CreatedNotification = Notification & { pushResult?: PushDeliveryResult };

export async function createNotification(
  input: NotificationInput,
  options?: NotificationDeliveryOptions,
): Promise<CreatedNotification | null> {
  try {
    if (input.dedupeKey) {
      const existing = await prisma.notification.findUnique({ where: { dedupeKey: input.dedupeKey } });
      if (existing) return existing;
    }
    let notification: Notification;
    try {
      notification = await prisma.notification.create({
        data: {
          type: input.type,
          category: input.category,
          title: input.title.slice(0, 200),
          body: input.body.slice(0, 1000),
          data: (input.data || undefined) as never,
          relatedOrderId: input.relatedOrderId || null,
          relatedProductId: input.relatedProductId || null,
          dedupeKey: input.dedupeKey || null,
          deliveries: {
            create: { channel: 'IN_APP', status: 'SENT', targetKey: 'dashboard', sentAt: new Date(), attempts: 1 },
          },
        },
      });
    } catch (e) {
      if (input.dedupeKey) {
        const existing = await prisma.notification.findUnique({ where: { dedupeKey: input.dedupeKey } });
        if (existing) return existing;
      }
      throw e;
    }

    let pushResult: PushDeliveryResult | undefined;
    if (options?.push !== false) {
      const prefs = await getSetting<typeof DEFAULT_NOTIFICATIONS>('notifications');
      const pushPayload: PushPayloadInput = input.push || {
        title: input.title,
        body: input.body,
        url: input.url,
        data: {},
      };
      const webResult: PushDeliveryResult =
        options?.force || prefs.browserPushEnabled
          ? await deliverPush(notification, pushPayload, options)
          : { attempted: 0, delivered: 0, failed: 0, skipped: 0 };
      const expoResult = await deliverExpoPush(notification, pushPayload, options);
      if (expoResult) {
        pushResult = {
          attempted: webResult.attempted + expoResult.attempted,
          delivered: webResult.delivered + expoResult.delivered,
          failed: webResult.failed + expoResult.failed,
          skipped: webResult.skipped + expoResult.skipped,
        };
      } else if (webResult.attempted || webResult.delivered || webResult.failed || (options?.force || prefs.browserPushEnabled)) {
        pushResult = webResult;
      }
    }
    return pushResult ? { ...notification, pushResult } : notification;
  } catch (e) {
    console.error('notification create failed', e);
    return null;
  }
}

function orderPush(orderId: string, title: string, body: string): PushPayloadInput {
  return {
    title,
    body,
    url: `/admin/orders/${encodeURIComponent(orderId)}`,
    data: { orderId },
  };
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
    push: orderPush(
      order.id,
      `طلب جديد ${order.number}`,
      `تم إنشاء طلب جديد بقيمة ${order.total} EGP — افتح اللوحة للمراجعة.`,
    ),
  });
}

export async function notifyPaymentSubmitted(
  order: { id: string; number: string; total?: number },
  options?: { inAppBody?: string; dedupeKey?: string; push?: boolean },
) {
  return createNotification({
    type: 'PAYMENT_SUBMITTED',
    category: 'payments',
    title: `إثبات دفع جديد — ${order.number}`,
    body: options?.inAppBody || 'تم إرسال بيانات دفع جديدة وتحتاج إلى مراجعة.',
    data: { orderId: order.id, number: order.number },
    relatedOrderId: order.id,
    dedupeKey: options?.dedupeKey || `payment-submitted:${order.id}:${Date.now()}`,
    push: orderPush(
      order.id,
      `إثبات دفع جديد — ${order.number}`,
      `تم إرسال إثبات دفع للطلب ${order.number} ويحتاج إلى مراجعة.`,
    ),
  }, { push: options?.push !== false });
}

export function paymentVerificationDedupeKey(orderId: string, status = 'UNDER_VERIFICATION') {
  return `payment-verification:${orderId}:${status}`;
}

export function orderAttentionDedupeKey(orderId: string, status = 'ATTENTION') {
  return `order-attention:${orderId}:${status}`;
}

export async function notifyPaymentVerificationRequired(
  order: { id: string; number: string; status?: string },
  options?: { push?: boolean },
) {
  return createNotification({
    type: 'PAYMENT_VERIFICATION_REQUIRED',
    category: 'payments',
    title: `دفع يحتاج مراجعة — ${order.number}`,
    body: `الطلب ${order.number} قيد مراجعة الدفع الآن.`,
    data: { orderId: order.id, number: order.number },
    relatedOrderId: order.id,
    dedupeKey: paymentVerificationDedupeKey(order.id, order.status || 'UNDER_VERIFICATION'),
    push: orderPush(
      order.id,
      `مراجعة دفع مطلوبة — ${order.number}`,
      `راجع بيانات الدفع للطلب ${order.number}.`,
    ),
  }, { push: options?.push !== false });
}

export async function notifyOrderRequiresAttention(
  order: { id: string; number: string; status?: string },
  reason: string,
) {
  const safeReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 180) : 'يتطلب الطلب متابعة.';
  return createNotification({
    type: 'ORDER_REQUIRES_ATTENTION',
    category: 'orders',
    title: `طلب يحتاج انتباه — ${order.number}`,
    body: `الطلب ${order.number}: ${safeReason}`,
    data: { orderId: order.id, number: order.number },
    relatedOrderId: order.id,
    dedupeKey: orderAttentionDedupeKey(order.id, order.status || 'ATTENTION'),
    push: orderPush(
      order.id,
      `طلب يحتاج انتباه — ${order.number}`,
      `الطلب ${order.number}: ${safeReason}`,
    ),
  });
}

export async function notifyOrderEvent(
  type: string,
  title: string,
  body: string,
  orderId?: string,
  dedupeKey?: string,
  push?: PushPayloadInput,
) {
  return createNotification({
    type,
    category: 'orders',
    title,
    body,
    relatedOrderId: orderId,
    dedupeKey,
    push: orderId ? push || orderPush(orderId, title, body) : push,
  });
}

export async function notifyLowStock(productId: string, name: string, size: string, stock: number) {
  const out = stock <= 0;
  return createNotification({
    type: out ? 'OUT_OF_STOCK' : 'LOW_STOCK',
    category: 'inventory',
    title: out ? `نفد المخزون — ${name}` : `مخزون منخفض — ${name}`,
    body: `مقاس ${size}: ${out ? 'نفد المخزون' : `متبقي ${stock} قطعة`}`,
    data: { productId, size, stock, productName: name },
    relatedProductId: productId,
    dedupeKey: `stock:${productId}:${size}:${out ? 'out' : 'low'}:${new Date().toISOString().slice(0, 10)}`,
    push: {
      title: out ? `نفد المخزون — ${name}` : `مخزون منخفض — ${name}`,
      body: `مقاس ${size}: ${out ? 'نفد المخزون' : `متبقي ${stock} قطعة`}`,
      url: `/admin/products?q=${encodeURIComponent(productId)}`,
      data: { productId },
    },
  });
}

/** Notify low/out-of-stock variants after stock-consuming operations (e.g. order creation). */
export async function notifyStockLevelsForProducts(productIds: string[]) {
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return;
  try {
    const products = await prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, lowStockLimit: true, sizes: { where: { active: true }, select: { size: true, stock: true } } },
    });
    for (const product of products) {
      const threshold = Math.max(0, Math.min(999, Math.floor(Number(product.lowStockLimit ?? 3))));
      for (const variant of product.sizes) {
        if (variant.stock <= threshold) {
          await notifyLowStock(product.id, product.name, variant.size, variant.stock);
        }
      }
    }
  } catch (e) {
    console.error('stock threshold notify failed', e);
  }
}

export async function revokePushSubscriptionsForAdmin(adminId: string) {
  const result = await prisma.pushSubscription.updateMany({
    where: { adminId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export async function hasActivePushSubscriptions() {
  const count = await prisma.pushSubscription.count({ where: { revokedAt: null, admin: { active: true } } });
  return count > 0;
}
