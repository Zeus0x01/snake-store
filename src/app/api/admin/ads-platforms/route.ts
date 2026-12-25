import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { hasPermission } from '@/lib/permissions';
import {
  AdPlatformError,
  AD_PLATFORM_CATALOG,
  deleteAdPlatformConnection,
  listAdPlatformConnections,
  saveAdPlatformConnection,
  syncAdPlatform,
  testAdPlatformConnection,
} from '@/server/ad-platforms';

export const dynamic = 'force-dynamic';

function canView(role: string) {
  return (
    hasPermission(role, 'integrations.view') ||
    hasPermission(role, 'finance.view') ||
    hasPermission(role, 'meta.view')
  );
}

export async function GET() {
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  if (!canView(admin.role)) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const connections = await listAdPlatformConnections();
  return NextResponse.json({ ok: true, connections, catalog: AD_PLATFORM_CATALOG });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  if (!hasPermission(admin.role, 'integrations.manage') && !hasPermission(admin.role, 'finance.manage')) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const limited = await rateLimit(`ads-platforms:${admin.id}`, 40, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const action = String(body.action || '').trim();
  const platform = String(body.platform || '').trim().toUpperCase();

  try {
    if (action === 'save') {
      const connection = await saveAdPlatformConnection(admin.id, {
        platform,
        accountId: String(body.accountId || ''),
        accountName: body.accountName == null ? null : String(body.accountName),
        currency: body.currency == null ? null : String(body.currency),
        accessToken: typeof body.accessToken === 'string' ? body.accessToken : undefined,
        refreshToken: typeof body.refreshToken === 'string' ? body.refreshToken : undefined,
        developerToken: typeof body.developerToken === 'string' ? body.developerToken : undefined,
        clientId: typeof body.clientId === 'string' ? body.clientId : undefined,
        clientSecret: typeof body.clientSecret === 'string' ? body.clientSecret : undefined,
        clearAccessToken: Boolean(body.clearAccessToken),
        clearRefreshToken: Boolean(body.clearRefreshToken),
      });
      return NextResponse.json({ ok: true, connection });
    }
    if (action === 'delete') {
      await deleteAdPlatformConnection(admin.id, platform);
      return NextResponse.json({ ok: true });
    }
    if (action === 'sync') {
      const result = await syncAdPlatform(admin.id, platform, {
        from: typeof body.from === 'string' ? body.from : undefined,
        to: typeof body.to === 'string' ? body.to : undefined,
      });
      return NextResponse.json({ ok: true, result });
    }
    if (action === 'test') {
      const result = await testAdPlatformConnection(platform);
      return NextResponse.json({ ok: true, result });
    }
    return NextResponse.json({ ok: false, error: 'إجراء غير معروف' }, { status: 400 });
  } catch (error) {
    if (error instanceof AdPlatformError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error('ads platform action failed', error);
    return NextResponse.json({ ok: false, error: 'تعذّر تنفيذ إجراء منصة الإعلانات' }, { status: 500 });
  }
}
