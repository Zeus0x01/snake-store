import crypto from 'crypto';
import { prisma } from './db';
import { shippingFor } from './money';
import { instapayEnabled } from './instapay';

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
  paymentMethod: 'INSTAPAY';
  items: { productId: string; size: string; color?: string; qty: number }[];
};

const PHONE = /^01[0125]\d{8}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function newNumber() {
  const d = new Date();
  const stamp = `${d.getFullYear()}`.slice(2) + String(d.getMonth() + 1).padStart(2, '0');
  const rand = crypto.randomInt(0, 36 ** 5).toString(36).padStart(5, '0').toUpperCase();
  return `SNK-${stamp}-${rand}`;
}

export async function createOrder(rawInput: Partial<NewOrderInput> | null | undefined) {
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Partial<NewOrderInput>;

  const name = (typeof input.customerName === 'string' ? input.customerName : '').trim();
  const phone = (typeof input.phone === 'string' ? input.phone : '').replace(/\s|-/g, '');
  const email = (typeof input.email === 'string' ? input.email : '').trim();
  const city = (typeof input.city === 'string' ? input.city : '').trim();
  const address = (typeof input.address === 'string' ? input.address : '').trim();
  const notes = (typeof input.notes === 'string' ? input.notes : '').trim();

  if (name.length < 2) throw new OrderError('يرجى كتابة الاسم بالكامل');
  if (name.length > 80) throw new OrderError('الاسم طويل جدًا');
  if (!PHONE.test(phone)) throw new OrderError('رقم الهاتف يجب أن يبدأ بـ 01 وأن يكون 11 رقمًا');
  if (email && (email.length > 160 || !EMAIL.test(email))) throw new OrderError('يرجى كتابة بريد إلكتروني صحيح');
  if (!city) throw new OrderError('يرجى اختيار المحافظة');
  if (city.length > 80) throw new OrderError('المحافظة غير صحيحة');
  if (address.length < 8) throw new OrderError('يرجى كتابة العنوان بالتفصيل (الشارع، رقم العقار، علامة مميزة)');
  if (address.length > 500) throw new OrderError('العنوان طويل جدًا');
  if (notes.length > 1000) throw new OrderError('الملاحظات طويلة جدًا');

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (!rawItems.length) throw new OrderError('السلة فارغة');
  if (rawItems.length > 20) throw new OrderError('عدد القطع كبير');

  const items = rawItems.map((raw) => {
    if (!raw || typeof raw !== 'object') throw new OrderError('بيانات السلة غير صحيحة');
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    const size = typeof raw.size === 'string' ? raw.size.trim() : '';
    if (!productId || !size || productId.length > 80 || size.length > 12) {
      throw new OrderError('بيانات السلة غير صحيحة');
    }
    const qty = Math.max(1, Math.min(9, Math.floor(Number(raw.qty) || 1)));
    const color = typeof raw.color === 'string' ? raw.color : '';
    return { productId, size, color, qty };
  });

  if (input.paymentMethod !== 'INSTAPAY') {
    throw new OrderError('الدفع عبر InstaPay فقط متاح حاليًا');
  }
  if (!instapayEnabled()) {
    throw new OrderError('الدفع عبر InstaPay غير متاح حاليًا. يرجى التواصل معنا عبر واتساب.', 503);
  }

  const ids = [...new Set(items.map((i) => i.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, active: true },
    include: { sizes: true },
  });

  const lines = items.map((it) => {
    const p = products.find((x) => x.id === it.productId);
    if (!p) throw new OrderError('المنتج غير متاح حاليًا', 409);
    if (p.price <= 0) throw new OrderError(`${p.name} — السعر غير محدد حاليًا`, 409);
    const { qty } = it;
    const stock = p.sizes.find((s) => s.size === it.size);
    if (!stock) throw new OrderError(`المقاس ${it.size} غير متاح لـ ${p.name}`, 409);
    if (stock.stock < qty) throw new OrderError(`${p.name} — المقاس ${it.size} غير متوفر`, 409);
    const images = JSON.parse(p.images || '[]') as string[];
    const frames = JSON.parse(p.frames || '[]') as string[];
    const variants = JSON.parse(p.variants || '[]') as string[];
    const color = /^#[0-9a-fA-F]{6}$/.test(it.color) ? it.color : '';
    const colorIndex = color ? variants.findIndex((v) => v.toLowerCase() === color.toLowerCase()) : -1;
    return {
      productId: p.id,
      name: p.name,
      size: it.size,
      color,
      price: p.price,
      qty,
      image: (colorIndex >= 0 && images[colorIndex]) || images[0] || frames[0] || null,
    };
  });

  const subtotal = lines.reduce((n, l) => n + l.price * l.qty, 0);
  const shipping = shippingFor(city, subtotal);
  const total = subtotal + shipping;

  const order = await prisma.$transaction(async (tx) => {
    for (const l of lines) {
      const res = await tx.sizeStock.updateMany({
        where: { productId: l.productId, size: l.size, stock: { gte: l.qty } },
        data: { stock: { decrement: l.qty } },
      });
      if (res.count !== 1) throw new OrderError(`${l.name} — المقاس ${l.size} غير متوفر`, 409);
    }
    return tx.order.create({
      data: {
        number: newNumber(),
        status: 'AWAITING_PAYMENT',
        paymentMethod: 'INSTAPAY',
        paymentStatus: 'UNPAID',
        subtotal,
        shipping,
        total,
        customerName: name,
        phone,
        email: email || null,
        city,
        address,
        notes: notes || null,
        items: { create: lines },
      },
      include: { items: true },
    });
  });

  return { order };
}
