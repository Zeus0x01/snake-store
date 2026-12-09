import { prisma } from './db';
import { shippingFor } from './money';
import { paymobEnabled, createPaymobPayment } from './paymob';

export class OrderError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type NewOrderInput = {
  customerName: string;
  phone: string;
  email?: string | null;
  city: string;
  address: string;
  notes?: string | null;
  paymentMethod: 'COD' | 'CARD';
  items: { productId: string; size: string; color?: string; qty: number }[];
};

const PHONE = /^01[0125]\d{8}$/;

function newNumber() {
  const d = new Date();
  const stamp = `${d.getFullYear()}`.slice(2) + String(d.getMonth() + 1).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `SNK-${stamp}-${rand}`;
}

export async function createOrder(input: NewOrderInput) {
  const name = (input.customerName || '').trim();
  const phone = (input.phone || '').replace(/\s|-/g, '');
  const city = (input.city || '').trim();
  const address = (input.address || '').trim();
  const items = Array.isArray(input.items) ? input.items : [];

  if (name.length < 2) throw new OrderError('اكتب الاسم بالكامل');
  if (!PHONE.test(phone)) throw new OrderError('رقم الموبايل لازم يبدأ بـ 01 ويكون 11 رقم');
  if (!city) throw new OrderError('اختار المحافظة');
  if (address.length < 8) throw new OrderError('اكتب العنوان بالتفصيل (شارع، رقم عمارة، علامة مميزة)');
  if (!items.length) throw new OrderError('السلة فاضية');
  if (items.length > 20) throw new OrderError('عدد القطع كبير');

  const ids = [...new Set(items.map((i) => i.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, active: true },
    include: { sizes: true },
  });

  const lines = items.map((it) => {
    const p = products.find((x) => x.id === it.productId);
    if (!p) throw new OrderError('منتج غير متاح', 409);
    const qty = Math.max(1, Math.min(9, Number(it.qty) || 1));
    const stock = p.sizes.find((s) => s.size === it.size);
    if (!stock) throw new OrderError(`المقاس ${it.size} غير متاح لـ ${p.name}`, 409);
    if (stock.stock < qty) throw new OrderError(`${p.name} — المقاس ${it.size} خلص`, 409);
    const images = JSON.parse(p.images || '[]') as string[];
    const frames = JSON.parse(p.frames || '[]') as string[];
    const color =
      typeof it.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(it.color) ? it.color : '';
    return {
      productId: p.id,
      name: p.name,
      size: it.size,
      color,
      price: p.price,
      qty,
      image: frames[0] || images[0] || null,
    };
  });

  const subtotal = lines.reduce((n, l) => n + l.price * l.qty, 0);
  const shipping = shippingFor(city, subtotal);
  const total = subtotal + shipping;
  const wantsCard = input.paymentMethod === 'CARD';
  if (wantsCard && !paymobEnabled()) {
    throw new OrderError('الدفع بالكارت مش متاح دلوقتي — اختار الدفع عند الاستلام');
  }
  const paymentMethod = wantsCard ? 'CARD' : 'COD';

  const order = await prisma.$transaction(async (tx) => {
    for (const l of lines) {
      const res = await tx.sizeStock.updateMany({
        where: { productId: l.productId, size: l.size, stock: { gte: l.qty } },
        data: { stock: { decrement: l.qty } },
      });
      if (res.count !== 1) throw new OrderError(`${l.name} — المقاس ${l.size} خلص`, 409);
    }
    return tx.order.create({
      data: {
        number: newNumber(),
        status: 'PLACED',
        paymentMethod,
        paymentStatus: 'UNPAID',
        subtotal,
        shipping,
        total,
        customerName: name,
        phone,
        email: (input.email || '').trim() || null,
        city,
        address,
        notes: (input.notes || '').trim() || null,
        items: { create: lines },
      },
      include: { items: true },
    });
  });

  if (paymentMethod === 'CARD') {
    try {
      const pay = await createPaymobPayment({
        orderNumber: order.number,
        amountCents: total * 100,
        customer: { name, phone, email: order.email, city, address },
        items: lines.map((l) => ({ name: `${l.name} / ${l.size}${l.color ? ` / ${l.color}` : ''}`, price: l.price, qty: l.qty })),
      });
      if (pay) {
        await prisma.order.update({
          where: { id: order.id },
          data: { paymentRef: pay.paymobOrderId },
        });
        return { order, paymobUrl: pay.iframeUrl };
      }
    } catch (e) {
      console.error('Paymob init failed', e);
      await prisma.order.update({ where: { id: order.id }, data: { paymentMethod: 'COD' } });
      return { order, paymobUrl: null, paymobError: true };
    }
  }

  return { order, paymobUrl: null };
}
