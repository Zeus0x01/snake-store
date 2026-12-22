import { NextResponse } from 'next/server';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { getStoreAccessSecret, STORE_ACCESS_COOKIE } from '@/lib/store-control';
import { mintAccessCookieValue, verifyStorePassword } from '@/server/store-control';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

async function readPassword(request: Request): Promise<string> {
  const contentType = request.headers.get('content-type') || '';
  try {
    if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const value = form.get('password');
      return typeof value === 'string' ? value : '';
    }
  } catch {
    return '';
  }
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  return typeof body?.password === 'string' ? body.password : '';
}

export async function POST(request: Request) {
  const limited = await rateLimit(`store-access:${requestIpHash(request)}`, 10, 15 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const password = await readPassword(request);
  const control = await prisma.storeControl.findUnique({ where: { id: 'primary' } });

  // Not in password mode: nothing to grant, let the client proceed.
  if (!control || control.mode !== 'PASSWORD_PROTECTED') {
    return NextResponse.json({ ok: true, redirect: '/' });
  }
  if (!control.passwordHash) {
    return NextResponse.json({ ok: false, error: 'كلمة مرور المتجر غير مُعدّة حاليًا' }, { status: 503 });
  }
  if (!getStoreAccessSecret()) {
    return NextResponse.json({ ok: false, error: 'إعدادات الوصول غير مكتملة — تواصل مع الدعم' }, { status: 503 });
  }

  const valid = password ? await verifyStorePassword(password) : false;
  if (!valid) {
    return NextResponse.json({ ok: false, error: 'كلمة المرور غير صحيحة' }, { status: 401 });
  }

  const value = mintAccessCookieValue(control.accessVersion);
  if (!value) {
    return NextResponse.json({ ok: false, error: 'إعدادات الوصول غير مكتملة — تواصل مع الدعم' }, { status: 503 });
  }

  await logActivity({
    adminId: null,
    action: 'STORE_ACCESS_GRANTED',
    resourceType: 'StoreControl',
    resourceId: 'primary',
    summary: 'منح وصول متجر محمي بكلمة مرور',
    metadata: { accessVersion: control.accessVersion },
  });

  const response = NextResponse.json({ ok: true, redirect: '/' });
  response.cookies.set(STORE_ACCESS_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 24 * 60 * 60,
  });
  return response;
}
