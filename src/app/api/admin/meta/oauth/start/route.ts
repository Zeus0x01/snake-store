import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { requireAdminApi } from '@/lib/auth';
import { buildMetaOAuthUrl, metaEnv, metaOAuthConfigured } from '@/server/meta-api';

export const dynamic = 'force-dynamic';

const STATE_COOKIE = 'snake_meta_oauth_state';

export async function GET() {
  const { admin, response } = await requireAdminApi('meta.manage');
  if (!admin) return response;
  const siteUrl = metaEnv().siteUrl;
  if (!metaOAuthConfigured()) {
    return NextResponse.redirect(new URL('/admin/marketing?meta=config_missing', siteUrl));
  }
  const state = crypto.randomBytes(24).toString('hex');
  let target: string;
  try {
    target = buildMetaOAuthUrl(state);
  } catch {
    return NextResponse.redirect(new URL('/admin/marketing?meta=config_missing', siteUrl));
  }
  const res = NextResponse.redirect(target);
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/admin/meta/oauth',
    maxAge: 10 * 60,
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
