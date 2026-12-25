import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import {
  FULFILLMENT_STATUSES,
  canTransition,
  fulfillmentForStatus,
  isOrderStatus,
  isPaymentStatus,
  statusLabel,
} from '@/lib/order-status';
import { getSetting, DEFAULT_ORDERS, DEFAULT_FINANCE } from '@/server/settings';
import {
  createNotification,
  notifyLowStock,
  notifyOrderRequiresAttention,
  notifyPaymentVerificationRequired,
} from '@/server/notifications';
import { dec, roundMoney } from '@/lib/decimal';
import { dispatchAutomationTrigger } from '@/server/automations';
import { releaseDiscountRedemption } from '@/lib/discounts';

export class OrderServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function getOrderById(id: string) {
  return prisma.order.findUnique({
    where: { id },
    include: {
      items: true,
      events: { orderBy: { createdAt: 'desc' }, include: { admin: { select: { id: true, name: true, role: true } } } },
      adminNotes: { orderBy: { createdAt: 'desc' }, include: { admin: { select: { id: true, name: true } } } },
      paymentSubmissions: { orderBy: { createdAt: 'desc' }, include: { verifiedBy: { select: { name: true } } } },
      refunds: { orderBy: { createdAt: 'desc' } },
      customer: true,
    },
  });
}

export async function addOrderNote(orderId: string, adminId: string, body: string) {
  const text = body.trim();
  if (!text) throw new OrderServiceError('الملاحظة فارغة');
  if (text.length > 2000) throw new OrderServiceError('الملاحظة طويلة جدًا');
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!order) throw new OrderServiceError('الطلب غير موجود', 404);
  const note = await prisma.orderNote.create({
    data: { orderId, adminId, body: text },
    include: { admin: { select: { id: true, name: true } } },
  });
  await prisma.orderEvent.create({
    data: {
      orderId,
      type: 'INTERNAL_NOTE',
      visibility: 'INTERNAL',
      actorType: 'ADMIN',
      adminId,
      note: text,
    },
  });
  return note;
}

export async function deleteOrderPermanently(input: {
  orderId: string;
  adminId: string;
  restock?: boolean;
}) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: { items: true },
  });
  if (!order) throw new OrderServiceError('الطلب غير موجود', 404);

  let restocked = false;
  await prisma.$transaction(
    async (tx) => {
      if (input.restock && !order.restockedAt) {
        await restoreStockForOrder(tx, order, 'ORDER_CANCELLED', input.adminId);
        restocked = true;
      }
      await releaseDiscountRedemption(tx, order.id);
      await tx.orderReturnItem.deleteMany({ where: { return: { orderId: order.id } } });
      await tx.orderExchange.deleteMany({ where: { orderId: order.id } });
      await tx.orderReturn.deleteMany({ where: { orderId: order.id } });
      await tx.refund.deleteMany({ where: { orderId: order.id } });
      await tx.notification.deleteMany({ where: { relatedOrderId: order.id } });
      await tx.internalTask.updateMany({ where: { orderId: order.id }, data: { orderId: null } });
      await tx.abandonedCart.updateMany({ where: { recoveredOrderId: order.id }, data: { recoveredOrderId: null } });
      await tx.order.delete({ where: { id: order.id } });
    },
    { timeout: 30000 },
  );

  return { order, restocked };
}

