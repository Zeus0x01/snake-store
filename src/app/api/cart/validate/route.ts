import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';
import {
  MAX_LINE_QTY,
  evaluateCartLine,
  type CartValidationInput,
  type ValidationProduct,
} from '@/lib/cart-validate';
import { getDropAccessStateForProducts } from '@/server/drops';

export const dynamic = 'force-dynamic';

const MAX_ITEMS = 30;

function parseStringArray(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

type RawItem = { productId?: unknown; size?: unknown; color?: unknown; qty?: unknown };

export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`cart-validate:${requestIpHash(request)}`, 120, 60);
    if (!limited.allowed) return tooManyRequests(limited.resetAt);

    const body = await request.json().catch(() => null);
    const rawItems: RawItem[] = body && Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];

    const items: CartValidationInput[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const productId = typeof raw.productId === 'string' ? raw.productId.trim().slice(0, 80) : '';
      const size = typeof raw.size === 'string' ? raw.size.trim().toUpperCase().slice(0, 12) : '';
      if (!productId || !size) continue;
      const color = typeof raw.color === 'string' ? raw.color.trim().slice(0, 32) : '';
      const qtyRaw = Math.floor(Number(raw.qty) || 1);
      const qty = Math.max(1, Math.min(MAX_LINE_QTY, qtyRaw));
      items.push({ productId, size, color, qty });
    }

    if (!items.length) {
      return NextResponse.json({ ok: true, lines: [], subtotal: 0, count: 0 });
    }

    const ids = [...new Set(items.map((i) => i.productId))];
    const rows = await prisma.product.findMany({
      where: { id: { in: ids }, active: true, status: { not: 'SCHEDULED' } },
      include: { sizes: true },
    });

    const products = new Map<string, ValidationProduct>();
    for (const row of rows) {
      products.set(row.id, {
        id: row.id,
        slug: row.slug,
        name: row.name,
        nameAr: row.nameAr,
        price: row.price,
        status: row.status,
        active: row.active,
        images: parseStringArray(row.images),
        frames: parseStringArray(row.frames),
        variants: parseStringArray(row.variants),
        sizes: (row.sizes || []).map((s) => ({
          size: s.size,
          stock: s.stock,
          active: s.active,
          priceOverride: s.priceOverride,
          image: s.image,
        })),
      });
    }

    const dropStates = await getDropAccessStateForProducts(ids);

    const lines = items.map((item) =>
      evaluateCartLine(products.get(item.productId) || null, item, {
        dropPurchasable: dropStates[item.productId]?.purchasable !== false,
      }),
    );

    let subtotal = 0;
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.ok || line.price === null) continue;
      const qty = Math.max(1, Math.min(items[i].qty, line.maxQty));
      subtotal += line.price * qty;
      count += qty;
    }

    return NextResponse.json({ ok: true, lines, subtotal, count });
  } catch (e) {
    console.error('cart validate failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر التحقق من السلة حاليًا.' }, { status: 500 });
  }
}
