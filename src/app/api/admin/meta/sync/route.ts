import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { resolveDateRange } from '@/lib/dates';
import { MetaServiceError, syncMetaConnection } from '@/server/meta';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('meta.manage');
  if (!admin) return response;
  try {
    const body = await request.json().catch(() => null);
    const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    let from: string;
    let to: string;
    if (record.from || record.to) {
      from = typeof record.from === 'string' ? record.from.trim() : '';
      to = typeof record.to === 'string' ? record.to.trim() : '';
    } else {
      const range = resolveDateRange({ period: '7d' });
      from = range.from;
      to = range.to;
    }
    const result = await syncMetaConnection({
      trigger: 'MANUAL',
      from,
      to,
      adminId: admin.id,
    });
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error || 'فشلت مزامنة Meta', code: result.code, run: result.run },
        { status: 502 },
      );
    }
    return NextResponse.json({
      ok: true,
      rowsSynced: result.rowsSynced,
      pagesFetched: result.pagesFetched,
      insightRows: result.insightRows,
      run: result.run,
    });
  } catch (error) {
    if (error instanceof MetaServiceError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof RangeError) {
      return NextResponse.json({ ok: false, error: 'نطاق التاريخ غير صالح' }, { status: 400 });
    }
    console.error('meta manual sync failed', error);
    return NextResponse.json({ ok: false, error: 'تعذر تنفيذ المزامنة' }, { status: 500 });
  }
}
