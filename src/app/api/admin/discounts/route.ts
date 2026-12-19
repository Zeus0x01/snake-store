import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const baseSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((s) => s.toUpperCase().replace(/\s+/g, ''))
    .refine((s) => /^[A-Z0-9_-]+$/.test(s), 'code'),
  type: z.enum(['PERCENT', 'FIXED']),
  value: z.number().int().min(1).max(1_000_000),
  minOrderValue: z.number().int().min(0).max(10_000_000).nullable().optional(),
  maxDiscount: z.number().int().min(0).max(10_000_000).nullable().optional(),
  usageLimit: z.number().int().min(1).max(1_000_000).nullable().optional(),
  perCustomerLimit: z.number().int().min(1).max(1000).nullable().optional(),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  active: z.boolean().optional(),
  productIds: z.array(z.string().trim().min(1)).max(200).optional(),
  collectionIds: z.array(z.string().trim().min(1)).max(100).optional(),
});

const patchSchema = baseSchema.partial().extend({ id: z.string().trim().min(1) });

function parseDate(v: string | null | undefined) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function validateDiscount(type: string, value: number, maxDiscount: number | null | undefined) {
  if (type === 'PERCENT' && value > 100) return 'نسبة الخصم لا يمكن أن تتجاوز 100%';
  if (type === 'FIXED' && maxDiscount && maxDiscount !== value) return null;
  return null;
}

export async function GET() {
  const { admin, response } = await requireAdminApi('discounts.manage');
  if (!admin) return response;
  const [discounts, products, collections] = await Promise.all([
    prisma.discount.findMany({
      orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
      include: {
        products: { select: { productId: true } },
        collections: { select: { collectionId: true } },
        _count: { select: { redemptions: true } },
      },
    }),
    prisma.product.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.collection.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  const now = new Date();
  return NextResponse.json({
    ok: true,
    products,
    collections,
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
        status,
        productIds: d.products.map((p) => p.productId),
        collectionIds: d.collections.map((c) => c.collectionId),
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
  const err = validateDiscount(data.type, data.value, data.maxDiscount);
  if (err) return NextResponse.json({ ok: false, error: err }, { status: 400 });
  if (data.startsAt && data.expiresAt && parseDate(data.expiresAt)! <= parseDate(data.startsAt)!) {
    return NextResponse.json({ ok: false, error: 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية' }, { status: 400 });
  }
  try {
    const discount = await prisma.discount.create({
      data: {
        code: data.code,
        type: data.type,
        value: data.value,
        minOrderValue: data.minOrderValue ?? null,
        maxDiscount: data.maxDiscount ?? null,
        usageLimit: data.usageLimit ?? null,
        perCustomerLimit: data.perCustomerLimit ?? null,
        startsAt: parseDate(data.startsAt),
        expiresAt: parseDate(data.expiresAt),
        active: data.active ?? true,
        createdById: admin.id,
        products: data.productIds?.length ? { create: data.productIds.map((productId) => ({ productId })) } : undefined,
        collections: data.collectionIds?.length
          ? { create: data.collectionIds.map((collectionId) => ({ collectionId })) }
          : undefined,
      },
    });
    await logActivity({
      adminId: admin.id,
      action: 'DISCOUNT_CREATED',
      resourceType: 'Discount',
      resourceId: discount.id,
      summary: `إنشاء كوبون ${discount.code} (${discount.type === 'PERCENT' ? `${discount.value}%` : `${discount.value} EGP`})`,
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
  const { id, productIds, collectionIds, ...fields } = parsed.data;
  const existing = await prisma.discount.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الكوبون غير موجود' }, { status: 404 });
  const nextType = fields.type ?? existing.type;
  const nextValue = fields.value ?? existing.value;
  const err = validateDiscount(nextType, nextValue, fields.maxDiscount === undefined ? existing.maxDiscount : fields.maxDiscount);
  if (err) return NextResponse.json({ ok: false, error: err }, { status: 400 });
  const data: Prisma.DiscountUpdateInput = {};
  if (fields.code !== undefined) data.code = fields.code;
  if (fields.type !== undefined) data.type = fields.type;
  if (fields.value !== undefined) data.value = fields.value;
  if (fields.minOrderValue !== undefined) data.minOrderValue = fields.minOrderValue;
  if (fields.maxDiscount !== undefined) data.maxDiscount = fields.maxDiscount;
  if (fields.usageLimit !== undefined) data.usageLimit = fields.usageLimit;
  if (fields.perCustomerLimit !== undefined) data.perCustomerLimit = fields.perCustomerLimit;
  if (fields.startsAt !== undefined) data.startsAt = parseDate(fields.startsAt);
  if (fields.expiresAt !== undefined) data.expiresAt = parseDate(fields.expiresAt);
  if (fields.active !== undefined) data.active = fields.active;
  if (productIds !== undefined) data.products = { deleteMany: {}, create: productIds.map((productId) => ({ productId })) };
  if (collectionIds !== undefined) data.collections = { deleteMany: {}, create: collectionIds.map((collectionId) => ({ collectionId })) };
  try {
    const discount = await prisma.discount.update({ where: { id }, data });
    await logActivity({
      adminId: admin.id,
      action: 'DISCOUNT_UPDATED',
      resourceType: 'Discount',
      resourceId: id,
      summary: `تعديل كوبون ${discount.code}`,
      metadata: { changed: Object.keys(fields) },
    });
    return NextResponse.json({ ok: true, discount });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ ok: false, error: 'كود الكوبون مستخدم بالفعل' }, { status: 409 });
    }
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
