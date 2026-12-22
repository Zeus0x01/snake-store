import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';
import { getStoreAccessSecret } from '@/lib/store-control';
import {
  createDropAccessCookieValue,
  dropAccessCookieName,
  normalizeDropStatus,
} from '@/lib/drop-access';
import { validateDropAccessCode } from '@/server/drops';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const limited = await rateLimit(`drop-access:${requestIpHash(request)}`, 10, 15 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!slug || !code) {
    return NextResponse.json({ ok: false, error: 'كود الوصول غير صحيح' }, { status: 400 });
  }

  const drop = await prisma.drop.findUnique({ where: { slug }, select: { id: true, status: true } });
  if (!drop) {
    return NextResponse.json({ ok: false, error: 'كود الوصول غير صحيح' }, { status: 400 });
  }
  const status = normalizeDropStatus(drop.status);
  if (status === 'DRAFT' || status === 'ARCHIVED') {
    return NextResponse.json({ ok: false, error: 'كود الوصول غير صحيح' }, { status: 400 });
  }

  const result = await validateDropAccessCode(drop.id, code);
  if (!result.ok || !result.codeId) {
    return NextResponse.json({ ok: false, error: 'كود الوصول غير صحيح أو منتهي' }, { status: 400 });
  }

  const secret = getStoreAccessSecret();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'إعدادات الوصول غير مكتملة' }, { status: 503 });
  }
  const cookieValue = createDropAccessCookieValue(drop.id, result.codeId, secret);
  if (!cookieValue) {
    return NextResponse.json({ ok: false, error: 'إعدادات الوصول غير مكتملة' }, { status: 503 });
  }

  await logActivity({
    adminId: null,
    action: 'DROP_ACCESS_GRANTED',
    resourceType: 'Drop',
    resourceId: drop.id,
    summary: 'منح وصول مبكر إلى دروب عبر كود',
    metadata: { dropId: drop.id, codeId: result.codeId },
  });

  const response = NextResponse.json({ ok: true });
  response.cookies.set(dropAccessCookieName(drop.id), cookieValue, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 24 * 60 * 60,
  });
  return response;
}
