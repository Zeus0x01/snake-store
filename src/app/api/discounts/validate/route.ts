import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { discountEligibility, discountValue } from '@/lib/discounts';

export const dynamic = 'force-dynamic';

type Item = { productId?: unknown; size?: unknown; qty?: unknown };

export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === 'object' ? raw : {}) as { code?: unknown; items?: unknown };
    const code = String(body.code || '').trim().toUpperCase();
    if (!code || code.length > 40) {
      return NextResponse.json({ ok: false, error: 'يرجى إدخال كود الخصم' }, { status: 400 });
    }
    const rawItems = Array.isArray(body.items) ? (body.items as Item[]) : [];
    if (!rawItems.length) {
      return NextResponse.json({ ok: false, error: 'السلة فارغة' }, { status: 400 });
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
      where: { id: { in: ids }, active: true },
      include: { sizes: true },
    });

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
      subtotal += price * it.qty;
    }

    const discount = await prisma.discount.findUnique({
      where: { code },
      include: { products: true, collections: true },
    });
    if (!discount) return NextResponse.json({ ok: false, error: 'كود الخصم غير صحيح' }, { status: 400 });

    const eligibility = discountEligibility(discount, subtotal);
    if (!eligibility.ok) {
      return NextResponse.json({ ok: false, error: eligibility.reason || 'الكوبون غير متاح' }, { status: 400 });
    }
    if (discount.usageLimit) {
      const used = await prisma.discountRedemption.count({ where: { discountId: discount.id } });
      if (used >= discount.usageLimit) {
        return NextResponse.json({ ok: false, error: 'انتهت مرات استخدام هذا الكوبون' }, { status: 400 });
      }
    }

    const hasScope = discount.products.length > 0 || discount.collections.length > 0;
    let eligibleSubtotal = subtotal;
    if (hasScope) {
      const productIds = new Set(discount.products.map((x) => x.productId));
      const collectionIds = discount.collections.map((x) => x.collectionId);
      const collectionProducts = collectionIds.length
        ? await prisma.collectionProduct.findMany({
            where: { collectionId: { in: collectionIds } },
            select: { productId: true },
          })
        : [];
      for (const cp of collectionProducts) productIds.add(cp.productId);
      eligibleSubtotal = items
        .filter((it) => productIds.has(it.productId))
        .reduce((sum, it) => {
          const p = products.find((x) => x.id === it.productId)!;
          const sizeRow = p.sizes.find((s) => s.size.toUpperCase() === it.size)!;
          return sum + (sizeRow.priceOverride ?? p.price) * it.qty;
        }, 0);
    }

    const discountAmount = discountValue(discount, eligibleSubtotal);
    if (discountAmount <= 0) {
      return NextResponse.json({ ok: false, error: 'الكوبون لا ينطبق على المنتجات المختارة' }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      code: discount.code,
      type: discount.type,
      value: discount.value,
      discountAmount,
      subtotal,
    });
  } catch (e) {
    console.error('discount validate failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر التحقق من الكوبون — حاول مرة أخرى' }, { status: 500 });
  }
}
