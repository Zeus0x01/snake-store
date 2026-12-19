import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  createSession,
  ensureBootstrapOwner,
  hashPassword,
  passwordMatchesEnv,
  sessionCookie,
  verifyPassword,
  hashToken,
  ADMIN_COOKIE,
} from '@/lib/auth';
import { cookies } from 'next/headers';
import { rateLimit, tooManyRequests, requestIpHash, requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { isRole, roleLabel } from '@/lib/permissions';
import { revokePushSubscriptionsForAdmin } from '@/server/notifications';

export async function POST(request: Request) {
  const originError = requireMutationOrigin(request);
  if (originError) return originError;
  const ip = requestIpHash(request);
  const limited = await rateLimit(`login:${ip}`, 10, 15 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = raw && typeof raw === 'object' ? (raw as { password?: unknown; email?: unknown }) : {};
  const password = String(body.password || '');
  const email = String(body.email || '').trim().toLowerCase();

  let user = email ? await prisma.adminUser.findUnique({ where: { email } }) : null;
  if (user) {
    if (!user.active || !verifyPassword(password, user.passwordHash)) {
      user = null;
    }
  } else if (!email && passwordMatchesEnv(password)) {
    await ensureBootstrapOwner();
    user = await prisma.adminUser.findFirst({ where: { role: 'OWNER', active: true } });
    if (user && !verifyPassword(password, user.passwordHash)) {
      // If owner exists with another password, env password does not override it.
      user = null;
    }
  }

  if (!user) {
    return NextResponse.json({ ok: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
  }

  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const session = await createSession(user.id, request);
  await prisma.adminUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await logActivity({
    adminId: user.id,
    action: 'ADMIN_LOGIN',
    resourceType: 'AdminUser',
    resourceId: user.id,
    summary: `تسجيل دخول ${user.email} (${roleLabel(user.role)})`,
  });

  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
  res.cookies.set(sessionCookie(session.token, session.expiresAt));
  void expiresAt;
  return res;
}

export async function DELETE(request: Request) {
  const originError = requireMutationOrigin(request);
  if (originError) return originError;
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value || '';
  if (token) {
    const session = await prisma.adminSession.findUnique({ where: { tokenHash: hashToken(token) } });
    if (session) {
      await prisma.adminSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      await revokePushSubscriptionsForAdmin(session.userId);
      await logActivity({
        adminId: session.userId,
        action: 'ADMIN_LOGOUT',
        resourceType: 'AdminUser',
        resourceId: session.userId,
        summary: 'تسجيل خروج',
      });
    }
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}
