import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { getAnalyticsData, getOverviewData } from '@/server/analytics';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('analytics.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || 'analytics';
  if (kind === 'overview') {
    return NextResponse.json({ ok: true, overview: await getOverviewData() });
  }
  const days = Math.min(365, Math.max(7, parseInt(url.searchParams.get('days') || '30', 10) || 30));
  const data = await getAnalyticsData(days);
  return NextResponse.json({ ok: true, analytics: data });
}
