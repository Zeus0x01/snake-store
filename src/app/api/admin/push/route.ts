import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import {
  createNotification,
  ensureVapidKeys,
  hasActivePushSubscriptions,
  revokePushSubscriptionsForAdmin,
} from '@/server/notifications';
import { getSetting, setSetting, DEFAULT_NOTIFICATIONS } from '@/server/settings';
import { logActivity } from '@/lib/audit';
import { isAllowedPushEndpoint, validatePushSubscription } from '@/lib/push-validation';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const [keys, prefs, devices] = await Promise.all([
    ensureVapidKeys(),
    getSetting<typeof DEFAULT_NOTIFICATIONS>('notifications'),
    prisma.pushDevice.findMany({
      where: { adminId: admin.id, revokedAt: null, enabled: true },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true, platform: true, deviceName: true, lastSeenAt: true, enabled: true },
    }),
  ]);
  return NextResponse.json({
    ok: true,
    publicKey: keys.publicKey,
    browserPushEnabled: Boolean(prefs.browserPushEnabled),
    deviceCount: devices.length,
    devices,
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;

  const limited = await rateLimit(`push:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as {
    action?: unknown;
    subscription?: unknown;
    endpoint?: unknown;
  };

  if (body.action === 'test') {
    const [active, deviceCount] = await Promise.all([
      prisma.pushSubscription.count({ where: { adminId: admin.id, revokedAt: null } }),
      prisma.pushDevice.count({ where: { adminId: admin.id, revokedAt: null, enabled: true } }),
    ]);
    if (!active && !deviceCount) {
      return NextResponse.json(
        { ok: false, error: 'فعّل إشعارات المتصفح أو سجّل جهاز التطبيق أولًا ثم أعد إرسال الإشعار التجريبي' },
        { status: 400 },
      );
    }
    const notification = await createNotification(
      {
        type: 'TEST_NOTIFICATION',
        category: 'system',
        title: 'إشعار تجريبي من SNAKE',
        body: 'هذا اختبار للتأكد من وصول إشعارات المتصفح بنجاح.',
        dedupeKey: `test:${admin.id}:${Date.now()}`,
        push: {
          title: 'إشعار تجريبي من SNAKE',
          body: 'الإشعارات تعمل بنجاح على هذا الجهاز.',
          url: '/admin/notifications',
          data: { test: true },
        },
      },
      { force: true, onlyAdminId: admin.id },
    );
    const delivered = notification?.pushResult?.delivered || 0;
    const failed = notification?.pushResult?.failed || 0;
    await logActivity({
      adminId: admin.id,
      action: 'PUSH_TEST_SENT',
      resourceType: 'PushSubscription',
      resourceId: admin.id,
      summary: `إرسال إشعار تجريبي (تم التسليم: ${delivered})`,
      metadata: { delivered, failed, notificationId: notification?.id || null },
    });
    if (!notification || delivered < 1) {
      return NextResponse.json(
        {
          ok: false,
          error: 'تعذّر تسليم الإشعار التجريبي — أعد تفعيل اشتراك الإشعارات على هذا الجهاز',
          delivered,
          failed,
        },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, notificationId: notification.id, delivered, failed });
  }

  if (body.action === 'unsubscribe') {
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    if (!endpoint || !isAllowedPushEndpoint(endpoint)) {
      return NextResponse.json({ ok: false, error: 'عنوان الاشتراك غير صالح' }, { status: 400 });
    }
    const revoked = await prisma.pushSubscription.updateMany({
      where: { endpoint, adminId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!(await hasActivePushSubscriptions())) {
      await setSetting('notifications', { browserPushEnabled: false }, admin.id);
    }
    await logActivity({
      adminId: admin.id,
      action: 'PUSH_UNSUBSCRIBED',
      resourceType: 'PushSubscription',
      summary: 'إلغاء اشتراك إشعارات المتصفح',
      metadata: { revoked: revoked.count },
    });
    return NextResponse.json({ ok: true });
  }

  const valid = validatePushSubscription(body.subscription);
  if (!valid.ok) {
    return NextResponse.json({ ok: false, error: valid.error }, { status: 400 });
  }
  const sub = valid.subscription;
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: {
      adminId: admin.id,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      userAgent: (request.headers.get('user-agent') || '').slice(0, 300),
    },
    update: {
      adminId: admin.id,
      p256dh: sub.p256dh,
      auth: sub.auth,
      revokedAt: null,
      lastSeenAt: new Date(),
      userAgent: (request.headers.get('user-agent') || '').slice(0, 300),
    },
  });
  await setSetting('notifications', { browserPushEnabled: true }, admin.id);
  await logActivity({
    adminId: admin.id,
    action: 'PUSH_SUBSCRIBED',
    resourceType: 'PushSubscription',
    summary: 'تفعيل إشعارات المتصفح',
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const limited = await rateLimit(`push:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);
  const revoked = await revokePushSubscriptionsForAdmin(admin.id);
  if (!(await hasActivePushSubscriptions())) {
    await setSetting('notifications', { browserPushEnabled: false }, admin.id);
  }
  await logActivity({
    adminId: admin.id,
    action: 'PUSH_UNSUBSCRIBED',
    resourceType: 'PushSubscription',
    resourceId: admin.id,
    summary: 'إلغاء كل اشتراكات إشعارات المتصفح لهذا الحساب',
    metadata: { revoked },
  });
  return NextResponse.json({ ok: true });
}