export async function restoreStockForOrder(
  tx: Prisma.TransactionClient,
  order: { id: string; items: { id: number; productId: string; size: string; qty: number }[] },
  reason: 'ORDER_CANCELLED' | 'RETURN_RESTOCK' | 'REFUND_RESTOCK',
  adminId: string,
) {
  const prefix = reason === 'ORDER_CANCELLED' ? 'order-cancel' : reason === 'REFUND_RESTOCK' ? 'refund-restock' : 'order-return';
  for (const item of order.items) {
    const key = `${prefix}:${order.id}:${item.id}`;
    const existing = await tx.inventoryMovement.findUnique({ where: { idempotencyKey: key } });
    if (existing) continue;
    const variant = await tx.sizeStock.findUnique({
      where: { productId_size: { productId: item.productId, size: item.size } },
    });
    if (!variant) continue;
    const previousQty = variant.stock;
    const newQty = previousQty + item.qty;
    await tx.sizeStock.update({ where: { id: variant.id }, data: { stock: newQty } });
    await tx.inventoryMovement.create({
      data: {
        productId: item.productId,
        variantId: variant.id,
        size: item.size,
        delta: item.qty,
        previousQty,
        newQty,
        reason,
        referenceType: 'ORDER',
        referenceId: order.id,
        adminId,
        idempotencyKey: key,
        note:
          reason === 'ORDER_CANCELLED'
            ? 'إرجاع مخزون بعد إلغاء الطلب'
            : reason === 'REFUND_RESTOCK'
              ? 'إرجاع مخزون بعد استرداد كامل'
              : 'إرجاع مخزون بعد المرتجع',
      },
    });
  }
}

export type OrderUpdateInput = {
  orderId: string;
  adminId: string;
  status?: string;
  paymentStatus?: string;
  fulfillmentStatus?: string;
  paymentRef?: string | null;
  shippingProvider?: string | null;
  trackingNumber?: string | null;
  shippingCost?: number | null;
  dispatchDate?: string | null;
  estimatedDelivery?: string | null;
  deliveryNotes?: string | null;
  overrideReason?: string | null;
  internalNote?: string | null;
  restock?: boolean;
};

