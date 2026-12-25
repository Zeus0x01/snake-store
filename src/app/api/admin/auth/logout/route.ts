import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { ADMIN_COOKIE, hashToken, requireAdminApi } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logoutMobile } from '@/server/mobile-auth';
import { revokePushSubscriptionsForAdmin } from '@/server/notifications';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const originError = requireMutationOrigin(request);
  if (originError) return originError;

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const authHeader = request.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (bearer) {
    await logoutMobile(bearer, {
      deviceId: typeof body.deviceId === 'string' ? body.deviceId : undefined,
      revokeAll: Boolean(body.revokeAll),
    });
    return NextResponse.json({ ok: true });
  }

  // Cookie session fallback (existing web admin behavior).
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value || '';
  if (token) {
    const session = await prisma.adminSession.findUnique({ where: { tokenHash: hashToken(token) } });
    if (session) {
      await prisma.adminSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      await revokePushSubscriptionsForAdmin(session.userId);
    }
  }
  await logActivity({
    adminId: admin.id,
    action: 'ADMIN_LOGOUT',
    resourceType: 'AdminSession',
    resourceId: admin.sessionId,
    summary: 'تسجيل خروج من لوحة التحكم',
  });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, '', { httpOnly: true, path: '/', sameSite: 'lax', maxAge: 0 });
  return res;
}
