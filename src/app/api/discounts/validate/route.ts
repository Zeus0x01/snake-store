import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  calculateDiscount,
  hydrateDiscountScopes,
  resolveBestAutomaticDiscount,
  type DiscountContext,
  type DiscountWithRelations,
} from '@/lib/discounts';
import { shippingFor, shippingConfigFromSettings } from '@/lib/money';
import { DEFAULT_GENERAL, getSetting } from '@/server/settings';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type Item = { productId?: unknown; size?: unknown; qty?: unknown };

const PHONE = /^01[0125]\d{8}$/;

export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`discount-validate:${requestIpHash(request)}`, 60, 10 * 60);
    if (!limited.allowed) return tooManyRequests(limited.resetAt);

    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === 'object' ? raw : {}) as {
      code?: unknown;
      items?: unknown;
      phone?: unknown;
      shipping?: unknown;
      city?: unknown;
    };
    const code = String(body.code || '').trim().toUpperCase();
    if (code.length > 40) {
      return NextResponse.json({ ok: false, error: 'كود الخصم غير صالح', code: 'DISCOUNT_NOT_FOUND' }, { status: 400 });
    }
    const rawItems = Array.isArray(body.items) ? (body.items as Item[]) : [];
    if (!rawItems.length) {
      return NextResponse.json({ ok: false, error: 'السلة فارغة' }, { status: 400 });
    }
    if (rawItems.length > 50) {
      return NextResponse.json({ ok: false, error: 'عدد عناصر السلة كبير' }, { status: 400 });
    }

    const items = rawItems.map((it) => ({
      productId: String(it.productId || '').trim(),
      size: String(it.size || '').trim().toUpperCase(),
      qty: Math.max(1, Math.min(9, Math.floor(Number(it.qty) || 1))),
    }));
    if (items.some((it) => !it.productId || !it.size)) {
      return NextResponse.json({ ok: false, error: 'بيانات السلة غير صحيحة' }, { status: 400 });
    }

    const ids = [...new Set(items.map((it) => it.productId))];
    const products = await prisma.product.findMany({
      where: { id: { in: ids }, active: true, status: { not: 'SCHEDULED' } },
      include: { sizes: true },
    });

    const { getDropAccessStateForProducts } = await import('@/server/drops');
    const dropStates = await getDropAccessStateForProducts(ids);
    for (const it of items) {
      const product = products.find((x) => x.id === it.productId);
      if (product && dropStates[it.productId]?.purchasable === false) {
        return NextResponse.json(
          { ok: false, error: `${product.name} غير متاح للشراء حاليًا`, code: 'DROP_NOT_AVAILABLE' },
          { status: 409 },
        );
      }
    }

    const pricedItems: DiscountContext['items'] = [];
    let subtotal = 0;
    for (const it of items) {
      const p = products.find((x) => x.id === it.productId);
      if (!p) return NextResponse.json({ ok: false, error: 'أحد المنتجات في السلة غير متاح حاليًا' }, { status: 409 });
      const sizeRow = p.sizes.find((s) => s.size.toUpperCase() === it.size);
      if (!sizeRow || sizeRow.active === false) {
        return NextResponse.json({ ok: false, error: `المقاس ${it.size} غير متاح لـ ${p.name}` }, { status: 409 });
      }
      const price = sizeRow.priceOverride ?? p.price;
      if (price <= 0) return NextResponse.json({ ok: false, error: `${p.name} — السعر غير محدد حاليًا` }, { status: 409 });
      if (sizeRow.stock < it.qty) {
        return NextResponse.json(
          { ok: false, error: `${p.name} — المقاس ${it.size} غير متوفر بالكمية المطلوبة`, code: 'OUT_OF_STOCK' },
          { status: 409 },
        );
      }
      subtotal += price * it.qty;
      pricedItems.push({ productId: it.productId, size: it.size, qty: it.qty, price });
    }

    const general = await getSetting<typeof DEFAULT_GENERAL>('general');
    const city = typeof body.city === 'string' ? body.city.trim() : '';
    const clientShipping = Number(body.shipping);
    const shipping = city
      ? shippingFor(city, subtotal, shippingConfigFromSettings(general))
      : Number.isFinite(clientShipping) && clientShipping >= 0
        ? Math.min(100_000, Math.round(clientShipping))
        : shippingFor('', subtotal, shippingConfigFromSettings(general));

    const rawPhone = String(body.phone || '').replace(/\D/g, '');
    const phoneKey = PHONE.test(rawPhone) ? rawPhone : null;
    const existingCustomer = phoneKey
      ? await prisma.customer.findUnique({ where: { phone: phoneKey }, select: { id: true } })
      : null;
    const priorOrders = phoneKey
      ? await prisma.order.count({ where: { phone: phoneKey, status: { not: 'CANCELLED' } } })
      : 0;

    const context: DiscountContext = {
      items: pricedItems,
      subtotal,
      shipping,
      customerId: existingCustomer?.id ?? null,
      phone: phoneKey,
      isFirstOrder: phoneKey ? priorOrders === 0 : false,
      now: new Date(),
    };

    const discountInclude = {
      products: { select: { productId: true } },
      collections: { select: { collectionId: true } },
      customers: { select: { customerId: true } },
      drop: { include: { products: { select: { productId: true } } } },
    } as const;

    let discount: DiscountWithRelations | null = null;
    if (code) {
      const row = await prisma.discount.findUnique({ where: { code }, include: discountInclude });
      if (!row) {
        return NextResponse.json({ ok: false, error: 'كود الخصم غير صحيح', code: 'DISCOUNT_NOT_FOUND' }, { status: 400 });
      }
      const hydrated = await hydrateDiscountScopes([row], prisma);
      discount = hydrated[0] ?? null;
    } else {
      discount = await resolveBestAutomaticDiscount(context, prisma);
    }

    if (discount && code) {
      if (discount.usageLimit) {
        const used = await prisma.discountRedemption.count({
          where: { discountId: discount.id, order: { status: { not: 'CANCELLED' } } },
        });
        if (used >= discount.usageLimit) {
          return NextResponse.json(
            { ok: false, error: 'انتهت مرات استخدام هذا الكوبون', code: 'DISCOUNT_USAGE_LIMIT' },
            { status: 400 },
          );
        }
      }
      if (discount.perCustomerLimit && phoneKey) {
        const usedByCustomer = await prisma.order.count({
          where: { phone: phoneKey, discountId: discount.id, status: { not: 'CANCELLED' } },
        });
        if (usedByCustomer >= discount.perCustomerLimit) {
          return NextResponse.json(
            { ok: false, error: 'لقد استخدمت هذا الكوبون بالحد المسموح', code: 'DISCOUNT_CUSTOMER_LIMIT' },
            { status: 400 },
          );
        }
      }
    }

    let discountAmount = 0;
    let shippingDiscount = 0;
    if (discount) {
      const calc = calculateDiscount({ discount, context });
      if (code && !calc.applicable) {
        return NextResponse.json(
          { ok: false, error: calc.reason || 'الكوبون غير متاح', code: 'DISCOUNT_INELIGIBLE' },
          { status: 400 },
        );
      }
      if (!calc.applicable) {
        discount = null;
      } else {
        discountAmount = calc.discountAmount;
        shippingDiscount = calc.shippingDiscount;
      }
    }

    const total = Math.max(0, subtotal - discountAmount + shipping - shippingDiscount);
    if (!discount) {
      return NextResponse.json({
        ok: true,
        code: null,
        discountCode: null,
        automatic: false,
        type: null,
        value: null,
        discountAmount: 0,
        shippingDiscount: 0,
        subtotal,
        shipping,
        total,
      });
    }

    return NextResponse.json({
      ok: true,
      code: discount.automatic ? null : discount.code ?? null,
      discountCode: discount.code ?? null,
      automatic: Boolean(discount.automatic),
      discountId: discount.id,
      type: discount.type,
      value: discount.value,
      discountAmount,
      shippingDiscount,
      subtotal,
      shipping,
      total,
    });
  } catch (e) {
    console.error('discount validate failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر التحقق من الكوبون — حاول مرة أخرى' }, { status: 500 });
  }
}