export async function updateOrder(input: OrderUpdateInput) {
  const order = await prisma.order.findUnique({ where: { id: input.orderId }, include: { items: true } });
  if (!order) throw new OrderServiceError('الطلب غير موجود', 404);

  const nextStatus = input.status ? String(input.status).toUpperCase() : undefined;
  const nextPayment = input.paymentStatus ? String(input.paymentStatus).toUpperCase() : undefined;
  const nextFulfillment = input.fulfillmentStatus ? String(input.fulfillmentStatus).toUpperCase() : undefined;
  const overrideReason = input.overrideReason?.trim() || '';
  const settings = await getSetting<typeof DEFAULT_ORDERS>('orders');

  if (nextStatus && !isOrderStatus(nextStatus)) throw new OrderServiceError('حالة الطلب غير صالحة');
  if (nextPayment && !isPaymentStatus(nextPayment)) throw new OrderServiceError('حالة الدفع غير صالحة');
  if (nextFulfillment && !(FULFILLMENT_STATUSES as readonly string[]).includes(nextFulfillment)) {
    throw new OrderServiceError('حالة التجهيز غير صالحة');
  }

  const statusChanged = nextStatus !== undefined && nextStatus !== order.status;
  if (statusChanged && !canTransition(order.status, nextStatus!) && !overrideReason) {
    throw new OrderServiceError(
      `لا يمكن تحويل الطلب من «${statusLabel(order.status)}» إلى «${statusLabel(nextStatus!)}» بدون سبب تجاوز`,
      409,
    );
  }

  let effectiveStatus = nextStatus;
  let effectivePayment = nextPayment;
  if (
    effectivePayment === 'PAID' &&
    effectiveStatus === undefined &&
    ['AWAITING_PAYMENT', 'PLACED'].includes(order.status) &&
    canTransition(order.status, 'CONFIRMED')
  ) {
    effectiveStatus = 'CONFIRMED';
  }

  const now = new Date();
  const data: Record<string, unknown> = {};
  if (input.paymentRef !== undefined) data.paymentRef = input.paymentRef || null;
  if (input.shippingProvider !== undefined) data.shippingProvider = input.shippingProvider || null;
  if (input.trackingNumber !== undefined) data.trackingNumber = input.trackingNumber || null;
  if (input.shippingCost !== undefined) data.shippingCost = input.shippingCost;
  if (input.dispatchDate !== undefined) data.dispatchDate = input.dispatchDate ? new Date(input.dispatchDate) : null;
  if (input.estimatedDelivery !== undefined)
    data.estimatedDelivery = input.estimatedDelivery ? new Date(input.estimatedDelivery) : null;
  if (input.deliveryNotes !== undefined) data.deliveryNotes = input.deliveryNotes || null;

  const events: { type: string; fromStatus?: string; toStatus?: string; previousValue?: string; newValue?: string; note?: string; visibility: string }[] = [];

  if (effectiveStatus) {
    if (effectiveStatus !== order.status) {
      data.status = effectiveStatus;
      const mappedFulfillment = fulfillmentForStatus(effectiveStatus);
      if (mappedFulfillment && input.fulfillmentStatus === undefined) data.fulfillmentStatus = mappedFulfillment;
      if (effectiveStatus === 'CANCELLED') {
        data.cancelledAt = now;
        data.cancelReason = overrideReason || null;
      }
      if (effectiveStatus === 'RETURNED') data.returnedAt = now;
      if (effectiveStatus === 'REFUNDED') data.refundedAt = now;
      events.push({
        type: 'STATUS_CHANGED',
        fromStatus: order.status,
        toStatus: effectiveStatus,
        note: overrideReason || undefined,
        visibility: 'CUSTOMER',
      });
      if (overrideReason) {
        events.push({
          type: 'STATUS_OVERRIDE',
          fromStatus: order.status,
          toStatus: effectiveStatus,
          note: overrideReason,
          visibility: 'INTERNAL',
        });
      }
    }
  }

  if (effectivePayment && effectivePayment !== order.paymentStatus) {
    data.paymentStatus = effectivePayment;
    if (effectivePayment === 'PAID') {
      data.paymentVerifiedAt = now;
      data.paymentVerifiedById = input.adminId;
      data.collectedAt = order.collectedAt ?? now;
      if (order.paymentFee === null) {
        const financeSettings = await getSetting<typeof DEFAULT_FINANCE>('finance');
        const feePercent = dec(String(financeSettings.paymentFeePercent || '0'));
        const feeFixed = dec(String(financeSettings.paymentFeeFixed || '0'));
        const computedFee = roundMoney(dec(order.total).times(feePercent).div(100).plus(feeFixed));
        data.paymentFee = computedFee.isNegative() ? dec(0) : computedFee;
      }
    }
    events.push({
      type: 'PAYMENT_STATUS_CHANGED',
      previousValue: order.paymentStatus,
      newValue: effectivePayment,
      visibility: 'CUSTOMER',
    });
  }

  if (nextFulfillment) {
    if (nextFulfillment !== order.fulfillmentStatus) {
      data.fulfillmentStatus = nextFulfillment;
      events.push({
        type: 'FULFILLMENT_CHANGED',
        previousValue: order.fulfillmentStatus,
        newValue: nextFulfillment,
        visibility: 'INTERNAL',
      });
    }
  }

  const shippingFieldChanged =
    (input.shippingProvider !== undefined && (input.shippingProvider || null) !== order.shippingProvider) ||
    (input.trackingNumber !== undefined && (input.trackingNumber || null) !== order.trackingNumber) ||
    (input.dispatchDate !== undefined && String(input.dispatchDate || '') !== (order.dispatchDate ? order.dispatchDate.toISOString() : '')) ||
    (input.estimatedDelivery !== undefined && String(input.estimatedDelivery || '') !== (order.estimatedDelivery ? order.estimatedDelivery.toISOString() : ''));
  if (shippingFieldChanged) {
    events.push({ type: 'SHIPPING_UPDATED', newValue: input.trackingNumber || input.shippingProvider || '', visibility: 'CUSTOMER' });
  }

  const shouldRestore =
    settings.restoreStockOnCancel !== false && order.status !== 'CANCELLED' && effectiveStatus === 'CANCELLED' && !order.restockedAt;
  const shouldRestockReturn =
    Boolean(input.restock) && (effectiveStatus === 'RETURNED' || effectiveStatus === 'REFUNDED') && !order.restockedAt && !shouldRestore;

  const updated = await prisma.$transaction(async (tx) => {
    if (effectiveStatus === 'CANCELLED') {
      await releaseDiscountRedemption(tx, order.id);
    }
    if (shouldRestore || shouldRestockReturn) {
      await restoreStockForOrder(
        tx,
        order,
        shouldRestore ? 'ORDER_CANCELLED' : 'RETURN_RESTOCK',
        input.adminId,
      );
      if (shouldRestore || shouldRestockReturn) data.restockedAt = now;
    }
    if (events.length) {
      await tx.orderEvent.createMany({
        data: events.map((e) => ({
          orderId: order.id,
          type: e.type,
          fromStatus: e.fromStatus || null,
          toStatus: e.toStatus || null,
          previousValue: e.previousValue || null,
          newValue: e.newValue || null,
          note: e.note || null,
          visibility: e.visibility,
          actorType: 'ADMIN',
          adminId: input.adminId,
        })),
      });
    }
    if (input.internalNote && input.internalNote.trim()) {
      await tx.orderNote.create({ data: { orderId: order.id, adminId: input.adminId, body: input.internalNote.trim() } });
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          type: 'INTERNAL_NOTE',
          visibility: 'INTERNAL',
          actorType: 'ADMIN',
          adminId: input.adminId,
          note: input.internalNote.trim(),
        },
      });
    }
    return tx.order.update({ where: { id: order.id }, data: data as never, include: { items: true } });
  });

  const paymentChanged = Boolean(effectivePayment && effectivePayment !== order.paymentStatus);
  const cancelledNow = effectiveStatus === 'CANCELLED' && effectiveStatus !== order.status;
  const returnedNow = effectiveStatus === 'RETURNED' && effectiveStatus !== order.status;
  if (paymentChanged && effectivePayment === 'PAID') {
    await createNotification({
      type: 'PAYMENT_VERIFIED',
      category: 'payments',
      title: `تم تأكيد الدفع — ${order.number}`,
      body: `تم توثيق دفع الطلب ${order.number} بمبلغ ${order.total} EGP.`,
      relatedOrderId: order.id,
      dedupeKey: `payment-verified:${order.id}`,
      push: {
        title: `تم تأكيد الدفع — ${order.number}`,
        body: `تم توثيق دفع الطلب ${order.number} بمبلغ ${order.total} EGP.`,
        url: `/admin/orders/${order.id}`,
        data: { orderId: order.id },
      },
    });
  }
  if (cancelledNow) {
    await createNotification({
      type: 'ORDER_CANCELLED',
      category: 'orders',
      title: `تم إلغاء الطلب — ${order.number}`,
      body: `تم إلغاء الطلب ${order.number}${overrideReason ? `: ${overrideReason}` : ''}`,
      relatedOrderId: order.id,
      dedupeKey: `order-cancelled:${order.id}`,
      push: {
        title: `تم إلغاء الطلب — ${order.number}`,
        body: `تم إلغاء الطلب ${order.number}.`,
        url: `/admin/orders/${order.id}`,
        data: { orderId: order.id },
      },
    });
  }
  if (paymentChanged && effectivePayment === 'UNDER_VERIFICATION') {
    await notifyPaymentVerificationRequired({ id: order.id, number: order.number, status: effectivePayment });
  }
  if (paymentChanged && (effectivePayment === 'FAILED' || effectivePayment === 'REJECTED') && !cancelledNow) {
    await notifyOrderRequiresAttention(
      { id: order.id, number: order.number, status: effectivePayment },
      effectivePayment === 'FAILED' ? 'فشل تأكيد الدفع — راجع الطلب.' : 'تم رفض الدفع — راجع الطلب.',
    );
  }
  if (returnedNow) {
    await notifyOrderRequiresAttention(
      { id: order.id, number: order.number, status: 'RETURNED' },
      'تم تسجيل الطلب كمرتجع — راجع المخزون والتسوية.',
    );
  }
  if (effectivePayment === 'PAID' && order.status === 'AWAITING_PAYMENT') {
    // Payment verification may also trigger an event on the order timeline.
    await prisma.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'PAYMENT_VERIFIED',
        actorType: 'ADMIN',
        adminId: input.adminId,
        visibility: 'CUSTOMER',
      },
    });
  }

  // Automation triggers — only on actual transitions; dispatch never throws.
  const automationPayload = {
    orderId: order.id,
    orderNumber: order.number,
    total: Number(order.total) || 0,
    paymentMethod: order.paymentMethod,
    paymentStatus: effectivePayment || order.paymentStatus,
    orderStatus: effectiveStatus || order.status,
    customerId: order.customerId || null,
    items: order.items.map((it) => ({ productId: it.productId, size: it.size, qty: it.qty })),
  };
  if (paymentChanged && effectivePayment === 'PAID') {
    await dispatchAutomationTrigger('PAYMENT_VERIFIED', `order.payment.verified:${order.id}`, automationPayload);
  }
  if (effectiveStatus === 'DELIVERED' && order.status !== 'DELIVERED') {
    await dispatchAutomationTrigger('ORDER_DELIVERED', `order.delivered:${order.id}`, automationPayload);
  }
  if (cancelledNow) {
    await dispatchAutomationTrigger('ORDER_CANCELLED', `order.cancelled:${order.id}`, automationPayload);
  }

  return updated;
}

