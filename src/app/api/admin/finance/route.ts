import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { resolveDateRange } from '@/lib/dates';
import { getFinanceDashboard } from '@/server/finance';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('finance.view');
  if (!admin) return response;
  const url = new URL(request.url);
  try {
    const range = resolveDateRange({
      period: url.searchParams.get('period'),
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
    });
    const dashboard = await getFinanceDashboard(range);
    return NextResponse.json({ ok: true, finance: dashboard });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json({ ok: false, error: 'نطاق التاريخ غير صالح' }, { status: 400 });
    }
    console.error('finance dashboard failed', error);
    return NextResponse.json({ ok: false, error: 'تعذر تحميل البيانات المالية' }, { status: 500 });
  }
}
