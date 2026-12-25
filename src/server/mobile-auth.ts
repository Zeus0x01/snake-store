import crypto from 'node:crypto';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import {
  ensureBootstrapOwner,
  hashToken,
  newSessionToken,
  passwordMatchesEnv,
  verifyPassword,
  type CurrentAdmin,
} from '@/lib/auth';
import { permissionsFor } from '@/lib/permissions';

export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class MobileAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export type MobileTokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  refreshExpiresAt: string;
};

export type MobileAdminInfo = {
  id: string;
  email: string;
  name: string;
  role: string;
  permissions: string[];
};

function adminInfo(user: { id: string; email: string; name: string; role: string }): MobileAdminInfo {
  return { id: user.id, email: user.email, name: user.name, role: user.role, permissions: permissionsFor(user.role) };
}

function publicTokens(accessToken: string, refreshToken: string, accessExpiresAt: Date, refreshExpiresAt: Date): MobileTokens {
  return {
    accessToken,
    refreshToken,
    expiresAt: accessExpiresAt.toISOString(),
    refreshExpiresAt: refreshExpiresAt.toISOString(),
  };
}

function deviceMeta(input: { deviceId?: string; deviceName?: string; platform?: string; appVersion?: string; request?: Request }) {
  const platform = String(input.platform || 'ANDROID').toUpperCase() === 'IOS' ? 'IOS' : 'ANDROID';
  const ip =
    input.request?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    input.request?.headers.get('x-real-ip') ||
    'unknown';
  return {
    deviceId: input.deviceId ? String(input.deviceId).slice(0, 120) : null,
    deviceName: input.deviceName ? String(input.deviceName).slice(0, 120) : null,
    platform,
    appVersion: input.appVersion ? String(input.appVersion).slice(0, 40) : null,
    userAgent: input.request?.headers.get('user-agent')?.slice(0, 300) || null,
    ipHash: crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32),
  };
}

export async function loginMobile(input: {
  email: string;
  password: string;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  appVersion?: string;
  request?: Request;
}): Promise<{ tokens: MobileTokens; admin: MobileAdminInfo }> {
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  if (!email || !password) throw new MobileAuthError('البريد الإلكتروني وكلمة السر مطلوبان', 400);

  let user = await prisma.adminUser.findUnique({ where: { email } });
  if (!user && passwordMatchesEnv(password)) {
    await ensureBootstrapOwner();
    user = await prisma.adminUser.findFirst({ where: { role: 'OWNER', active: true } });
  }
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    await logActivity({
      adminId: null,
      action: 'MOBILE_LOGIN_FAILED',
      resourceType: 'AdminUser',
      summary: 'محاولة دخول فاشلة لتطبيق الموبايل',
      metadata: { emailHash: crypto.createHash('sha256').update(email).digest('hex').slice(0, 16) },
    });
    throw new MobileAuthError('بيانات الدخول غير صحيحة', 401);
  }

  const accessToken = newSessionToken();
  const refreshToken = newSessionToken();
  const now = new Date();
  const accessExpiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS);
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
  const meta = deviceMeta(input);

  await prisma.mobileSession.create({
    data: {
      adminId: user.id,
      accessTokenHash: hashToken(accessToken),
      refreshTokenHash: hashToken(refreshToken),
      accessExpiresAt,
      refreshExpiresAt,
      ...meta,
    },
  });
  await prisma.adminUser.update({ where: { id: user.id }, data: { lastLoginAt: now } });
  await logActivity({
    adminId: user.id,
    action: 'MOBILE_LOGIN',
    resourceType: 'MobileSession',
    resourceId: user.id,
    summary: `تسجيل دخول تطبيق الموبايل (${meta.platform})`,
    metadata: { deviceName: meta.deviceName, appVersion: meta.appVersion },
  });

  return {
    tokens: publicTokens(accessToken, refreshToken, accessExpiresAt, refreshExpiresAt),
    admin: adminInfo(user),
  };
}