export async function recordInventoryAdjustment(input: {
  productId: string;
  size: string;
  newStock: number;
  reason: string;
  note?: string | null;
  adminId: string;
  referenceType?: string | null;
  referenceId?: string | null;
}) {
  if (!Number.isFinite(input.newStock) || input.newStock < 0 || input.newStock > 99999) {
    throw new OrderServiceError('قيمة المخزون غير صالحة');
  }
  const result = await prisma.$transaction(async (tx) => {
    const variant = await tx.sizeStock.findUnique({
      where: { productId_size: { productId: input.productId, size: input.size } },
    });
    if (!variant) throw new OrderServiceError('المقاس غير موجود', 404);
    const product = await tx.product.findUnique({
      where: { id: input.productId },
      select: { name: true, lowStockLimit: true },
    });
    const next = Math.floor(input.newStock);
    const previousQty = variant.stock;
    const delta = next - previousQty;
    const updated = await tx.sizeStock.update({ where: { id: variant.id }, data: { stock: next } });
    if (delta !== 0) {
      await tx.inventoryMovement.create({
        data: {
          productId: input.productId,
          variantId: variant.id,
          size: input.size,
          delta,
          previousQty,
          newQty: next,
          reason: input.reason || 'MANUAL_CORRECTION',
          referenceType: input.referenceType || null,
          referenceId: input.referenceId || null,
          note: input.note || null,
          adminId: input.adminId,
        },
      });
    }
    return {
      updated,
      next,
      delta,
      productName: product?.name || '',
      lowStockLimit: product?.lowStockLimit ?? 3,
    };
  });

  const threshold = Math.max(0, Math.min(999, Math.floor(Number(result.lowStockLimit ?? 3))));
  if (result.delta !== 0 && result.productName && result.next <= threshold) {
    await notifyLowStock(input.productId, result.productName, input.size, result.next);
    await dispatchAutomationTrigger('STOCK_BELOW_THRESHOLD', undefined, {
      productId: input.productId,
      productName: result.productName,
      size: input.size,
      quantity: result.next,
      threshold,
    });
  }
  return result.updated;
}
