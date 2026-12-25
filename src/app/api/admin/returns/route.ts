import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import {
  OperationsError,
  createReturn,
  listReturns,
  updateReturn,
  type ReturnItemInput,
} from '@/server/operations';
import { canTransitionReturn, type ReturnAction } from '@/lib/operations';

export const dynamic = 'force-dynamic';

const ACTIONS: ReturnAction[] = ['approve', 'reject', 'receive', 'complete', 'cancel'];

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('orders.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || '';
  if (status && status !== 'ALL' && !canTransitionReturn(status, 'approve') && !['APPROVED', 'RECEIVED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'REQUESTED'].includes(status)) {
    return NextResponse.json({ ok: false, error: 'حالة المرتجع غير صالحة' }, { status: 400 });
  }
  const returns = await listReturns({
    status,
    orderId: url.searchParams.get('orderId') || undefined,
    limit: Number(url.searchParams.get('limit') || 100),
  });
  return NextResponse.json({ ok: true, returns });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;
  const limited = await rateLimit(`operations:returns:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const items: ReturnItemInput[] = Array.isArray(body.items)
      ? body.items.map((it) => {
          const row = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
          return {
            orderItemId: Number(row.orderItemId),
            quantity: Number(row.quantity),
            condition: row.condition ? String(row.condition) : null,
            restock: Boolean(row.restock),
          };
        })
      : [];
    const created = await createReturn(admin.id, {
      orderId: String(body.orderId || ''),
      reason: String(body.reason || ''),
      note: body.note ? String(body.note) : null,
      shippingProviderId: body.shippingProviderId ? String(body.shippingProviderId) : null,
      trackingNumber: body.trackingNumber ? String(body.trackingNumber) : null,
      items,
    });
    return NextResponse.json({ ok: true, return: created }, { status: 201 });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('return create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تسجيل المرتجع' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;
  const limited = await rateLimit(`operations:returns:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '').trim();
  const action = String(body.action || '').trim().toLowerCase() as ReturnAction;
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المرتجع مطلوب' }, { status: 400 });
  if (!ACTIONS.includes(action)) return NextResponse.json({ ok: false, error: 'إجراء غير معروف' }, { status: 400 });

  try {
    const updated = await updateReturn(admin.id, id, action, body.note ? String(body.note) : null);
    return NextResponse.json({ ok: true, return: updated });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('return update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث المرتجع' }, { status: 500 });
  }
}
