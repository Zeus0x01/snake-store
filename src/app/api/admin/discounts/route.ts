import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const discountTypeSchema = z.enum(['PERCENT', 'FIXED', 'FREE_SHIPPING', 'BXGY', 'FIRST_ORDER']);

const codeSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .transform((s) => s.toUpperCase().replace(/\s+/g, ''))
  .refine((s) => /^[A-Z0-9_-]+$/.test(s), 'code');

const baseSchema = z.object({
  code: codeSchema.optional(),
  type: discountTypeSchema,
  value: z.number().int().min(0).max(1_000_000).optional(),
  minOrderValue: z.number().int().min(0).max(10_000_000).nullable().optional(),
  maxDiscount: z.number().int().min(0).max(10_000_000).nullable().optional(),
  usageLimit: z.number().int().min(1).max(1_000_000).nullable().optional(),
  perCustomerLimit: z.number().int().min(1).max(1000).nullable().optional(),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  active: z.boolean().optional(),
  automatic: z.boolean().optional(),
  buyQuantity: z.number().int().min(1).max(1000).nullable().optional(),
  getQuantity: z.number().int().min(1).max(1000).nullable().optional(),
  dropId: z.string().trim().min(1).nullable().optional(),
  customerIds: z.array(z.string().trim().min(1)).max(500).optional(),
  productIds: z.array(z.string().trim().min(1)).max(200).optional(),
  collectionIds: z.array(z.string().trim().min(1)).max(100).optional(),
});

const patchSchema = baseSchema.partial().extend({ id: z.string().trim().min(1) });

function parseDateField(v: string | null | undefined): { ok: true; value: Date | null } | { ok: false } {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { ok: false };
  return { ok: true, value: d };
}

function normalizeValue(type: string, value: number) {
  if (type === 'FREE_SHIPPING' || type === 'BXGY') return 0;
  return value;
}

function validateDiscount(input: {
  type: string;
  value: number;
  buyQuantity?: number | null;
  getQuantity?: number | null;
}) {
  if (input.type === 'PERCENT') {
    if (input.value < 1 || input.value > 100) return 'نسبة الخصم يجب أن تكون بين 1 و100%';
  } else if (input.type === 'FIXED') {
    if (input.value <= 0) return 'قيمة الخصم يجب أن تكون أكبر من صفر';
  } else if (input.type === 'FIRST_ORDER') {
    if (input.value < 1 || input.value > 100) return 'نسبة خصم الطلب الأول يجب أن تكون بين 1 و100%';
  } else if (input.type === 'BXGY') {
    const buy = Math.floor(Number(input.buyQuantity) || 0);
    const get = Math.floor(Number(input.getQuantity) || 0);
    if (buy < 1 || get < 1) return 'عرض اشترِ واحصل يتطلب كميتين صحيحتين (اشترِ ≥ 1، احصل على ≥ 1)';
  }
  return null;
}

function describeDiscount(type: string, value: number, buy?: number | null, get?: number | null) {
  if (type === 'PERCENT') return `${value}%`;
  if (type === 'FIXED') return `${value} EGP`;
  if (type === 'FREE_SHIPPING') return 'شحن مجاني';
  if (type === 'BXGY') return `اشترِ ${buy ?? 0} واحصل على ${get ?? 0}`;
  if (type === 'FIRST_ORDER') return `${value}% للطلب الأول`;
  return type;
}

function uniqueIds(ids: string[] | undefined) {
  return [...new Set(ids || [])];
}

async function validateRelations(input: {
  dropId?: string | null;
  customerIds?: string[];
}): Promise<string | null> {
  if (input.dropId) {
    const drop = await prisma.drop.findUnique({ where: { id: input.dropId }, select: { id: true } });
    if (!drop) return 'الدروب المحدد غير موجود';
  }
  const customerIds = uniqueIds(input.customerIds);
  if (customerIds.length) {
    const count = await prisma.customer.count({ where: { id: { in: customerIds } } });
    if (count !== customerIds.length) return 'بعض العملاء المحددين غير موجودين';
  }
  return null;
}

