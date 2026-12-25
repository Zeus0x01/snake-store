import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { shippingFor } from './money';
import { instapayEnabled } from './instapay';
import { calculateDiscount, hydrateDiscountScopes, resolveBestAutomaticDiscount, type DiscountContext, type DiscountWithRelations } from './discounts';
import { getSetting, DEFAULT_CHECKOUT, DEFAULT_GENERAL } from '@/server/settings';
import { notifyNewOrder, notifyStockLevelsForProducts } from '@/server/notifications';
import { dispatchAutomationTrigger } from '@/server/automations';
import { assertCheckoutAvailable, StoreUnavailableError } from '@/server/store-control';

export class OrderError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type OrderAttributionInput = {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  fbclid?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  landingPage?: string | null;
  referrer?: string | null;
};

export type NewOrderInput = {
  customerName: string;
  phone: string;
  email?: string | null;
  city: string;
  address: string;
  notes?: string | null;
  paymentMethod: 'INSTAPAY' | 'COD';
  discountCode?: string | null;
  couponCode?: string | null;
  cartToken?: string | null;
  items: { productId: string; size: string; color?: string; qty: number }[];
  attribution?: OrderAttributionInput | null;
};

const attributionClean = (value: unknown, max: number) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text.slice(0, max) : null;
};

export function normalizeAttribution(raw: unknown): Required<OrderAttributionInput> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    utmSource: attributionClean(obj.utmSource, 120),
    utmMedium: attributionClean(obj.utmMedium, 120),
    utmCampaign: attributionClean(obj.utmCampaign, 200),
    utmContent: attributionClean(obj.utmContent, 200),
    utmTerm: attributionClean(obj.utmTerm, 200),
    fbclid: attributionClean(obj.fbclid, 500),
    fbp: attributionClean(obj.fbp, 160),
    fbc: attributionClean(obj.fbc, 500),
    landingPage: attributionClean(obj.landingPage, 500),
    referrer: attributionClean(obj.referrer, 500),
  };
}

