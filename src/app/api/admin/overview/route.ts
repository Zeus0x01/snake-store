import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { getOverviewData } from '@/server/analytics';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('overview.view');
  if (!admin) return response;
  const data = await getOverviewData();
  const safe = JSON.parse(JSON.stringify(data));
  return NextResponse.json({ ok: true, overview: safe, ...safe });
}
