import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { OrderServiceError, deleteOrderPermanently, updateOrder } from '@/server/orders';
import { syncManualPaymentDecision } from '@/server/payment-telegram';
import {
  FULFILLMENT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  bulkOrderUpdatePayload,
} from '@/lib/order-status';

export const dynamic = 'force-dynamic';

function csvEscape(value: unknown) {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('orders.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const status = (url.searchParams.get('status') || '').trim().toUpperCase();
  const paymentStatus = (url.searchParams.get('paymentStatus') || '').trim().toUpperCase();
  const paymentReview = url.searchParams.get('paymentReview') === '1';
  const fulfillmentStatus = (url.searchParams.get('fulfillmentStatus') || '').trim().toUpperCase();
  const paymentMethod = (url.searchParams.get('paymentMethod') || '').trim().toUpperCase();
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const productId = url.searchParams.get('productId') || '';
  const customerId = url.searchParams.get('customerId') || '';
  const sort = url.searchParams.get('sort') || 'newest';
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));
  const format = url.searchParams.get('format');

  const where: Record<string, unknown> = {};
  if (status && status !== 'ALL') where.status = status;
  if (paymentStatus && paymentStatus !== 'ALL') where.paymentStatus = paymentStatus;
  else if (paymentReview) where.paymentStatus = { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] };
  if (fulfillmentStatus && fulfillmentStatus !== 'ALL') where.fulfillmentStatus = fulfillmentStatus;
  if (paymentMethod && paymentMethod !== 'ALL') where.paymentMethod = paymentMethod;
  if (customerId) where.customerId = customerId;
  if (productId) where.items = { some: { productId } };
  if (from || to) {
    const createdAt: Record<string, Date> = {};
    if (from) createdAt.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      createdAt.lte = end;
    }
    where.createdAt = createdAt;
  }
  if (q) {
    where.OR = [
      { number: { contains: q, mode: 'insensitive' } },
      { customerName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q } },
      { email: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
    ];
  }

  const orderBy =
    sort === 'oldest'
      ? { createdAt: 'asc' as const }
      : sort === 'total-desc'
        ? { total: 'desc' as const }
        : sort === 'total-asc'
          ? { total: 'asc' as const }
          : { createdAt: 'desc' as const };

  if (format === 'csv') {
    const rows = await prisma.order.findMany({
      where: where as never,
      orderBy,
      include: { items: true },
      take: 5000,
    });
    const header = [
      'Order Number',
      'Date',
      'Customer',
      'Phone',
      'City',
      'Total',
      'Payment Method',
      'Payment Status',
      'Order Status',
      'Fulfillment Status',
      'Tracking Number',
      'Items',
    ];
    const lines = [
      header.map(csvEscape).join(','),
      ...rows.map((o) =>
        [
          o.number,
          o.createdAt.toISOString(),
          o.customerName,
          o.phone,
          o.city,
          o.total,
          PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod,
          PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus,
          ORDER_STATUS_LABELS[o.status] || o.status,
          FULFILLMENT_STATUS_LABELS[o.fulfillmentStatus] || o.fulfillmentStatus,
          o.trackingNumber || '',
          o.items.map((it) => `${it.name} (${it.size}) x${it.qty}`).join(' | '),
        ]
          .map(csvEscape)
          .join(','),
      ),
    ];
    return new Response('\uFEFF' + lines.join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="snake-orders-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  const [total, orders] = await Promise.all([
    prisma.order.count({ where: where as never }),
    prisma.order.findMany({
      where: where as never,
      orderBy,
      include: { items: true },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return NextResponse.json({
    ok: true,
    orders,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  if (Array.isArray(body.ids) && body.ids.length) {
    const ids = body.ids.map(String).slice(0, 100);
    const patch = (body.patch && typeof body.patch === 'object' ? body.patch : {}) as Record<string, unknown>;
    const bulkPatch = bulkOrderUpdatePayload(patch);
    if (!['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(String(bulkPatch.status || ''))) {
      return NextResponse.json({ ok: false, error: 'حالة التحديث الجماعي غير مسموحة' }, { status: 400 });
    }
    const results: string[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const id of ids) {
      try {
        const updated = await updateOrder({
          orderId: id,
          adminId: admin.id,
          status: bulkPatch.status,
        });
        results.push(updated.id);
      } catch (e) {
        failed.push({ id, error: e instanceof Error ? e.message : 'فشل التحديث' });
      }
    }
    await logActivity({
      adminId: admin.id,
      action: 'ORDERS_BULK_UPDATED',
      resourceType: 'Order',
      summary: `تحديث جماعي لـ ${results.length} طلب إلى ${String(bulkPatch.status)}`,
      metadata: { ids, failed },
    });
    return NextResponse.json({ ok: true, updated: results, failed });
  }

  const id = String(body.id || body.orderId || '');
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الطلب مطلوب' }, { status: 400 });

  try {
    const before = await prisma.order.findUnique({
      where: { id },
      select: { status: true, paymentStatus: true, number: true, shippingCost: true, collectedAt: true, paymentFee: true },
    });
    const order = await updateOrder({
      orderId: id,
      adminId: admin.id,
      status: body.status === undefined ? undefined : String(body.status),
      paymentStatus: body.paymentStatus === undefined ? undefined : String(body.paymentStatus),
      fulfillmentStatus: body.fulfillmentStatus === undefined ? undefined : String(body.fulfillmentStatus),
      paymentRef: body.paymentRef === undefined ? undefined : String(body.paymentRef || ''),
      shippingProvider: body.shippingProvider === undefined ? undefined : String(body.shippingProvider || ''),
      trackingNumber: body.trackingNumber === undefined ? undefined : String(body.trackingNumber || ''),
      shippingCost: body.shippingCost === undefined ? undefined : body.shippingCost === null || body.shippingCost === '' ? null : Number(body.shippingCost),
      dispatchDate: body.dispatchDate === undefined ? undefined : String(body.dispatchDate || ''),
      estimatedDelivery: body.estimatedDelivery === undefined ? undefined : String(body.estimatedDelivery || ''),
      deliveryNotes: body.deliveryNotes === undefined ? undefined : String(body.deliveryNotes || ''),
      overrideReason: body.overrideReason === undefined ? undefined : String(body.overrideReason || ''),
      internalNote: body.internalNote === undefined ? undefined : String(body.internalNote || ''),
      restock: Boolean(body.restock),
    });
    const requestedPayment = body.paymentStatus === undefined ? null : String(body.paymentStatus).toUpperCase();
    if (requestedPayment === 'PAID' || requestedPayment === 'REJECTED') {
      try {
        await syncManualPaymentDecision(id, requestedPayment, {
          adminId: admin.id,
          reason: String(body.overrideReason || body.internalNote || ''),
          previousPaymentStatus: before?.paymentStatus || null,
        });
      } catch (e) {
        console.error('manual payment sync failed', e instanceof Error ? e.message : 'unknown');
      }
    }
    await logActivity({
      adminId: admin.id,
      action: 'ORDER_UPDATED',
      resourceType: 'Order',
      resourceId: id,
      summary: `تحديث الطلب ${before?.number || id}`,
      metadata: {
        before: {
          ...before,
          paymentFee: before?.paymentFee == null ? null : before.paymentFee.toString(),
        },
        after: {
          status: order.status,
          paymentStatus: order.paymentStatus,
          fulfillmentStatus: order.fulfillmentStatus,
          shippingCost: order.shippingCost,
          collectedAt: order.collectedAt,
          paymentFee: order.paymentFee == null ? null : order.paymentFee.toString(),
          restockedAt: order.restockedAt,
        },
      },
    });
    return NextResponse.json({ ok: true, order });
  } catch (e) {
    if (e instanceof OrderServiceError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    }
    console.error('admin order update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث الطلب' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('orders.edit');
  if (!admin) return response;
  const limited = await rateLimit(`orders-delete:${admin.id}`, 30, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const singleId = typeof body.id === 'string' ? body.id.trim() : '';
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.map(String).filter(Boolean))].slice(0, 100)
    : singleId
      ? [singleId]
      : [];
  if (!ids.length) return NextResponse.json({ ok: false, error: 'معرّف الطلب مطلوب' }, { status: 400 });
  const restock = Boolean(body.restock);

  const deleted: { id: string; number: string; restocked: boolean }[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of ids) {
    try {
      const result = await deleteOrderPermanently({ orderId: id, adminId: admin.id, restock });
      deleted.push({ id: result.order.id, number: result.order.number, restocked: result.restocked });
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
    } catch (e) {
      if (e instanceof OrderServiceError) failed.push({ id, error: e.message });
      else {
        console.error('admin order delete failed', e);
        failed.push({ id, error: 'تعذّر حذف الطلب' });
      }
    }
  }

  if (!deleted.length) {
    return NextResponse.json({ ok: false, error: failed[0]?.error || 'تعذّر حذف الطلب', failed }, { status: 400 });
  }
  return NextResponse.json({ ok: true, deleted, failed });
}
