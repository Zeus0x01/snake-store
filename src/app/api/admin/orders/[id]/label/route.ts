import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { OperationsError, getOrderLabelData } from '@/server/operations';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { admin, response } = await requireAdminApi('orders.view');
  if (!admin) return response;
  const { id } = await ctx.params;
  try {
    const { html, orderNumber } = await getOrderLabelData(id);
    const safeName = orderNumber.replace(/[^A-Za-z0-9._-]+/g, '-');
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `inline; filename="label-${safeName}.html"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('label generation failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر توليد بوليصة الشحن' }, { status: 500 });
  }
}
