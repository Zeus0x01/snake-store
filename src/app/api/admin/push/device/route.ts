import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { hashToken, requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { encryptSecret } from '@/lib/secrets';
import { isExpoPushToken } from '@/server/expo-push';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  const limited = await rateLimit(`push-device:${admin.id}`, 30, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!isExpoPushToken(token)) {
    return NextResponse.json({ ok: false, error: 'رمز إشعارات غير صالح' }, { status: 400 });
  }
  const platform = String(body.platform || 'ANDROID').toUpperCase() === 'IOS' ? 'IOS' : 'ANDROID';
  const tokenHash = hashToken(token);
  try {
    const tokenEnc = encryptSecret(token);
    const now = new Date();
    const device = await prisma.pushDevice.upsert({
      where: { tokenHash },
      create: {
        adminId: admin.id,
        provider: 'EXPO',
        platform,
        tokenHash,
        tokenEnc,
        deviceId: typeof body.deviceId === 'string' ? body.deviceId.slice(0, 120) : null,
        deviceName: typeof body.deviceName === 'string' ? body.deviceName.slice(0, 120) : null,
        appVersion: typeof body.appVersion === 'string' ? body.appVersion.slice(0, 40) : null,
        enabled: true,
        lastSeenAt: now,
      },
      update: {
        adminId: admin.id,
        platform,
        tokenEnc,
        deviceId: typeof body.deviceId === 'string' ? body.deviceId.slice(0, 120) : null,
        deviceName: typeof body.deviceName === 'string' ? body.deviceName.slice(0, 120) : null,
        appVersion: typeof body.appVersion === 'string' ? body.appVersion.slice(0, 40) : null,
        enabled: true,
        revokedAt: null,
        lastSeenAt: now,
      },
    });
    await logActivity({
      adminId: admin.id,
      action: 'PUSH_DEVICE_REGISTERED',
      resourceType: 'PushDevice',
      resourceId: device.id,
      summary: `تسجيل جهاز إشعارات (${platform})`,
      metadata: { platform, deviceName: device.deviceName },
    });
    return NextResponse.json({ ok: true, id: device.id });
  } catch (e) {
    console.error('push device register failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تسجيل الجهاز' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  const limited = await rateLimit(`push-device:${admin.id}`, 30, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const now = new Date();
  const where = {
    adminId: admin.id,
    revokedAt: null,
    ...(body.all === true ? {} : token ? { tokenHash: hashToken(token) } : { tokenHash: '__none__' }),
  };
  const result = await prisma.pushDevice.updateMany({ where, data: { revokedAt: now } });
  await logActivity({
    adminId: admin.id,
    action: 'PUSH_DEVICE_REVOKED',
    resourceType: 'PushDevice',
    resourceId: admin.id,
    summary: `إلغاء تفعيل ${result.count} جهاز إشعارات`,
    metadata: { count: result.count, all: Boolean(body.all) },
  });
  return NextResponse.json({ ok: true, revoked: result.count });
}
