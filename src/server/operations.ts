import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { encryptSecret } from '@/lib/secrets';
import {
  canTransitionExchange,
  canTransitionReturn,
  computeOrderRisk,
  exchangeStockKey,
  nextExchangeStatus,
  nextReturnStatus,
  renderShippingLabelHtml,
  returnRefundKey,
  returnRestockKey,
  trackingUrl,
  type ExchangeAction,
  type OrderRisk,
  type ReturnAction,
} from '@/lib/operations';

export class OperationsError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function isUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// ---------------------------------------------------------------------------
// Shipping providers
// ---------------------------------------------------------------------------

export type ShippingProviderView = {
  id: string;
  name: string;
  code: string;
  mode: string;
  active: boolean;
  trackingUrlTemplate: string | null;
  apiBaseUrl: string | null;
  notes: string | null;
  lastError: string | null;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toProviderView(row: {
  id: string;
  name: string;
  code: string;
  mode: string;
  active: boolean;
  trackingUrlTemplate: string | null;
  apiBaseUrl: string | null;
  apiKeyEnc: string | null;
  apiSecretEnc: string | null;
  notes: string | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ShippingProviderView {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    mode: row.mode,
    active: row.active,
    trackingUrlTemplate: row.trackingUrlTemplate,
    apiBaseUrl: row.apiBaseUrl,
    notes: row.notes,
    lastError: row.lastError,
    hasApiKey: Boolean(row.apiKeyEnc),
    hasApiSecret: Boolean(row.apiSecretEnc),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listShippingProviders(): Promise<ShippingProviderView[]> {
  const rows = await prisma.shippingProvider.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  return rows.map(toProviderView);
}

export type ShippingProviderInput = {
  id?: string | null;
  name: string;
  code: string;
  mode?: string | null;
  active?: boolean;
  trackingUrlTemplate?: string | null;
  apiBaseUrl?: string | null;
  apiKey?: string | null;
  apiSecret?: string | null;
  clearApiKey?: boolean;
  clearApiSecret?: boolean;
  notes?: string | null;
};

function normalizeProviderCode(value: string): string {
  const code = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (code.length < 2) throw new OperationsError('كود المزود غير صالح (2 أحرف على الأقل)');
  return code;
}

function validateProviderUrls(input: { trackingUrlTemplate?: string | null; apiBaseUrl?: string | null }) {
  if (input.trackingUrlTemplate && input.trackingUrlTemplate.trim()) {
    const tpl = input.trackingUrlTemplate.trim();
    if (!/^https?:\/\//i.test(tpl)) throw new OperationsError('قالب رابط التتبع يجب أن يبدأ بـ http(s)');
    if (!tpl.includes('{tracking}')) throw new OperationsError('قالب رابط التتبع يجب أن يحتوي على {tracking}');
    if (tpl.length > 500) throw new OperationsError('قالب رابط التتبع طويل جدًا');
  }
  if (input.apiBaseUrl && input.apiBaseUrl.trim()) {
    const base = input.apiBaseUrl.trim();
    if (!/^https?:\/\//i.test(base)) throw new OperationsError('رابط API يجب أن يبدأ بـ http(s)');
    if (base.length > 500) throw new OperationsError('رابط API طويل جدًا');
  }
}

export async function upsertShippingProvider(
  adminId: string,
  input: ShippingProviderInput,
): Promise<ShippingProviderView> {
  const name = String(input.name || '').trim();
  if (name.length < 2 || name.length > 100) throw new OperationsError('اسم المزود يجب أن يكون بين 2 و 100 حرف');
  const code = normalizeProviderCode(input.code || name);
  const mode = ['MANUAL', 'API'].includes(String(input.mode || '').toUpperCase())
    ? String(input.mode).toUpperCase()
    : 'MANUAL';
  const trackingUrlTemplate = input.trackingUrlTemplate ? input.trackingUrlTemplate.trim() || null : null;
  const apiBaseUrl = input.apiBaseUrl ? input.apiBaseUrl.trim() || null : null;
  validateProviderUrls({ trackingUrlTemplate, apiBaseUrl });

  const data: Prisma.ShippingProviderUncheckedCreateInput = {
    name,
    code,
    mode,
    active: input.active === undefined ? true : Boolean(input.active),
    trackingUrlTemplate,
    apiBaseUrl,
    notes: input.notes ? String(input.notes).slice(0, 2000) : null,
    updatedById: adminId,
  };

  const existing = input.id ? await prisma.shippingProvider.findUnique({ where: { id: input.id } }) : null;
  if (input.id && !existing) throw new OperationsError('مزود الشحن غير موجود', 404);

  if (input.clearApiKey) data.apiKeyEnc = null;
  if (input.clearApiSecret) data.apiSecretEnc = null;
  if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    data.apiKeyEnc = encryptSecret(input.apiKey.trim());
  }
  if (typeof input.apiSecret === 'string' && input.apiSecret.trim()) {
    data.apiSecretEnc = encryptSecret(input.apiSecret.trim());
  }

  let saved;
  try {
    if (existing) {
      saved = await prisma.shippingProvider.update({ where: { id: existing.id }, data });
    } else {
      saved = await prisma.shippingProvider.create({ data: { ...data, createdById: adminId } });
    }
  } catch (error) {
    if (isUniqueError(error)) throw new OperationsError('كود المزود مستخدم بالفعل', 409);
    throw error;
  }

  await logActivity({
    adminId,
    action: existing ? 'SHIPPING_PROVIDER_UPDATED' : 'SHIPPING_PROVIDER_CREATED',
    resourceType: 'ShippingProvider',
    resourceId: saved.id,
    summary: `${existing ? 'تحديث' : 'إنشاء'} مزود شحن ${saved.name}`,
    metadata: {
      code: saved.code,
      mode: saved.mode,
      active: saved.active,
      hasApiKey: Boolean(saved.apiKeyEnc),
      hasApiSecret: Boolean(saved.apiSecretEnc),
    },
  });
  return toProviderView(saved);
}

export async function deleteShippingProvider(adminId: string, id: string): Promise<void> {
  const provider = await prisma.shippingProvider.findUnique({
    where: { id },
    select: { id: true, name: true, _count: { select: { returns: true } } },
  });
  if (!provider) throw new OperationsError('مزود الشحن غير موجود', 404);
  if (provider._count.returns > 0) {
    throw new OperationsError('لا يمكن حذف مزود مستخدم في مرتجعات — عطّله بدلًا من ذلك', 409);
  }
  await prisma.shippingProvider.delete({ where: { id } });
  await logActivity({
    adminId,
    action: 'SHIPPING_PROVIDER_DELETED',
    resourceType: 'ShippingProvider',
    resourceId: id,
    summary: `حذف مزود شحن ${provider.name}`,
    metadata: { providerId: id },
  });
}

// ---------------------------------------------------------------------------
// Order risk + label data
// ---------------------------------------------------------------------------

export async function getOrderRisk(orderId: string): Promise<OrderRisk> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      phone: true,
      customerId: true,
      total: true,
      paymentMethod: true,
      paymentStatus: true,
    },
  });
  if (!order) throw new OperationsError('الطلب غير موجود', 404);

  const customer = order.customerId
    ? await prisma.customer.findUnique({ where: { id: order.customerId }, select: { id: true, phone: true } })
    : await prisma.customer.findUnique({ where: { phone: order.phone }, select: { id: true, phone: true } });

  const where = customer
    ? { customerId: customer.id }
    : { phone: order.phone };

  const [customerOrdersCount, customerCancelledCount, customerReturnedCount, customerRefundedCount, customerUnpaidCount] =
    await Promise.all([
      prisma.order.count({ where }),
      prisma.order.count({ where: { ...where, status: 'CANCELLED' } }),
      prisma.order.count({ where: { ...where, status: 'RETURNED' } }),
      prisma.order.count({ where: { ...where, status: 'REFUNDED' } }),
      prisma.order.count({ where: { ...where, paymentStatus: { in: ['UNPAID', 'FAILED', 'REJECTED'] } } }),
    ]);

  return computeOrderRisk({
    orderTotal: Number(order.total) || 0,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    customerOrdersCount,
    customerCancelledCount,
    customerReturnedCount,
    customerRefundedCount,
    customerUnpaidCount,
  });
}

export async function getOrderLabelData(orderId: string): Promise<{
  html: string;
  orderNumber: string;
  trackingUrl: string | null;
}> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) throw new OperationsError('الطلب غير موجود', 404);

  const providers = await prisma.shippingProvider.findMany({
    where: { active: true },
    orderBy: { name: 'asc' },
  });
  const match =
    providers.find(
      (p) =>
        (order.shippingProvider && (p.code.toLowerCase() === order.shippingProvider.toLowerCase() || p.name === order.shippingProvider)),
    ) || providers[0] || null;

  const providerName = order.shippingProvider || match?.name || 'SNAKE';
  const html = renderShippingLabelHtml({
    orderNumber: order.number,
    createdAt: order.createdAt,
    customerName: order.customerName,
    phone: order.phone,
    city: order.city,
    address: order.address,
    items: order.items.map((it) => ({ name: it.name, size: it.size, qty: it.qty })),
    providerName,
    trackingNumber: order.trackingNumber,
    codAmount: order.paymentMethod === 'COD' ? Number(order.total) || 0 : 0,
    notes: order.deliveryNotes || order.notes || null,
  });

  return {
    html,
    orderNumber: order.number,
    trackingUrl: trackingUrl(match?.trackingUrlTemplate, order.trackingNumber),
  };
}