export async function GET() {
  const { admin, response } = await requireAdminApi('discounts.manage');
  if (!admin) return response;
  const [discounts, products, collections, drops] = await Promise.all([
    prisma.discount.findMany({
      orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
      include: {
        products: { select: { productId: true } },
        collections: { select: { collectionId: true } },
        customers: { select: { customerId: true } },
        drop: { select: { id: true, name: true } },
        _count: { select: { redemptions: true } },
      },
    }),
    prisma.product.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.collection.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.drop.findMany({ select: { id: true, name: true, status: true }, orderBy: [{ isCurrent: 'desc' }, { number: 'desc' }] }),
  ]);
  const now = new Date();
  return NextResponse.json({
    ok: true,
    products,
    collections,
    drops,
    discounts: discounts.map((d) => {
      const status =
        !d.active
          ? 'DISABLED'
          : d.startsAt && d.startsAt > now
            ? 'SCHEDULED'
            : d.expiresAt && d.expiresAt < now
              ? 'EXPIRED'
              : d.usageLimit && d._count.redemptions >= d.usageLimit
                ? 'USED_UP'
                : 'ACTIVE';
      return {
        id: d.id,
        code: d.code,
        type: d.type,
        value: d.value,
        minOrderValue: d.minOrderValue,
        maxDiscount: d.maxDiscount,
        usageLimit: d.usageLimit,
        perCustomerLimit: d.perCustomerLimit,
        startsAt: d.startsAt,
        expiresAt: d.expiresAt,
        active: d.active,
        automatic: d.automatic,
        buyQuantity: d.buyQuantity,
        getQuantity: d.getQuantity,
        dropId: d.dropId,
        dropName: d.drop?.name ?? null,
        status,
        productIds: d.products.map((p) => p.productId),
        collectionIds: d.collections.map((c) => c.collectionId),
        customerIds: d.customers.map((c) => c.customerId),
        redemptionsCount: d._count.redemptions,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      };
    }),
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('discounts.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const parsed = baseSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'بيانات الكوبون غير صالحة — تحقق من الكود والقيمة والتواريخ' }, { status: 400 });
  }
  const data = parsed.data;
  const automatic = data.automatic ?? false;
  const value = normalizeValue(data.type, data.value ?? 0);
  const err = validateDiscount({ type: data.type, value, buyQuantity: data.buyQuantity, getQuantity: data.getQuantity });
  if (err) return NextResponse.json({ ok: false, error: err }, { status: 400 });

  let code = data.code;
  if (!code) {
    if (!automatic) return NextResponse.json({ ok: false, error: 'كود الكوبون مطلوب' }, { status: 400 });
    code = `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  const startsAtParsed = parseDateField(data.startsAt);
  const expiresAtParsed = parseDateField(data.expiresAt);
  if (!startsAtParsed.ok || !expiresAtParsed.ok) {
    return NextResponse.json({ ok: false, error: 'أحد التواريخ غير صالح' }, { status: 400 });
  }
  if (startsAtParsed.value && expiresAtParsed.value && expiresAtParsed.value <= startsAtParsed.value) {
    return NextResponse.json({ ok: false, error: 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية' }, { status: 400 });
  }
  const relationErr = await validateRelations({ dropId: data.dropId, customerIds: data.customerIds });
  if (relationErr) return NextResponse.json({ ok: false, error: relationErr }, { status: 400 });

  try {
    const customerIds = uniqueIds(data.customerIds);
    const discount = await prisma.discount.create({
      data: {
        code,
        type: data.type,
        value,
        minOrderValue: data.minOrderValue ?? null,
        maxDiscount: data.maxDiscount ?? null,
        usageLimit: data.usageLimit ?? null,
        perCustomerLimit: data.perCustomerLimit ?? null,
        startsAt: startsAtParsed.value,
        expiresAt: expiresAtParsed.value,
        active: data.active ?? true,
        automatic,
        buyQuantity: data.type === 'BXGY' ? data.buyQuantity ?? null : null,
        getQuantity: data.type === 'BXGY' ? data.getQuantity ?? null : null,
        createdById: admin.id,
        dropId: data.dropId ?? null,
        products: data.productIds?.length ? { create: uniqueIds(data.productIds).map((productId) => ({ productId })) } : undefined,
        collections: data.collectionIds?.length
          ? { create: uniqueIds(data.collectionIds).map((collectionId) => ({ collectionId })) }
          : undefined,
        customers: customerIds.length ? { create: customerIds.map((customerId) => ({ customerId })) } : undefined,
      },
    });
    await logActivity({
      adminId: admin.id,
      action: 'DISCOUNT_CREATED',
      resourceType: 'Discount',
      resourceId: discount.id,
      summary: `إنشاء ${automatic ? 'خصم تلقائي' : 'كوبون'} ${discount.code} (${describeDiscount(discount.type, discount.value, discount.buyQuantity, discount.getQuantity)})`,
    });
    return NextResponse.json({ ok: true, discount }, { status: 201 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ ok: false, error: 'كود الكوبون مستخدم بالفعل' }, { status: 409 });
    }
    console.error('discount create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء الكوبون' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('discounts.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'بيانات الكوبون غير صالحة' }, { status: 400 });
  const { id, productIds, collectionIds, customerIds, dropId, ...fields } = parsed.data;
  const existing = await prisma.discount.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الكوبون غير موجود' }, { status: 404 });

  const nextType = fields.type ?? existing.type;
  const nextValue = normalizeValue(nextType, fields.value ?? existing.value);
  const nextBuy = fields.buyQuantity !== undefined ? fields.buyQuantity : existing.buyQuantity;
  const nextGet = fields.getQuantity !== undefined ? fields.getQuantity : existing.getQuantity;
  const err = validateDiscount({ type: nextType, value: nextValue, buyQuantity: nextBuy, getQuantity: nextGet });
  if (err) return NextResponse.json({ ok: false, error: err }, { status: 400 });

  const startsAtParsed = fields.startsAt !== undefined ? parseDateField(fields.startsAt) : { ok: true as const, value: existing.startsAt };
  const expiresAtParsed = fields.expiresAt !== undefined ? parseDateField(fields.expiresAt) : { ok: true as const, value: existing.expiresAt };
  if (!startsAtParsed.ok || !expiresAtParsed.ok) {
    return NextResponse.json({ ok: false, error: 'أحد التواريخ غير صالح' }, { status: 400 });
  }
  if (startsAtParsed.value && expiresAtParsed.value && expiresAtParsed.value <= startsAtParsed.value) {
    return NextResponse.json({ ok: false, error: 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية' }, { status: 400 });
  }
  if (dropId !== undefined || customerIds !== undefined) {
    const relationErr = await validateRelations({ dropId: dropId ?? null, customerIds });
    if (relationErr) return NextResponse.json({ ok: false, error: relationErr }, { status: 400 });
  }

  const data: Prisma.DiscountUpdateInput = {};
  if (fields.code !== undefined) data.code = fields.code;
  if (fields.type !== undefined) data.type = fields.type;
  data.value = nextValue;
  if (fields.minOrderValue !== undefined) data.minOrderValue = fields.minOrderValue;
  if (fields.maxDiscount !== undefined) data.maxDiscount = fields.maxDiscount;
  if (fields.usageLimit !== undefined) data.usageLimit = fields.usageLimit;
  if (fields.perCustomerLimit !== undefined) data.perCustomerLimit = fields.perCustomerLimit;
  data.startsAt = startsAtParsed.value;
  data.expiresAt = expiresAtParsed.value;
  if (fields.active !== undefined) data.active = fields.active;
  if (fields.automatic !== undefined) data.automatic = fields.automatic;
  data.buyQuantity = nextType === 'BXGY' ? nextBuy ?? null : null;
  data.getQuantity = nextType === 'BXGY' ? nextGet ?? null : null;
  if (dropId !== undefined) {
    data.drop = dropId ? { connect: { id: dropId } } : { disconnect: true };
  }
  if (productIds !== undefined) {
    data.products = { deleteMany: {}, create: uniqueIds(productIds).map((productId) => ({ productId })) };
  }
  if (collectionIds !== undefined) {
    data.collections = { deleteMany: {}, create: uniqueIds(collectionIds).map((collectionId) => ({ collectionId })) };
  }
  if (customerIds !== undefined) {
    data.customers = { deleteMany: {}, create: uniqueIds(customerIds).map((customerId) => ({ customerId })) };
  }

  try {
    const discount = await prisma.discount.update({ where: { id }, data });
    await logActivity({
      adminId: admin.id,
      action: 'DISCOUNT_UPDATED',
      resourceType: 'Discount',
      resourceId: id,
      summary: `تعديل ${discount.automatic ? 'خصم تلقائي' : 'كوبون'} ${discount.code}`,
      metadata: {
        changed: [
          ...Object.keys(fields),
          ...(dropId !== undefined ? ['dropId'] : []),
          ...(customerIds !== undefined ? ['customerIds'] : []),
          ...(productIds !== undefined ? ['productIds'] : []),
          ...(collectionIds !== undefined ? ['collectionIds'] : []),
        ],
      },
    });
    return NextResponse.json({ ok: true, discount });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ ok: false, error: 'كود الكوبون مستخدم بالفعل' }, { status: 409 });
    }
    console.error('discount update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تعديل الكوبون' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('discounts.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الكوبون مطلوب' }, { status: 400 });
  const existing = await prisma.discount.findUnique({ where: { id }, include: { _count: { select: { redemptions: true } } } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الكوبون غير موجود' }, { status: 404 });
  if (existing._count.redemptions > 0) {
    const discount = await prisma.discount.update({ where: { id }, data: { active: false } });
    await logActivity({ adminId: admin.id, action: 'DISCOUNT_DISABLED', resourceType: 'Discount', resourceId: id, summary: `تعطيل كوبون ${existing.code} (له استخدامات سابقة)` });
    return NextResponse.json({ ok: true, deleted: false, disabled: true, discount });
  }
  await prisma.discount.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'DISCOUNT_DELETED', resourceType: 'Discount', resourceId: id, summary: `حذف كوبون ${existing.code}` });
  return NextResponse.json({ ok: true, deleted: true });
}
