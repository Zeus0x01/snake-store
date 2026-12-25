import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import {
  OperationsError,
  createExchange,
  listExchanges,
  updateExchange,
} from '@/server/operations';
import type { ExchangeAction } from '@/lib/operations';

export const dynamic = 'force-dynamic';

const ACTIONS: ExchangeAction[] = ['approve', 'ship', 'complete', 'cancel'];

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('orders.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const exchanges = await listExchanges({
    status: url.searchParams.get('status') || '',
    orderId: url.searchParams.get('orderId') || undefined,
    limit: Number(url.searchParams.get('limit') || 100),
  });
  return NextResponse.json({ ok: true, exchanges });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;
  const limited = await rateLimit(`operations:exchanges:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const items = Array.isArray(body.items)
      ? body.items.map((it) => {
          const row = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
          return {
            productId: String(row.productId || ''),
            size: String(row.size || ''),
            quantity: Number(row.quantity),
          };
        })
      : [];
    const created = await createExchange(admin.id, {
      orderId: String(body.orderId || ''),
      returnId: body.returnId ? String(body.returnId) : null,
      reason: body.reason ? String(body.reason) : null,
      note: body.note ? String(body.note) : null,
      items,
    });
    return NextResponse.json({ ok: true, exchange: created }, { status: 201 });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('exchange create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تسجيل الاستبدال' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;
  const limited = await rateLimit(`operations:exchanges:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '').trim();
  const action = String(body.action || '').trim().toLowerCase() as ExchangeAction;
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الاستبدال مطلوب' }, { status: 400 });
  if (!ACTIONS.includes(action)) return NextResponse.json({ ok: false, error: 'إجراء غير معروف' }, { status: 400 });

  try {
    const updated = await updateExchange(admin.id, id, action, body.note ? String(body.note) : null);
    return NextResponse.json({ ok: true, exchange: updated });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('exchange update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث الاستبدال' }, { status: 500 });
  }
}