// ---------------------------------------------------------------------------
// Returns
// ---------------------------------------------------------------------------

export type ReturnItemInput = {
  orderItemId: number;
  quantity: number;
  condition?: string | null;
  restock?: boolean;
};

export type CreateReturnInput = {
  orderId: string;
  reason: string;
  note?: string | null;
  shippingProviderId?: string | null;
  trackingNumber?: string | null;
  items: ReturnItemInput[];
};

const RETURNABLE_ORDER_EXCLUDED = new Set(['CANCELLED']);

export async function createReturn(adminId: string, input: CreateReturnInput) {
  const orderId = String(input.orderId || '').trim();
  if (!orderId) throw new OperationsError('معرّف الطلب مطلوب');
  const reason = String(input.reason || '').trim();
  if (!reason || reason.length > 500) throw new OperationsError('سبب المرتجع مطلوب (حتى 500 حرف)');
  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (!rawItems.length) throw new OperationsError('اختر قطعة واحدة على الأقل للمرتجع');
  if (rawItems.length > 100) throw new OperationsError('عدد القطع كبير جدًا');

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, returns: { include: { items: true } } },
  });
  if (!order) throw new OperationsError('الطلب غير موجود', 404);
  if (RETURNABLE_ORDER_EXCLUDED.has(order.status)) throw new OperationsError('لا يمكن تسجيل مرتجع لطلب ملغي', 409);

  if (input.shippingProviderId) {
    const provider = await prisma.shippingProvider.findUnique({ where: { id: input.shippingProviderId }, select: { id: true } });
    if (!provider) throw new OperationsError('مزود الشحن غير موجود', 404);
  }

  const alreadyRequested = new Map<number, number>();
  for (const ret of order.returns) {
    if (ret.status === 'REJECTED' || ret.status === 'CANCELLED') continue;
    for (const it of ret.items) {
      alreadyRequested.set(it.orderItemId, (alreadyRequested.get(it.orderItemId) || 0) + it.quantity);
    }
  }

  const itemById = new Map(order.items.map((it) => [it.id, it]));
  const seen = new Set<number>();
  const cleanItems: { orderItemId: number; quantity: number; condition: string | null; restock: boolean }[] = [];
  for (const raw of rawItems) {
    const orderItemId = Number(raw.orderItemId);
    const quantity = Math.floor(Number(raw.quantity));
    if (!Number.isFinite(orderItemId) || !itemById.has(orderItemId)) {
      throw new OperationsError('قطعة الطلب غير موجودة', 404);
    }
    if (seen.has(orderItemId)) throw new OperationsError('قطعة مكررة في المرتجع');
    seen.add(orderItemId);
    if (!Number.isFinite(quantity) || quantity < 1) throw new OperationsError('كمية المرتجع غير صالحة');
    const ordered = itemById.get(orderItemId)!.qty;
    const used = alreadyRequested.get(orderItemId) || 0;
    if (used + quantity > ordered) {
      throw new OperationsError('كمية المرتجع أكبر من الكمية المتاحة للإرجاع', 409);
    }
    cleanItems.push({
      orderItemId,
      quantity,
      condition: raw.condition ? String(raw.condition).slice(0, 200) : null,
      restock: Boolean(raw.restock),
    });
  }

  const created = await prisma.$transaction(async (tx) => {
    const ret = await tx.orderReturn.create({
      data: {
        orderId,
        status: 'REQUESTED',
        reason,
        note: input.note ? String(input.note).slice(0, 2000) : null,
        shippingProviderId: input.shippingProviderId || null,
        trackingNumber: input.trackingNumber ? String(input.trackingNumber).trim().slice(0, 120) : null,
        createdById: adminId,
        items: { create: cleanItems },
      },
      include: { items: true },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: 'RETURN_REQUESTED',
        visibility: 'CUSTOMER',
        actorType: 'ADMIN',
        adminId,
        note: `تم تسجيل مرتجع: ${reason}`,
      },
    });
    return ret;
  });

  await logActivity({
    adminId,
    action: 'ORDER_RETURN_CREATED',
    resourceType: 'OrderReturn',
    resourceId: created.id,
    summary: `تسجيل مرتجع للطلب ${order.number}`,
    metadata: { orderId, returnId: created.id, items: cleanItems },
  });
  return created;
}

