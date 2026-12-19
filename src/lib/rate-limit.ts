import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { verifySameOrigin } from '@/lib/auth';

export function requestIpHash(request: Request) {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + windowSeconds * 1000);
  try {
    const row = await prisma.rateLimitBucket.upsert({
      where: { key },
      create: { key, windowStart: now, count: 1, expiresAt },
      update: {},
    });
    if (row.expiresAt <= now) {
      const reset = await prisma.rateLimitBucket.update({
        where: { key },
        data: { windowStart: now, count: 1, expiresAt },
      });
      return { allowed: true, remaining: limit - reset.count, resetAt: expiresAt };
    }
    if (row.count >= limit) {
      return { allowed: false, remaining: 0, resetAt: row.expiresAt };
    }
    const updated = await prisma.rateLimitBucket.update({
      where: { key },
      data: { count: { increment: 1 } },
    });
    return { allowed: true, remaining: Math.max(0, limit - updated.count), resetAt: updated.expiresAt };
  } catch {
    return { allowed: true, remaining: limit, resetAt: expiresAt };
  }
}

export function tooManyRequests(resetAt?: Date) {
  const res = NextResponse.json(
    { ok: false, error: 'محاولات كثيرة جدًا — يرجى المحاولة لاحقًا' },
    { status: 429 },
  );
  if (resetAt) res.headers.set('Retry-After', String(Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000))));
  return res;
}

export function requireMutationOrigin(request: Request) {
  return verifySameOrigin(request) ? null : NextResponse.json({ ok: false, error: 'invalid origin' }, { status: 403 });
}
