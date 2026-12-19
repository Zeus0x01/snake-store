import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { logActivity } from '@/lib/audit';
import { resolveDateRange } from '@/lib/dates';
import { FINANCE_REPORTS, FINANCE_REPORT_LABELS, type FinanceReportType } from '@/lib/finance-types';
import { buildFinanceReport } from '@/server/finance-reports';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('finance.export');
  if (!admin) return response;
  const url = new URL(request.url);
  try {
    const typeRaw = (url.searchParams.get('type') || 'monthly_pnl').trim();
    if (!(FINANCE_REPORTS as readonly string[]).includes(typeRaw)) {
      return NextResponse.json({ ok: false, error: 'نوع التقرير غير صالح' }, { status: 400 });
    }
    const format = url.searchParams.get('format') === 'xls' ? 'xls' : 'csv';
    const range = resolveDateRange({
      period: url.searchParams.get('period'),
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
    });
    const type = typeRaw as FinanceReportType;
    const report = await buildFinanceReport({ type, range, format });
    await logActivity({
      adminId: admin.id,
      action: 'FINANCE_REPORT_EXPORTED',
      resourceType: 'FinanceReport',
      resourceId: type,
      summary: `تصدير تقرير: ${FINANCE_REPORT_LABELS[type] || type} (${range.from} → ${range.to})`,
      metadata: { format, from: range.from, to: range.to },
    });
    return new NextResponse(report.content, {
      status: 200,
      headers: {
        'Content-Type': report.contentType,
        'Content-Disposition': `attachment; filename="${report.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof RangeError) {
      return NextResponse.json({ ok: false, error: 'نطاق التاريخ غير صالح' }, { status: 400 });
    }
    console.error('finance report export failed', error);
    return NextResponse.json({ ok: false, error: 'تعذر إنشاء التقرير' }, { status: 500 });
  }
}
