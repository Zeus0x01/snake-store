import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';
import { getDropAccessStateForProducts } from '@/server/drops';

export const dynamic = 'force-dynamic';

const TOKEN = /^[A-Za-z0-9_-]{16,100}$/;
const PHONE = /^01[0125]\d{8}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ITEMS = 50;

type RawItem = { productId?: unknown; size?: unknown; color?: unknown; qty?: unknown };

function parseImages(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`cart-track:${requestIpHash(request)}`, 120, 10 * 60);
    if (!limited.allowed) return tooManyRequests(limited.resetAt);

    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === 'object' ? raw : {}) as {
      token?: unknown;
      items?: unknown;
      phone?: unknown;
      email?: unknown;
    };

    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!TOKEN.test(token)) {
      return NextResponse.json({ ok: false, error: 'معرّف السلة غير صالح' }, { status: 400 });
    }
    if (body.items !== undefined && !Array.isArray(body.items)) {
      return NextResponse.json({ ok: false, error: 'بيانات عناصر السلة غير صالحة' }, { status: 400 });
    }
    const rawItems = Array.isArray(body.items) ? (body.items as RawItem[]) : [];
    if (rawItems.length > MAX_ITEMS) {
      return NextResponse.json({ ok: false, error: 'عدد عناصر السلة كبير' }, { status: 400 });
    }

    const parsedItems: { productId: string; size: string; color: string; qty: number }[] = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const productId = typeof item.productId === 'string' ? item.productId.trim().slice(0, 80) : '';
      const size = typeof item.size === 'string' ? item.size.trim().toUpperCase().slice(0, 12) : '';
      if (!productId || !size) continue;
      const color = typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color.trim()) ? item.color.trim() : '';
      const qty = Math.max(1, Math.min(9, Math.floor(Number(item.qty) || 1)));
      parsedItems.push({ productId, size, color, qty });
    }

    const ids = [...new Set(parsedItems.map((i) => i.productId))];
    const products = ids.length
      ? await prisma.product.findMany({
          where: { id: { in: ids }, active: true, status: { not: 'SCHEDULED' } },
          include: { sizes: true },
        })
      : [];
    const dropStates: Awaited<ReturnType<typeof getDropAccessStateForProducts>> = ids.length
      ? await getDropAccessStateForProducts(ids)
      : {};

    const trackedItems: {
      productId: string;
      slug: string;
      name: string;
      size: string;
      color: string;
      qty: number;
      price: number;
      image: string | null;
    }[] = [];
    let subtotal = 0;
    for (const item of parsedItems) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) continue;
      if (dropStates[item.productId]?.purchasable === false) continue;
      const sizeRow = product.sizes.find((s) => s.size.toUpperCase() === item.size);
      if (!sizeRow || sizeRow.active === false || sizeRow.stock < 1) continue;
      const price = sizeRow.priceOverride ?? product.price;
      if (!Number.isFinite(price) || price <= 0) continue;
      const qty = Math.max(1, Math.min(item.qty, sizeRow.stock, 9));
      const images = parseImages(product.images);
      trackedItems.push({
        productId: product.id,
        slug: product.slug,
        name: product.name,
        size: sizeRow.size,
        color: item.color,
        qty,
        price,
        image: sizeRow.image || images[0] || null,
      });
      subtotal += price * qty;
    }

    const phoneRaw = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : '';
    const phone = PHONE.test(phoneRaw) ? phoneRaw : null;
    const emailRaw = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const email = emailRaw && emailRaw.length <= 160 && EMAIL.test(emailRaw) ? emailRaw : null;

    const existing = await prisma.abandonedCart.findUnique({ where: { token } });
    const customer = phone
      ? await prisma.customer.findUnique({ where: { phone }, select: { id: true } })
      : null;

    if (trackedItems.length === 0) {
      if (!existing) return NextResponse.json({ ok: true, tracked: false });
      await prisma.abandonedCart.update({
        where: { token },
        data: {
          items: [],
          subtotal: 0,
          status: 'CLEARED',
          lastActivityAt: new Date(),
          ...(phone ? { phone, customerId: customer?.id ?? null } : {}),
          ...(email ? { email } : {}),
        },
      });
      return NextResponse.json({ ok: true, tracked: true, status: 'CLEARED' });
    }

    const nextPhone = phone ?? existing?.phone ?? null;
    const nextEmail = email ?? existing?.email ?? null;
    const nextCustomerId = phone ? customer?.id ?? null : existing?.customerId ?? null;
    const now = new Date();
    const cart = await prisma.abandonedCart.upsert({
      where: { token },
      create: {
        token,
        customerId: nextCustomerId,
        phone: nextPhone,
        email: nextEmail,
        items: trackedItems,
        subtotal,
        status: 'OPEN',
        lastActivityAt: now,
      },
      update: {
        customerId: nextCustomerId,
        phone: nextPhone,
        email: nextEmail,
        items: trackedItems,
        subtotal,
        status: 'OPEN',
        recoveredOrderId: null,
        recoveredAt: null,
        lastActivityAt: now,
      },
    });

    return NextResponse.json({ ok: true, tracked: true, status: cart.status });
  } catch (e) {
    console.error('cart track failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حفظ السلة حاليًا' }, { status: 500 });
  }
}
