import crypto from 'crypto';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { hasPermission, type Permission } from '@/lib/permissions';

export const ADMIN_COOKIE = 'snake_admin';
const SESSION_HOURS = 8;

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  try {
    const [scheme, salt, hash] = stored.split(':');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function passwordMatchesEnv(password: string) {
  const expected = process.env.ADMIN_PASSWORD || '';
  if (!expected) return false;
  const a = Buffer.from(String(password));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function createSession(userId: string, request?: Request) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  const ua = request?.headers.get('user-agent')?.slice(0, 300) || null;
  await prisma.adminSession.create({
    data: { tokenHash: hashToken(token), userId, expiresAt, userAgent: ua },
  });
  return { token, expiresAt };
}

export async function ensureBootstrapOwner() {
  const envPassword = process.env.ADMIN_PASSWORD || '';
  if (!envPassword) return null;
  const email = (process.env.ADMIN_EMAIL || 'owner@snake.local').toLowerCase();
  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing) return existing;
  const anyOwner = await prisma.adminUser.findFirst({ where: { role: 'OWNER', active: true } });
  if (anyOwner) return anyOwner;
  return prisma.adminUser.create({
    data: {
      email,
      name: 'SNAKE Owner',
      passwordHash: hashPassword(envPassword),
      role: 'OWNER',
      active: true,
    },
  });
}

export type CurrentAdmin = {
  id: string;
  email: string;
  name: string;
  role: string;
  sessionId: string;
  expiresAt: Date;
};

async function loadCurrentAdmin(): Promise<CurrentAdmin | null> {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value || '';
  if (!token || token.length < 20) return null;
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  const now = new Date();
  if (session.revokedAt || session.expiresAt <= now || !session.user.active) return null;
  // Sliding session refresh (best effort; at most once per 5 minutes)
  if (now.getTime() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    prisma.adminSession
      .update({ where: { id: session.id }, data: { lastSeenAt: now } })
      .catch(() => undefined);
  }
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role: session.user.role,
    sessionId: session.id,
    expiresAt: session.expiresAt,
  };
}

/** One admin lookup per server request, shared by layout and page. */
export const getCurrentAdmin = cache(loadCurrentAdmin);

/** Reads the Bearer access token (native mobile client) without touching cookies. */
async function getBearerAdmin(): Promise<CurrentAdmin | null> {
  try {
    const authHeader = (await headers()).get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    // Dynamic import avoids a static auth <-> mobile-auth cycle.
    const mod = await import('@/server/mobile-auth');
    return await mod.getMobileSessionFromBearer(authHeader);
  } catch {
    return null;
  }
}

export async function requireAdminApi(permission?: Permission) {
  const admin = (await getBearerAdmin()) || (await getCurrentAdmin());
  if (!admin) {
    return { admin: null, response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }) };
  }
  if (permission && !hasPermission(admin.role, permission)) {
    return { admin: null, response: NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 }) };
  }
  return { admin, response: null };
}

export async function requireAdminPage(permission?: Permission) {
  const admin = await getCurrentAdmin();
  if (!admin) return { admin: null, allowed: false, authenticated: false };
  return { admin, allowed: !permission || hasPermission(admin.role, permission), authenticated: true };
}

export function verifySameOrigin(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  if (site === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const host = (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      new URL(request.url).host
    ).toLowerCase();
    return originHost === host;
  } catch {
    return false;
  }
}

export function unauthorizedSameOrigin() {
  return NextResponse.json({ ok: false, error: 'invalid origin' }, { status: 403 });
}

export function sessionCookie(token: string, expiresAt: Date) {
  return {
    name: ADMIN_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  };
}
