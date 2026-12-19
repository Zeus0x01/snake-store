import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { ensureVapidKeys, createNotification } from '@/server/notifications';
import { setSetting } from '@/server/settings';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const keys = await ensureVapidKeys();
  return NextResponse.json({ ok: true, publicKey: keys.publicKey });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as {
    action?: string;
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    endpoint?: string;
  };

  if (body.action === 'test') {
    await setSetting('notifications', { browserPushEnabled: true });
    const n = await createNotification({
      type: 'TEST_NOTIFICATION',
      category: 'system',
      title: 'إشعار تجريبي من SNAKE',
      body: 'هذا اختبار للتأكد من وصول إشعارات المتصفح بنجاح.',
      dedupeKey: `test:${admin.id}:${Date.now()}`,
    });
    return NextResponse.json({ ok: true, notificationId: n?.id });
  }

  if (body.action === 'unsubscribe') {
    const endpoint = String(body.endpoint || body.subscription?.endpoint || '');
    if (!endpoint) return NextResponse.json({ ok: false, error: 'endpoint مطلوب' }, { status: 400 });
    await prisma.pushSubscription.updateMany({
      where: { endpoint, adminId: admin.id },
      data: { revokedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  }

  const sub = body.subscription;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
    return NextResponse.json({ ok: false, error: 'بيانات الاشتراك غير مكتملة' }, { status: 400 });
  }
  if (sub.endpoint.length > 2000) return NextResponse.json({ ok: false, error: 'endpoint طويل جدًا' }, { status: 400 });

  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: {
      adminId: admin.id,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      userAgent: (request.headers.get('user-agent') || '').slice(0, 300),
    },
    update: {
      adminId: admin.id,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      revokedAt: null,
      lastSeenAt: new Date(),
      userAgent: (request.headers.get('user-agent') || '').slice(0, 300),
    },
  });
  await setSetting('notifications', { browserPushEnabled: true });
  await logActivity({ adminId: admin.id, action: 'PUSH_SUBSCRIBED', resourceType: 'PushSubscription', summary: 'تفعيل إشعارات المتصفح' });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  await prisma.pushSubscription.updateMany({ where: { adminId: admin.id, revokedAt: null }, data: { revokedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
