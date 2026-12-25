import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { listAutomationRuns } from '@/server/automations';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('automation.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const runs = await listAutomationRuns({
    ruleId: url.searchParams.get('ruleId') || undefined,
    status: url.searchParams.get('status') || undefined,
    limit: Number(url.searchParams.get('limit') || 40),
  });
  return NextResponse.json({ ok: true, runs });
}