export async function updateReturn(adminId: string, id: string, action: ReturnAction, note?: string | null) {
  const existing = await prisma.orderReturn.findUnique({
    where: { id },
    include: { items: { include: { orderItem: true } }, order: { include: { items: true } } },
  });
  if (!existing) throw new OperationsError('المرتجع غير موجود', 404);

  // Idempotent repeat of a completed return: no second stock/refund.
  if (action === 'complete' && existing.status === 'COMPLETED') return existing;
  if (!canTransitionReturn(existing.status, action)) {
    throw new OperationsError(`لا يمكن تنفيذ هذا الإجراء على مرتجع بحالة ${existing.status}`, 409);
  }
  const next = nextReturnStatus(existing.status, action);
  if (!next) throw new OperationsError('انتقال حالة المرتجع غير صالح', 409);

  const cleanNote = note ? String(note).slice(0, 2000) : null;

  if (action === 'receive') {
    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.orderReturn.updateMany({
        where: { id, status: 'APPROVED' },
        data: { status: 'RECEIVED', ...(cleanNote ? { note: cleanNote } : {}) },
      });
      if (claim.count !== 1) throw new OperationsError('تم تحديث المرتجع بالفعل', 409);

      for (const item of existing.items) {
        if (!item.restock || item.restockedAt) continue;
        const key = returnRestockKey(id, item.orderItemId);
        const dup = await tx.inventoryMovement.findUnique({ where: { idempotencyKey: key } });
        if (dup) {
          await tx.orderReturnItem.update({ where: { id: item.id }, data: { restockedAt: new Date() } });
          continue;
        }
        const variant = await tx.sizeStock.findUnique({
          where: { productId_size: { productId: item.orderItem.productId, size: item.orderItem.size } },
        });
        if (!variant) continue;
        const previousQty = variant.stock;
        const newQty = previousQty + item.quantity;
        await tx.sizeStock.update({ where: { id: variant.id }, data: { stock: newQty } });
        await tx.inventoryMovement.create({
          data: {
            productId: item.orderItem.productId,
            variantId: variant.id,
            size: item.orderItem.size,
            delta: item.quantity,
            previousQty,
            newQty,
            reason: 'RETURN_RESTOCK',
            referenceType: 'ORDER_RETURN',
            referenceId: id,
            adminId,
            idempotencyKey: key,
            note: `إرجاع مخزون مرتجع (${existing.order.number})`,
          },
        });
        await tx.orderReturnItem.update({ where: { id: item.id }, data: { restockedAt: new Date() } });
      }
      await tx.orderEvent.create({
        data: {
          orderId: existing.orderId,
          type: 'RETURN_RECEIVED',
          visibility: 'CUSTOMER',
          actorType: 'ADMIN',
          adminId,
          note: cleanNote || 'تم استلام القطع المرتجعة.',
        },
      });
      return tx.orderReturn.findUnique({ where: { id }, include: { items: true } });
    });
    await logActivity({
      adminId,
      action: 'ORDER_RETURN_RECEIVED',
      resourceType: 'OrderReturn',
      resourceId: id,
      summary: `استلام مرتجع للطلب ${existing.order.number}`,
      metadata: { orderId: existing.orderId, restocked: existing.items.filter((i) => i.restock).map((i) => i.orderItemId) },
    });
    return result;
  }

  if (action === 'complete') {
    const refundAmount = existing.items.reduce((sum, it) => sum + (Number(it.orderItem.price) || 0) * it.quantity, 0);

    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.orderReturn.updateMany({
        where: { id, status: 'RECEIVED' },
        data: { status: 'COMPLETED', completedAt: new Date(), ...(cleanNote ? { note: cleanNote } : {}) },
      });
      if (claim.count !== 1) throw new OperationsError('تم تحديث المرتجع بالفعل', 409);

      const refundKey = returnRefundKey(id);
      let refundId = existing.refundId;
      if (refundAmount > 0 && !refundId) {
        const dupe = await tx.refund.findUnique({ where: { idempotencyKey: refundKey } });
        if (dupe) {
          refundId = dupe.id;
        } else {
          const refund = await tx.refund.create({
            data: {
              orderId: existing.orderId,
              amount: refundAmount,
              reason: `مرتجع: ${existing.reason || 'مرتجع قطع'}`.slice(0, 200),
              restock: false,
              idempotencyKey: refundKey,
              createdById: adminId,
            },
          });
          refundId = refund.id;
        }
      }

      await tx.orderReturn.update({
        where: { id },
        data: { refundId: refundId || null, refundAmount },
      });

      // Order becomes RETURNED only when all ordered quantities are covered by completed returns.
      const completedReturns = await tx.orderReturn.findMany({
        where: { orderId: existing.orderId, status: 'COMPLETED' },
        include: { items: true },
      });
      const returnedByItem = new Map<number, number>();
      for (const ret of completedReturns) {
        for (const it of ret.items) {
          returnedByItem.set(it.orderItemId, (returnedByItem.get(it.orderItemId) || 0) + it.quantity);
        }
      }
      const fullyReturned = existing.order.items.every((it) => (returnedByItem.get(it.id) || 0) >= it.qty);
      if (fullyReturned) {
        await tx.order.updateMany({
          where: { id: existing.orderId, status: { notIn: ['CANCELLED', 'REFUNDED'] } },
          data: { status: 'RETURNED', returnedAt: new Date() },
        });
      }

      await tx.orderEvent.create({
        data: {
          orderId: existing.orderId,
          type: 'RETURN_COMPLETED',
          visibility: 'CUSTOMER',
          actorType: 'ADMIN',
          adminId,
          note: cleanNote || (refundAmount > 0 ? `اكتمل المرتجع وتم تسجيل استرداد ${refundAmount} EGP.` : 'اكتمل المرتجع.'),
        },
      });
      return tx.orderReturn.findUnique({ where: { id }, include: { items: true } });
    });

    await logActivity({
      adminId,
      action: 'ORDER_RETURN_COMPLETED',
      resourceType: 'OrderReturn',
      resourceId: id,
      summary: `إكمال مرتجع للطلب ${existing.order.number}`,
      metadata: { orderId: existing.orderId, refundAmount },
    });
    return result;
  }

  // approve / reject / cancel — guarded claim on the current status.
  const updated = await prisma.$transaction(async (tx) => {
    const claim = await tx.orderReturn.updateMany({
      where: { id, status: existing.status },
      data: { status: next, ...(cleanNote ? { note: cleanNote } : {}) },
    });
    if (claim.count !== 1) throw new OperationsError('تم تحديث المرتجع بالفعل', 409);
    await tx.orderEvent.create({
      data: {
        orderId: existing.orderId,
        type: `RETURN_${next}`,
        visibility: 'CUSTOMER',
        actorType: 'ADMIN',
        adminId,
        note: cleanNote || `تغيير حالة المرتجع إلى ${next}`,
      },
    });
    return tx.orderReturn.findUnique({ where: { id }, include: { items: true } });
  });

  await logActivity({
    adminId,
    action: `ORDER_RETURN_${action.toUpperCase()}`,
    resourceType: 'OrderReturn',
    resourceId: id,
    summary: `${action} مرتجع للطلب ${existing.order.number}`,
    metadata: { orderId: existing.orderId, from: existing.status, to: next },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Exchanges
// ---------------------------------------------------------------------------

export type ExchangeItemInput = { productId: string; size: string; quantity: number };
export type CreateExchangeInput = {
  orderId: string;
  returnId?: string | null;
  reason?: string | null;
  note?: string | null;
  items: ExchangeItemInput[];
};

export async function createExchange(adminId: string, input: CreateExchangeInput) {
  const orderId = String(input.orderId || '').trim();
  if (!orderId) throw new OperationsError('معرّف الطلب مطلوب');
  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (!rawItems.length) throw new OperationsError('أضف قطعة بديلة واحدة على الأقل');
  if (rawItems.length > 50) throw new OperationsError('عدد القطع كبير جدًا');

  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, number: true } });
  if (!order) throw new OperationsError('الطلب غير موجود', 404);

  if (input.returnId) {
    const ret = await prisma.orderReturn.findUnique({ where: { id: input.returnId }, select: { id: true, orderId: true } });
    if (!ret || ret.orderId !== orderId) throw new OperationsError('المرتجع غير مرتبط بهذا الطلب', 404);
  }

  const cleanItems: { productId: string; size: string; quantity: number }[] = [];
  const seen = new Set<string>();
  for (const raw of rawItems) {
    const productId = String(raw.productId || '').trim();
    const size = String(raw.size || '').trim().toUpperCase();
    const quantity = Math.floor(Number(raw.quantity));
    if (!productId || !size) throw new OperationsError('بيانات القطعة البديلة غير مكتملة');
    if (!Number.isFinite(quantity) || quantity < 1) throw new OperationsError('كمية القطعة البديلة غير صالحة');
    const key = `${productId}:${size}`;
    if (seen.has(key)) throw new OperationsError('قطعة بديلة مكررة');
    seen.add(key);
    const variant = await prisma.sizeStock.findUnique({
      where: { productId_size: { productId, size } },
      select: { stock: true, active: true, product: { select: { active: true } } },
    });
    if (!variant || !variant.active || !variant.product.active) throw new OperationsError('القطعة البديلة غير متاحة', 404);
    if (variant.stock < quantity) throw new OperationsError('مخزون القطعة البديلة غير كافٍ', 409);
    cleanItems.push({ productId, size, quantity });
  }

  const created = await prisma.$transaction(async (tx) => {
    const exchange = await tx.orderExchange.create({
      data: {
        orderId,
        returnId: input.returnId || null,
        status: 'REQUESTED',
        reason: input.reason ? String(input.reason).slice(0, 500) : null,
        note: input.note ? String(input.note).slice(0, 2000) : null,
        createdById: adminId,
        items: { create: cleanItems },
      },
      include: { items: true },
    });
    await tx.orderEvent.create({
      data: {
        orderId,
        type: 'EXCHANGE_REQUESTED',
        visibility: 'CUSTOMER',
        actorType: 'ADMIN',
        adminId,
        note: 'تم تسجيل طلب استبدال.',
      },
    });
    return exchange;
  });

  await logActivity({
    adminId,
    action: 'ORDER_EXCHANGE_CREATED',
    resourceType: 'OrderExchange',
    resourceId: created.id,
    summary: `تسجيل استبدال للطلب ${order.number}`,
    metadata: { orderId, exchangeId: created.id, items: cleanItems },
  });
  return created;
}

