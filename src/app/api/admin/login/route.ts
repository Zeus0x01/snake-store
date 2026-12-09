import { NextResponse } from 'next/server';
import { ADMIN_COOKIE, adminToken, passwordOk } from '@/lib/admin';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!passwordOk(String(body.password || ''))) {
    return NextResponse.json({ ok: false, error: 'الباسورد غلط' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, adminToken(), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 8,
    secure: process.env.NODE_ENV === 'production',
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}
