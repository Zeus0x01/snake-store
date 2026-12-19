import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { resolveDateRange } from '@/lib/dates';
import { getFinanceDashboard } from '@/server/finance';
import {
  MetaServiceError,
  disconnectMeta,
  getMetaDashboard,
  getMetaStatus,
  selectMetaAdAccount,
  updateMetaIntegrationSettings,
} from '@/server/meta';

export const dynamic = 'force-dynamic';

function errorResponse(error: unknown) {
  if (error instanceof MetaServiceError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  }
  if (error instanceof RangeError) {
    return NextResponse.json({ ok: false, error: 'نطاق التاريخ غير صالح' }, { status: 400 });
  }
  console.error('meta route failed', error);
  return NextResponse.json({ ok: false, error: 'تعذر تحميل بيانات Meta' }, { status: 500 });
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('meta.view');
  if (!admin) return response;
  const url = new URL(request.url);
  try {
    const range = resolveDateRange({
      period: url.searchParams.get('period'),
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
    });
    const [meta, finance] = await Promise.all([getMetaDashboard(range), getFinanceDashboard(range)]);
    return NextResponse.json({
      ok: true,
      meta,
      finance: {
        range: finance.range,
        marketing: finance.marketing,
        pnl: {
          breakEvenRoas: finance.pnl.breakEvenRoas,
          advertisingSpend: finance.pnl.advertisingSpend,
          netProfit: finance.pnl.netProfit,
        },
        overview: {
          advertisingSpend: finance.overview.advertisingSpend,
          netProfit: finance.overview.netProfit,
          netRevenue: finance.overview.netRevenue,
          roas: finance.overview.roas,
        },
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('meta.manage');
  if (!admin) return response;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new MetaServiceError('بيانات الطلب غير مكتملة');
    const record = body as Record<string, unknown>;
    const action = typeof record.action === 'string' ? record.action.trim() : '';
    if (action === 'disconnect') {
      const status = await disconnectMeta(admin.id);
      return NextResponse.json({ ok: true, ...status, meta: status });
    }
    if (action === 'select_account') {
      await selectMetaAdAccount(admin.id, typeof record.adAccountId === 'string' ? record.adAccountId : '');
      return NextResponse.json({ ok: true, ...(await getMetaStatus()) });
    }
    if (action === 'settings') {
      const status = await updateMetaIntegrationSettings(admin.id, {
        pixelId: record.pixelId,
        capiAccessToken: record.capiAccessToken,
        clearCapiToken: record.clearCapiToken,
      });
      return NextResponse.json({ ok: true, ...status, meta: status });
    }
    throw new MetaServiceError('إجراء غير معروف');
  } catch (error) {
    return errorResponse(error);
  }
}
