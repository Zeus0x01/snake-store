import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { deleteOrderPermanently, getOrderById, OrderServiceError } from '@/server/orders';
import { getOrderRisk, listExchanges, listReturns } from '@/server/operations';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { admin, response } = await requireAdminApi('orders.view');
  if (!admin) return response;
  const { id } = await ctx.params;
  const order = await getOrderById(id);
  if (!order) return NextResponse.json({ ok: false, error: 'الطلب غير موجود' }, { status: 404 });
  const { accessToken: _accessToken, ...safe } = order;
  void _accessToken;
  const [risk, returns, exchanges] = await Promise.all([
    getOrderRisk(id).catch(() => null),
    listReturns({ orderId: id, limit: 20 }).catch(() => []),
    listExchanges({ orderId: id, limit: 20 }).catch(() => []),
  ]);
  return NextResponse.json({ ok: true, order: safe, risk, returns, exchanges });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;
  const { id } = await ctx.params;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const result = await deleteOrderPermanently({ orderId: id, adminId: admin.id, restock: Boolean(body.restock) });
    await logActivity({
      adminId: admin.id,
      action: 'ORDER_DELETED',
      resourceType: 'Order',
      resourceId: id,
      summary: `حذف الطلب ${result.order.number} نهائيًا`,
      metadata: {
        number: result.order.number,
        status: result.order.status,
        paymentStatus: result.order.paymentStatus,
        total: result.order.total,
        customerName: result.order.customerName,
        restocked: result.restocked,
      },
    });
    return NextResponse.json({ ok: true, deleted: true, restocked: result.restocked });
  } catch (e) {
    if (e instanceof OrderServiceError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    }
    console.error('admin order delete failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حذف الطلب' }, { status: 500 });
  }
}