const PHONE = /^01[0125]\d{8}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function newNumber(prefix = 'SNK') {
  const d = new Date();
  const stamp = `${d.getFullYear()}`.slice(2) + String(d.getMonth() + 1).padStart(2, '0');
  const rand = crypto.randomInt(0, 36 ** 5).toString(36).padStart(5, '0').toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

export function normalizePhone(phone: string) {
  return phone.replace(/\D/g, '');
}

export async function createOrder(rawInput: Partial<NewOrderInput> | null | undefined) {
  // Store-control gate first: when the store is unavailable or checkout is
  // disabled, no order is created regardless of the submitted payload.
  try {
    await assertCheckoutAvailable();
  } catch (e) {
    if (e instanceof StoreUnavailableError) throw new OrderError(e.message, 503, e.code);
    throw e;
  }

  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<NewOrderInput>;

  const name = (typeof input.customerName === 'string' ? input.customerName : '').trim();
  const phone = (typeof input.phone === 'string' ? input.phone : '').replace(/\s|-/g, '');
  const phoneKey = normalizePhone(phone);
  const email = (typeof input.email === 'string' ? input.email : '').trim();
  const city = (typeof input.city === 'string' ? input.city : '').trim();
  const address = (typeof input.address === 'string' ? input.address : '').trim();
  const notes = (typeof input.notes === 'string' ? input.notes : '').trim();
  const discountCodeRaw = (typeof input.discountCode === 'string'
    ? input.discountCode
    : typeof input.couponCode === 'string'
      ? input.couponCode
      : ''
  )
    .trim()
    .toUpperCase();

  if (name.length < 2) throw new OrderError('يرجى كتابة الاسم بالكامل');
  if (name.length > 80) throw new OrderError('الاسم طويل جدًا');
  if (!PHONE.test(phone)) throw new OrderError('رقم الهاتف يجب أن يبدأ بـ 01 وأن يكون 11 رقمًا');
  if (email && (email.length > 160 || !EMAIL.test(email))) throw new OrderError('يرجى كتابة بريد إلكتروني صحيح');
  if (!city) throw new OrderError('يرجى اختيار المحافظة');
  if (city.length > 80) throw new OrderError('المحافظة غير صحيحة');
  if (address.length < 8) throw new OrderError('يرجى كتابة العنوان بالتفصيل (الشارع، رقم العقار، علامة مميزة)');
  if (address.length > 500) throw new OrderError('العنوان طويل جدًا');
  if (notes.length > 1000) throw new OrderError('الملاحظات طويلة جدًا');
  if (discountCodeRaw.length > 40) throw new OrderError('كود الخصم غير صالح');
  const cartTokenRaw = typeof input.cartToken === 'string' ? input.cartToken.trim() : '';
  if (cartTokenRaw && !/^[A-Za-z0-9_-]{16,100}$/.test(cartTokenRaw)) {
    throw new OrderError('بيانات السلة غير صالحة');
  }
  const cartToken = cartTokenRaw || null;

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (!rawItems.length) throw new OrderError('السلة فارغة');
  if (rawItems.length > 20) throw new OrderError('عدد القطع كبير');

  const items = rawItems.map((raw) => {
    if (!raw || typeof raw !== 'object') throw new OrderError('بيانات السلة غير صحيحة');
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    const size = typeof raw.size === 'string' ? raw.size.trim().toUpperCase() : '';
    if (!productId || !size || productId.length > 80 || size.length > 12) {
      throw new OrderError('بيانات السلة غير صحيحة');
    }
    const qty = Math.max(1, Math.min(9, Math.floor(Number(raw.qty) || 1)));
    const color = typeof raw.color === 'string' ? raw.color : '';
    return { productId, size, color, qty };
  });

  const [checkoutSettings, generalSettings] = await Promise.all([
    getSetting<typeof DEFAULT_CHECKOUT>('checkout'),
    getSetting<typeof DEFAULT_GENERAL>('general'),
  ]);
  const paymentMethod: 'INSTAPAY' | 'COD' = input.paymentMethod === 'COD' ? 'COD' : 'INSTAPAY';
  if (paymentMethod === 'COD') {
    if (!checkoutSettings.codEnabled) throw new OrderError('الدفع عند الاستلام غير متاح حاليًا');
  } else {
    if (!checkoutSettings.instapayEnabled || !instapayEnabled()) {
      throw new OrderError('الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا عبر واتساب.', 503);
    }
  }

  const ids = [...new Set(items.map((i) => i.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, active: true, status: { not: 'SCHEDULED' } },
    include: { sizes: true },
  });

  // Drop lifecycle gate: a product linked to one or more drops is only
  // purchasable when at least one linked drop is live/purchasable for this
  // request (including valid access-code / early-access grants).
  const { getDropAccessStateForProducts } = await import('@/server/drops');
  const dropStates = await getDropAccessStateForProducts(ids);
  for (const it of items) {
    const product = products.find((p) => p.id === it.productId);
    if (product && dropStates[it.productId]?.purchasable === false) {
      throw new OrderError(`${product.name} غير متاح للشراء حاليًا`, 409, 'DROP_NOT_AVAILABLE');
    }
  }

  const lines = items.map((it) => {
    const p = products.find((x) => x.id === it.productId);
    if (!p) throw new OrderError('المنتج غير متاح حاليًا', 409);
    const sizeRow = p.sizes.find((s) => s.size.toUpperCase() === it.size);
    if (!sizeRow || sizeRow.active === false) throw new OrderError(`المقاس ${it.size} غير متاح لـ ${p.name}`, 409);
    const price = sizeRow.priceOverride ?? p.price;
    if (price <= 0) throw new OrderError(`${p.name} — السعر غير محدد حاليًا`, 409);
    if (sizeRow.stock < it.qty) throw new OrderError(`${p.name} — المقاس ${it.size} غير متوفر`, 409);
    const images = JSON.parse(p.images || '[]') as string[];
    const frames = JSON.parse(p.frames || '[]') as string[];
    const variants = JSON.parse(p.variants || '[]') as string[];
    const color = /^#[0-9a-fA-F]{6}$/.test(it.color) ? it.color : '';
    const colorIndex = color ? variants.findIndex((v) => v.toLowerCase() === color.toLowerCase()) : -1;
    const sizeImage = sizeRow.image || null;
    return {
      productId: p.id,
      variantId: sizeRow.id,
      name: p.name,
      sku: sizeRow.sku || p.sku || null,
      size: sizeRow.size,
      color,
      price,
      qty: it.qty,
      image: sizeImage || (colorIndex >= 0 && images[colorIndex]) || images[0] || frames[0] || null,
    };
  });

  const subtotal = lines.reduce((n, l) => n + l.price * l.qty, 0);
  const shipping = shippingFor(city, subtotal, generalSettings);
  const now = new Date();

  const existingCustomer = await prisma.customer.findUnique({
    where: { phone: phoneKey },
    select: { id: true, firstOrderAt: true },
  });
  const priorOrders = await prisma.order.count({
    where: { phone, status: { not: 'CANCELLED' } },
  });
  const discountContext: DiscountContext = {
    items: lines.map((l) => ({ productId: l.productId, size: l.size, qty: l.qty, price: l.price })),
    subtotal,
    shipping,
    customerId: existingCustomer?.id ?? null,
    phone: phoneKey,
    isFirstOrder: priorOrders === 0,
    now,
  };
  const discountInclude = {
    products: { select: { productId: true } },
    collections: { select: { collectionId: true } },
    customers: { select: { customerId: true } },
    drop: { include: { products: { select: { productId: true } } } },
  } as const;

  let discount: DiscountWithRelations | null = null;
  if (discountCodeRaw) {
    const discountRow = await prisma.discount.findUnique({
      where: { code: discountCodeRaw },
      include: discountInclude,
    });
    if (!discountRow) throw new OrderError('كود الخصم غير صحيح', 400, 'DISCOUNT_NOT_FOUND');
    const hydrated = await hydrateDiscountScopes([discountRow], prisma);
    discount = hydrated[0] ?? null;
  } else {
    discount = await resolveBestAutomaticDiscount(discountContext, prisma);
  }

  let discountAmount = 0;
  let shippingDiscount = 0;
  if (discount) {
    const calc = calculateDiscount({ discount, context: discountContext });
    if (!calc.applicable) {
      if (discountCodeRaw) {
        throw new OrderError(calc.reason || 'الكوبون غير متاح', 400, 'DISCOUNT_INELIGIBLE');
      }
      discount = null;
    } else {
      discountAmount = calc.discountAmount;
      shippingDiscount = calc.shippingDiscount;
    }
  }

  const total = Math.max(0, subtotal - discountAmount + shipping - shippingDiscount);
  const accessToken = crypto.randomBytes(24).toString('hex');
  const attribution = normalizeAttribution(input.attribution);

  // Cost snapshot: preserve the cost in force at order time so later cost edits
  // never rewrite historical COGS. Null means cost was not configured yet.
  const costedLines = lines.map((line) => {
    const p = products.find((x) => x.id === line.productId);
    const sizeRow = p?.sizes.find((s) => s.size.toUpperCase() === line.size);
    const effectiveCost = sizeRow?.costOverride ?? p?.cost ?? null;
    return { ...line, unitCost: effectiveCost };
  });

  const order = await prisma.$transaction(async (tx) => {
    if (discount) {
      // Serialize discount usage checks per discount row to prevent concurrent overuse.
      await tx.$queryRaw`SELECT id FROM "Discount" WHERE id = ${discount.id} FOR UPDATE`;
      if (discount.usageLimit) {
        const used = await tx.discountRedemption.count({
          where: { discountId: discount.id, order: { status: { not: 'CANCELLED' } } },
        });
        if (used >= discount.usageLimit) {
          throw new OrderError('انتهت مرات استخدام الكوبون', 400, 'DISCOUNT_USAGE_LIMIT');
        }
      }
      if (discount.perCustomerLimit) {
        const phoneOrders = await tx.order.count({
          where: { phone, discountId: discount.id, status: { not: 'CANCELLED' } },
        });
        if (phoneOrders >= discount.perCustomerLimit) {
          throw new OrderError('لقد استخدمت هذا الكوبون بالحد المسموح', 400, 'DISCOUNT_CUSTOMER_LIMIT');
        }
      }
    }

    const customer = await tx.customer.upsert({
      where: { phone: phoneKey },
      create: {
        phone: phoneKey,
        name,
        email: email || null,
        city,
        firstOrderAt: now,
        lastOrderAt: now,
      },
      update: {
        name,
        ...(email ? { email } : {}),
        city,
        lastOrderAt: now,
        firstOrderAt: existingCustomer?.firstOrderAt ? undefined : now,
      },
    });

    const created = await tx.order.create({
      data: {
        number: newNumber('SNK'),
        status: paymentMethod === 'COD' ? 'PLACED' : 'AWAITING_PAYMENT',
        fulfillmentStatus: 'UNFULFILLED',
        paymentMethod,
        paymentStatus: 'UNPAID',
        subtotal,
        shipping,
        total,
        discountAmount,
        shippingDiscount,
        couponCode: discount && !discount.automatic ? discount.code ?? null : null,
        discountId: discount ? discount.id : null,
        customerName: name,
        phone,
        email: email || null,
        city,
        address,
        notes: notes || null,
        accessToken,
        customerId: customer.id,
        ...attribution,
        items: {
          create: costedLines.map((l) => ({
            productId: l.productId,
            name: l.name,
            sku: l.sku,
            size: l.size,
            color: l.color,
            price: l.price,
            qty: l.qty,
            unitCost: l.unitCost,
            image: l.image,
          })),
        },
        events: {
          create: [
            {
              type: 'ORDER_CREATED',
              toStatus: paymentMethod === 'COD' ? 'PLACED' : 'AWAITING_PAYMENT',
              visibility: 'CUSTOMER',
              actorType: 'SYSTEM',
              note: 'تم إنشاء الطلب',
            },
          ],
        },
      },
      include: { items: true },
    });

    for (const l of lines) {
      const res = await tx.sizeStock.updateMany({
        where: { productId: l.productId, size: l.size, stock: { gte: l.qty }, active: true },
        data: { stock: { decrement: l.qty } },
      });
      if (res.count !== 1) throw new OrderError(`${l.name} — المقاس ${l.size} غير متوفر`, 409);
      const after = await tx.sizeStock.findUnique({ where: { id: l.variantId } });
      if (after) {
        await tx.inventoryMovement.create({
          data: {
            productId: l.productId,
            variantId: after.id,
            size: after.size,
            color: l.color || null,
            delta: -l.qty,
            previousQty: after.stock + l.qty,
            newQty: after.stock,
            reason: 'ORDER_CREATED',
            referenceType: 'ORDER',
            referenceId: created.id,
            idempotencyKey: `order-created:${created.id}:${l.variantId}:${created.items.find((it) => it.size === l.size && it.productId === l.productId)?.id ?? Math.random()}`,
          },
        });
      }
    }

    if (discount && (discountAmount > 0 || shippingDiscount > 0)) {
      await tx.discountRedemption.create({
        data: {
          discountId: discount.id,
          orderId: created.id,
          customerId: customer.id,
          amount: discountAmount + shippingDiscount,
        },
      });
    }

    if (cartToken) {
      await tx.abandonedCart.updateMany({
        where: { token: cartToken },
        data: {
          status: 'RECOVERED',
          recoveredOrderId: created.id,
          recoveredAt: now,
          customerId: customer.id,
          phone: phoneKey,
          ...(email ? { email } : {}),
        },
      });
    }

    return created;
  });

  await Promise.all([
    notifyNewOrder({
      id: order.id,
      number: order.number,
      total: order.total,
      customerName: order.customerName,
      city: order.city,
    }),
    notifyStockLevelsForProducts(lines.map((l) => l.productId)),
    dispatchAutomationTrigger('NEW_ORDER_CREATED', `order.created:${order.id}`, {
      orderId: order.id,
      orderNumber: order.number,
      total: order.total,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      orderStatus: order.status,
      customerId: order.customerId || null,
      items: order.items.map((it) => ({ productId: it.productId, size: it.size, qty: it.qty })),
    }),
  ]);

  return { order: { ...order, accessToken } };
}