export async function updateExchange(adminId: string, id: string, action: ExchangeAction, note?: string | null) {
  const existing = await prisma.orderExchange.findUnique({
    where: { id },
    include: { items: true, order: { select: { id: true, number: true } } },
  });
  if (!existing) throw new OperationsError('الاستبدال غير موجود', 404);

  if (action === 'complete' && existing.status === 'COMPLETED') return existing;
  if (!canTransitionExchange(existing.status, action)) {
    throw new OperationsError(`لا يمكن تنفيذ هذا الإجراء على استبدال بحالة ${existing.status}`, 409);
  }
  const next = nextExchangeStatus(existing.status, action);
  if (!next) throw new OperationsError('انتقال حالة الاستبدال غير صالح', 409);
  const cleanNote = note ? String(note).slice(0, 2000) : null;

  if (action === 'complete') {
    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.orderExchange.updateMany({
        where: { id, status: 'SHIPPED' },
        data: { status: 'COMPLETED', completedAt: new Date(), ...(cleanNote ? { note: cleanNote } : {}) },
      });
      if (claim.count !== 1) throw new OperationsError('تم تحديث الاستبدال بالفعل', 409);

      for (const item of existing.items) {
        if (item.stockAppliedAt) continue;
        const key = exchangeStockKey(id, item.id);
        const dup = await tx.inventoryMovement.findUnique({ where: { idempotencyKey: key } });
        if (dup) {
          await tx.orderExchangeItem.update({ where: { id: item.id }, data: { stockAppliedAt: new Date() } });
          continue;
        }
        const variant = await tx.sizeStock.findUnique({
          where: { productId_size: { productId: item.productId, size: item.size } },
        });
        if (!variant) throw new OperationsError('مقاس القطعة البديلة غير موجود', 404);
        if (variant.stock < item.quantity) throw new OperationsError('مخزون القطعة البديلة غير كافٍ', 409);
        const previousQty = variant.stock;
        const newQty = previousQty - item.quantity;
        await tx.sizeStock.update({ where: { id: variant.id }, data: { stock: newQty } });
        await tx.inventoryMovement.create({
          data: {
            productId: item.productId,
            variantId: variant.id,
            size: item.size,
            delta: -item.quantity,
            previousQty,
            newQty,
            reason: 'EXCHANGE_OUT',
            referenceType: 'ORDER_EXCHANGE',
            referenceId: id,
            adminId,
            idempotencyKey: key,
            note: `صرف قطعة استبدال (${existing.order.number})`,
          },
        });
        await tx.orderExchangeItem.update({ where: { id: item.id }, data: { stockAppliedAt: new Date() } });
      }

      await tx.orderEvent.create({
        data: {
          orderId: existing.orderId,
          type: 'EXCHANGE_COMPLETED',
          visibility: 'CUSTOMER',
          actorType: 'ADMIN',
          adminId,
          note: cleanNote || 'اكتمل الاستبدال.',
        },
      });
      return tx.orderExchange.findUnique({ where: { id }, include: { items: true } });
    });

    await logActivity({
      adminId,
      action: 'ORDER_EXCHANGE_COMPLETED',
      resourceType: 'OrderExchange',
      resourceId: id,
      summary: `إكمال استبدال للطلب ${existing.order.number}`,
      metadata: { orderId: existing.orderId, items: existing.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity })) },
    });
    return result;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const claim = await tx.orderExchange.updateMany({
      where: { id, status: existing.status },
      data: { status: next, ...(cleanNote ? { note: cleanNote } : {}) },
    });
    if (claim.count !== 1) throw new OperationsError('تم تحديث الاستبدال بالفعل', 409);
    await tx.orderEvent.create({
      data: {
        orderId: existing.orderId,
        type: `EXCHANGE_${next}`,
        visibility: 'CUSTOMER',
        actorType: 'ADMIN',
        adminId,
        note: cleanNote || `تغيير حالة الاستبدال إلى ${next}`,
      },
    });
    return tx.orderExchange.findUnique({ where: { id }, include: { items: true } });
  });

  await logActivity({
    adminId,
    action: `ORDER_EXCHANGE_${action.toUpperCase()}`,
    resourceType: 'OrderExchange',
    resourceId: id,
    summary: `${action} استبدال للطلب ${existing.order.number}`,
    metadata: { orderId: existing.orderId, from: existing.status, to: next },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export async function listReturns(filters?: { status?: string; orderId?: string; limit?: number }) {
  const status = filters?.status ? String(filters.status).trim().toUpperCase() : '';
  const limit = Math.min(200, Math.max(1, Math.floor(Number(filters?.limit || 100)) || 100));
  return prisma.orderReturn.findMany({
    where: {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(filters?.orderId ? { orderId: filters.orderId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      order: { select: { id: true, number: true, customerName: true, phone: true, status: true } },
      items: { include: { orderItem: { select: { id: true, name: true, size: true, price: true, qty: true, productId: true } } } },
      shippingProvider: { select: { id: true, name: true, code: true } },
      refund: { select: { id: true, amount: true, createdAt: true } },
    },
  });
}

export async function listExchanges(filters?: { status?: string; orderId?: string; limit?: number }) {
  const status = filters?.status ? String(filters.status).trim().toUpperCase() : '';
  const limit = Math.min(200, Math.max(1, Math.floor(Number(filters?.limit || 100)) || 100));
  return prisma.orderExchange.findMany({
    where: {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(filters?.orderId ? { orderId: filters.orderId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      order: { select: { id: true, number: true, customerName: true, phone: true, status: true } },
      items: { include: { product: { select: { name: true, slug: true } } } },
      return: { select: { id: true, status: true } },
    },
  });
}
