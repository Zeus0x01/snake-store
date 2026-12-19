import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { requireAdminApi } from '@/lib/auth';
import { logActivity } from '@/lib/audit';
import { metaEnv, metaErrorSummary } from '@/server/meta-api';
import { storeMetaOAuthResult } from '@/server/meta';

export const dynamic = 'force-dynamic';

const STATE_COOKIE = 'snake_meta_oauth_state';

function redirectTo(path: string) {
  return NextResponse.redirect(new URL(path, metaEnv().siteUrl));
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('meta.manage');
  if (!admin) return response;
  const jar = await cookies();
  const expectedState = jar.get(STATE_COOKIE)?.value || '';
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const oauthError = url.searchParams.get('error');

  const finalize = (target: string) => {
    const res = redirectTo(target);
    res.cookies.set(STATE_COOKIE, '', { path: '/api/admin/meta/oauth', maxAge: 0 });
    res.headers.set('Cache-Control', 'no-store');
    return res;
  };

  if (oauthError) return finalize('/admin/marketing?meta=denied');
  if (!expectedState || !state || expectedState !== state) {
    return finalize('/admin/marketing?meta=state_error');
  }
  if (!code || code.length > 2000) return finalize('/admin/marketing?meta=missing_code');

  try {
    await storeMetaOAuthResult({ adminId: admin.id, code });
    return finalize('/admin/marketing?meta=connected');
  } catch (error) {
    const summary = metaErrorSummary(error);
    await logActivity({
      adminId: admin.id,
      action: 'META_OAUTH_FAILED',
      resourceType: 'MetaConnection',
      resourceId: 'primary',
      summary: 'فشل ربط حساب Meta',
      metadata: { error: summary.message, code: summary.code },
    });
    return finalize('/admin/marketing?meta=oauth_error');
  }
}