export async function refreshMobile(refreshTokenInput: string): Promise<{ tokens: MobileTokens; admin: MobileAdminInfo }> {
  const refreshToken = String(refreshTokenInput || '').trim();
  if (!refreshToken) throw new MobileAuthError('رمز التحديث مطلوب', 400);
  const now = new Date();
  const session = await prisma.mobileSession.findUnique({
    where: { refreshTokenHash: hashToken(refreshToken) },
    include: { admin: true },
  });
  if (
    !session ||
    session.revokedAt ||
    session.refreshExpiresAt <= now ||
    session.accessExpiresAt <= now ||
    !session.admin.active
  ) {
    throw new MobileAuthError('انتهت الجلسة — سجّل الدخول مرة أخرى', 401);
  }

  const accessToken = newSessionToken();
  const newRefreshToken = newSessionToken();
  const accessExpiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS);
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

  // Conditional rotation rejects reused/revoked refresh tokens.
  const rotated = await prisma.mobileSession.updateMany({
    where: { id: session.id, revokedAt: null, refreshTokenHash: session.refreshTokenHash, accessExpiresAt: { gt: now } },
    data: {
      accessTokenHash: hashToken(accessToken),
      refreshTokenHash: hashToken(newRefreshToken),
      accessExpiresAt,
      refreshExpiresAt,
      lastSeenAt: now,
    },
  });
  if (rotated.count !== 1) throw new MobileAuthError('انتهت الجلسة — سجّل الدخول مرة أخرى', 401);

  return {
    tokens: publicTokens(accessToken, newRefreshToken, accessExpiresAt, refreshExpiresAt),
    admin: adminInfo(session.admin),
  };
}

export async function logoutMobile(
  accessToken: string,
  opts?: { deviceId?: string; revokeAll?: boolean },
): Promise<void> {
  const token = String(accessToken || '').trim();
  if (!token) return;
  const now = new Date();
  const session = await prisma.mobileSession.findUnique({
    where: { accessTokenHash: hashToken(token) },
    select: { id: true, adminId: true },
  });
  if (!session) return;

  if (opts?.revokeAll) {
    await prisma.mobileSession.updateMany({
      where: { adminId: session.adminId, revokedAt: null },
      data: { revokedAt: now },
    });
    await prisma.pushDevice.updateMany({
      where: { adminId: session.adminId, revokedAt: null },
      data: { revokedAt: now },
    });
  } else {
    await prisma.mobileSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: now },
    });
    await prisma.pushDevice.updateMany({
      where: {
        adminId: session.adminId,
        revokedAt: null,
        ...(opts?.deviceId ? { deviceId: opts.deviceId } : {}),
      },
      data: { revokedAt: now },
    });
  }

  await logActivity({
    adminId: session.adminId,
    action: 'MOBILE_LOGOUT',
    resourceType: 'MobileSession',
    resourceId: session.id,
    summary: opts?.revokeAll ? 'تسجيل خروج من كل أجهزة الموبايل' : 'تسجيل خروج تطبيق الموبايل',
    metadata: { revokeAll: Boolean(opts?.revokeAll) },
  });
}

/** Resolves an `Authorization: Bearer <accessToken>` header to an admin session. */
export async function getMobileSessionFromBearer(authHeader: string | null): Promise<CurrentAdmin | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 20) return null;
  const session = await prisma.mobileSession.findUnique({
    where: { accessTokenHash: hashToken(token) },
    include: { admin: true },
  });
  if (!session) return null;
  const now = new Date();
  if (session.revokedAt || session.accessExpiresAt <= now || !session.admin.active) return null;
  if (now.getTime() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    prisma.mobileSession
      .update({ where: { id: session.id }, data: { lastSeenAt: now } })
      .catch(() => undefined);
  }
  return {
    id: session.admin.id,
    email: session.admin.email,
    name: session.admin.name,
    role: session.admin.role,
    sessionId: session.id,
    expiresAt: session.accessExpiresAt,
  };
}

/** Revokes all mobile sessions (and push devices) for an admin — used on role/password/active changes. */
export async function revokeMobileSessionsForAdmin(
  adminId: string,
  opts?: { exceptSessionId?: string },
): Promise<void> {
  const now = new Date();
  await prisma.mobileSession.updateMany({
    where: {
      adminId,
      revokedAt: null,
      ...(opts?.exceptSessionId ? { id: { not: opts.exceptSessionId } } : {}),
    },
    data: { revokedAt: now },
  });
  await prisma.pushDevice.updateMany({
    where: { adminId, revokedAt: null },
    data: { revokedAt: now },
  });
}

/** Returns the admin session from a bearer token, or null. (No cookie access.) */
export async function getBearerAdmin(authHeader: string | null): Promise<CurrentAdmin | null> {
  return getMobileSessionFromBearer(authHeader);
}
