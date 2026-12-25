import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { hasPermission } from '@/lib/permissions';
import { getIntegrationsOverview, performIntegrationAction } from '@/server/integrations';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  if (!hasPermission(admin.role, 'integrations.view') && !hasPermission(admin.role, 'settings.manage')) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const overview = await getIntegrationsOverview();
  return NextResponse.json({ ok: true, ...overview });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('integrations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`integrations:${admin.id}`, 30, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const result = await performIntegrationAction(admin.id, {
    providerId: String(body.providerId || ''),
    action: String(body.action || ''),
  });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error || 'تعذّر تنفيذ الإجراء' }, { status: 400 });
  return NextResponse.json({ ok: true });
}
