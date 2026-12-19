import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { moneyText } from '@/lib/decimal';
import { FinanceError, recordOrderRefund } from '@/server/finance';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('finance.manage');
  if (!admin) return response;
  try {
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new FinanceError('بيانات الاسترداد غير مكتملة');
    const record = body as Record<string, unknown>;
    const refund = await recordOrderRefund({
      orderId: id,
      adminId: admin.id,
      amount: record.amount,
      reason: typeof record.reason === 'string' ? record.reason : '',
      restock: Boolean(record.restock),
      idempotencyKey: typeof record.idempotencyKey === 'string' ? record.idempotencyKey : null,
    });
    await logActivity({
      adminId: admin.id,
      action: 'ORDER_REFUND_RECORDED',
      resourceType: 'Order',
      resourceId: id,
      summary: `تسجيل استرداد ${moneyText(refund.amount)} EGP للطلب`,
      metadata: { refundId: refund.id, amount: moneyText(refund.amount), reason: refund.reason, restock: refund.restock },
    });
    return NextResponse.json({
      ok: true,
      refund: {
        id: refund.id,
        orderId: refund.orderId,
        amount: moneyText(refund.amount),
        reason: refund.reason,
        restock: refund.restock,
        createdAt: refund.createdAt,
      },
    });
  } catch (error) {
    if (error instanceof FinanceError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error('order refund failed', error);
    return NextResponse.json({ ok: false, error: 'تعذر تسجيل الاسترداد' }, { status: 500 });
  }
}
