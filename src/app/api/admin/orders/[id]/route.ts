import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { getOrderById } from '@/server/orders';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { admin, response } = await requireAdminApi('orders.view');
  if (!admin) return response;
  const { id } = await ctx.params;
  const order = await getOrderById(id);
  if (!order) return NextResponse.json({ ok: false, error: 'الطلب غير موجود' }, { status: 404 });
  const { accessToken: _accessToken, ...safe } = order;
  void _accessToken;
  return NextResponse.json({ ok: true, order: safe });
}
