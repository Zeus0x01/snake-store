import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  NOTIFICATION_EVENT_OPTIONS,
  PUSH_PREFERENCE_KEYS,
  PUSH_SOUND_PREF_KEY,
  isConfigurablePreferenceKey,
} from '@/lib/notification-catalog';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const rows = await prisma.notificationPreference.findMany({
    where: { adminId: admin.id, channel: 'PUSH' },
    select: { eventType: true, enabled: true, sound: true },
  });
  const byType = new Map(rows.map((r) => [r.eventType, r]));
  const soundEnabled = byType.get(PUSH_SOUND_PREF_KEY)?.sound ?? true;
  return NextResponse.json({
    ok: true,
    soundEnabled,
    events: NOTIFICATION_EVENT_OPTIONS.map((event) => ({
      ...event,
      enabled: byType.get(event.type)?.enabled ?? true,
    })),
  });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const limited = await rateLimit(`notif-prefs:${admin.id}`, 120, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as {
    eventType?: unknown;
    enabled?: unknown;
    sound?: unknown;
  };
  const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
  if (!isConfigurablePreferenceKey(eventType) || !PUSH_PREFERENCE_KEYS.includes(eventType)) {
    return NextResponse.json({ ok: false, error: 'نوع الإشعار غير صالح' }, { status: 400 });
  }

  if (eventType === PUSH_SOUND_PREF_KEY) {
    if (typeof body.sound !== 'boolean') {
      return NextResponse.json({ ok: false, error: 'قيمة الصوت غير صالحة' }, { status: 400 });
    }
    const preference = await prisma.notificationPreference.upsert({
      where: { adminId_eventType_channel: { adminId: admin.id, eventType, channel: 'PUSH' } },
      create: { adminId: admin.id, eventType, channel: 'PUSH', enabled: true, sound: body.sound },
      update: { enabled: true, sound: body.sound },
      select: { eventType: true, enabled: true, sound: true },
    });
    await logActivity({
      adminId: admin.id,
      action: 'NOTIFICATION_PREFS_UPDATED',
      resourceType: 'NotificationPreference',
      resourceId: admin.id,
      summary: 'تعديل تفضيلات الإشعارات',
      metadata: { eventType, sound: body.sound },
    });
    return NextResponse.json({ ok: true, preference });
  }

  if (typeof body.enabled !== 'boolean') {
    return NextResponse.json({ ok: false, error: 'قيمة التفعيل غير صالحة' }, { status: 400 });
  }
  const existing = await prisma.notificationPreference.findUnique({
    where: { adminId_eventType_channel: { adminId: admin.id, eventType, channel: 'PUSH' } },
    select: { sound: true },
  });
  const sound = typeof body.sound === 'boolean' ? body.sound : existing?.sound ?? true;
  const preference = await prisma.notificationPreference.upsert({
    where: { adminId_eventType_channel: { adminId: admin.id, eventType, channel: 'PUSH' } },
    create: { adminId: admin.id, eventType, channel: 'PUSH', enabled: body.enabled, sound },
    update: { enabled: body.enabled, sound },
    select: { eventType: true, enabled: true, sound: true },
  });
  await logActivity({
    adminId: admin.id,
    action: 'NOTIFICATION_PREFS_UPDATED',
    resourceType: 'NotificationPreference',
    resourceId: admin.id,
    summary: 'تعديل تفضيلات الإشعارات',
    metadata: { eventType, enabled: body.enabled },
  });
  return NextResponse.json({ ok: true, preference });
}
