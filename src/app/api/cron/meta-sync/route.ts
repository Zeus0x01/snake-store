import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { resolveDateRange } from '@/lib/dates';
import { getMetaConnectionRow, syncMetaConnection } from '@/server/meta';
import { retryFailedMetaConversions } from '@/server/meta-capi';

export const dynamic = 'force-dynamic';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export async function GET(request: Request) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'CRON_SECRET is not configured' }, { status: 503 });
  }
  const header = request.headers.get('authorization') || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!provided || !safeEqual(provided, secret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized cron request' }, { status: 401 });
  }

  const retries = await retryFailedMetaConversions(10);
  const connection = await getMetaConnectionRow();
  if (!connection || !connection.accessTokenEnc || !connection.adAccountId || connection.status === 'DISCONNECTED') {
    return NextResponse.json({ ok: true, skipped: 'meta_not_connected', conversions: retries });
  }

  const range = resolveDateRange({ period: '7d' });
  const sync = await syncMetaConnection({
    trigger: 'CRON',
    from: range.from,
    to: range.to,
    adminId: null,
  });
  if (!sync.ok) {
    return NextResponse.json(
      { ok: false, error: sync.error || 'Meta sync failed', code: sync.code, run: sync.run, conversions: retries },
      { status: 502 },
    );
  }
  return NextResponse.json({
    ok: true,
    sync: {
      rowsSynced: sync.rowsSynced,
      pagesFetched: sync.pagesFetched,
      insightRows: sync.insightRows,
      runId: sync.run.id,
    },
    conversions: retries,
  });
}
