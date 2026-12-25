import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { moneyText } from '@/lib/decimal';
import { toAdminProduct } from '@/lib/admin-types';
import { notifyLowStock } from '@/server/notifications';
import { lowStockThreshold, syncProductPublishTask } from '@/server/products';

export const dynamic = 'force-dynamic';

const sizeSchema = z.object({
  size: z
    .string()
    .trim()
    .min(1)
    .max(6)
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9]+$/.test(s), 'invalid size'),
  stock: z.number().int().min(0).max(99999),
  sku: z.string().trim().max(60).nullable().optional(),
  priceOverride: z.number().int().min(0).max(10_000_000).nullable().optional(),
  costOverride: z.number().min(0).max(999_999_999.99).nullable().optional(),
  image: z.string().trim().max(3_000_000).nullable().optional(),
  active: z.boolean().optional(),
});

const sizesSchema = z
  .array(sizeSchema)
  .min(1)
  .max(12)
  .superRefine((sizes, ctx) => {
    const seen = new Set<string>();
    sizes.forEach((s, i) => {
      if (seen.has(s.size)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'duplicate size', path: [i, 'size'] });
      }
      seen.add(s.size);
    });
  });

const imageSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (v) =>
      v.startsWith('/img/') ||
      v.startsWith('/uploads/') ||
      /^https?:\/\//i.test(v),
    'invalid image — upload the image file instead of pasting base64 data',
  );

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'invalid color')
  .transform((v) => v.toLowerCase());

const variantsSchema = z
  .array(hexColorSchema)
  .min(1)
  .max(12)
  .superRefine((variants, ctx) => {
    const seen = new Set<string>();
    variants.forEach((color, i) => {
      if (seen.has(color)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'duplicate color', path: [i] });
      }
      seen.add(color);
    });
  });

const statusSchema = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED', 'SCHEDULED']);

const patchSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(2).max(100).optional(),
  nameAr: z.string().trim().max(100).optional(),
  sub: z.string().trim().max(200).optional(),
  blurb: z.string().trim().max(2000).optional(),
  care: z.string().trim().max(300).optional(),
  badge: z.string().trim().max(60).nullable().optional(),
  type: z.string().trim().min(1).max(30).optional(),
  code: z.string().trim().min(1).max(40).optional(),
  sizeLabel: z.string().trim().min(1).max(40).optional(),
  price: z.number().int().min(0).max(10_000_000).optional(),
  cost: z.number().min(0).max(999_999_999.99).nullable().optional(),
  compareAtPrice: z.number().int().min(0).max(10_000_000).nullable().optional(),
  sku: z.string().trim().max(60).nullable().optional(),
  details: z.record(z.unknown()).nullable().optional(),
  lowStockLimit: z.number().int().min(0).max(9999).nullable().optional(),
  status: statusSchema.optional(),
  active: z.boolean().optional(),
  hot: z.boolean().optional(),
  color: hexColorSchema.optional(),
  variants: variantsSchema.optional(),
  image: imageSchema.optional(),
  images: z.array(imageSchema).min(1).max(12).optional(),
  sizes: sizesSchema.optional(),
  collectionIds: z.array(z.string().trim().min(1)).max(20).optional(),
  dropIds: z.array(z.string().trim().min(1)).max(50).optional(),
  recommendationIds: z.array(z.string().trim().min(1)).max(8).optional(),
  scheduledFor: z.string().trim().nullable().optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().max(80).optional().default(''),
  nameAr: z.string().trim().max(100).optional().default(''),
  type: z.string().trim().min(1).max(30).optional().default('piece'),
  code: z.string().trim().max(40).optional().default(''),
  sizeLabel: z.string().trim().min(1).max(40).optional().default('PIECE'),
  sub: z.string().trim().max(200).optional().default(''),
  blurb: z.string().trim().max(2000).optional().default(''),
  care: z.string().trim().max(300).optional().default(''),
  badge: z.string().trim().max(60).nullable().optional(),
  price: z.number().int().min(0).max(10_000_000).optional().default(0),
  cost: z.number().min(0).max(999_999_999.99).nullable().optional(),
  compareAtPrice: z.number().int().min(0).max(10_000_000).nullable().optional(),
  sku: z.string().trim().max(60).nullable().optional(),
  details: z.record(z.unknown()).nullable().optional(),
  lowStockLimit: z.number().int().min(0).max(9999).nullable().optional(),
  status: statusSchema.optional().default('ACTIVE'),
  active: z.boolean().optional().default(true),
  hot: z.boolean().optional().default(false),
  color: hexColorSchema.optional(),
  variants: variantsSchema.optional(),
  images: z.array(imageSchema).min(1).max(12),
  sizes: sizesSchema,
  collectionIds: z.array(z.string().trim().min(1)).max(20).optional(),
  dropIds: z.array(z.string().trim().min(1)).max(50).optional(),
  recommendationIds: z.array(z.string().trim().min(1)).max(8).optional(),
  scheduledFor: z.string().trim().nullable().optional(),
});

async function validateRecommendationIds(
  ids: string[] | undefined,
  selfId?: string,
): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  if (ids === undefined) return { ok: true, ids: [] };
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (unique.length > 8) {
    return { ok: false, error: 'يمكن اختيار 8 منتجات كحد أقصى في Complete the Look' };
  }
  if (selfId && unique.includes(selfId)) {
    return { ok: false, error: 'لا يمكن اقتراح المنتج نفسه ضمن Complete the Look' };
  }
  if (unique.length) {
    const found = await prisma.product.count({ where: { id: { in: unique } } });
    if (found !== unique.length) {
      return { ok: false, error: 'أحد المنتجات المقترحة غير موجود — حدّث الصفحة وحاول مرة أخرى' };
    }
  }
  return { ok: true, ids: unique };
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function csvEscape(value: unknown) {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('products.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const status = (url.searchParams.get('status') || 'ALL').toUpperCase();
  const stockFilter = (url.searchParams.get('stock') || '').toUpperCase();
  const collectionId = url.searchParams.get('collectionId') || '';
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(url.searchParams.get('pageSize') || '20', 10) || 20));
  const format = url.searchParams.get('format');

  const where: Prisma.ProductWhereInput = {};
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { nameAr: { contains: q, mode: 'insensitive' } },
      { sku: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
      { slug: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (status === 'ACTIVE') where.active = true;
  if (status === 'HIDDEN') where.active = false;
  if (['ACTIVE', 'DRAFT', 'ARCHIVED', 'SCHEDULED'].includes(status)) where.status = status;
  if (stockFilter === 'OUT') where.sizes = { some: { stock: 0 } };
  if (stockFilter === 'LOW') where.sizes = { some: { stock: { gt: 0, lte: 3 } } };
  if (collectionId) where.collections = { some: { collectionId } };

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: [{ active: 'desc' }, { hot: 'desc' }, { updatedAt: 'desc' }],
      include: {
        sizes: true,
        collections: { include: { collection: true } },
        drops: { include: { drop: { select: { id: true, name: true, status: true } } } },
        recommendations: {
          where: { kind: 'COMPLETE_THE_LOOK' },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: { recommendedProductId: true },
        },
        costHistory: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
      ...(format === 'csv' ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
    }),
    format === 'csv' ? Promise.resolve(0) : prisma.product.count({ where }),
  ]);

  if (format === 'csv') {
    const header = ['Name', 'Name AR', 'SKU', 'Status', 'Price', 'Cost', 'Compare At', 'Stock', 'Colors', 'Slug', 'Updated At'];
    const lines = [
      header.map(csvEscape).join(','),
      ...products.map((p) =>
        [
          p.name,
          p.nameAr,
          p.sku || '',
          p.status || (p.active ? 'ACTIVE' : 'ARCHIVED'),
          p.price,
          p.cost != null ? moneyText(p.cost) : '',
          p.compareAtPrice ?? '',
          p.sizes.reduce((sum, s) => sum + s.stock, 0),
          parseStringArray(p.variants).join(' '),
          p.slug,
          p.updatedAt.toISOString(),
        ]
          .map(csvEscape)
          .join(','),
      ),
    ];
    return new Response('\uFEFF' + lines.join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="snake-products-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    products: products.map((p) => ({
      ...toAdminProduct(p),
      status: p.status,
      compareAtPrice: p.compareAtPrice,
      sku: p.sku,
      details: p.details,
      lowStockLimit: p.lowStockLimit,
      updatedAt: p.updatedAt.toISOString(),
      collections: p.collections.map((c) => ({ id: c.collection.id, name: c.collection.name })),
      sizeDetails: p.sizes,
      dropIds: p.drops.map((d) => d.dropId),
      drops: p.drops.map((d) => d.drop),
      recommendationIds: p.recommendations.map((r) => r.recommendedProductId),
      scheduledFor: p.scheduledFor ? p.scheduledFor.toISOString() : null,
      costHistory: p.costHistory.map((h) => ({
        id: h.id,
        size: h.size,
        oldCost: h.oldCost != null ? moneyText(h.oldCost) : null,
        newCost: h.newCost != null ? moneyText(h.newCost) : null,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('products.edit');
  if (!admin) return response;

  const raw = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'بيانات المنتج غير مكتملة أو غير صالحة — راجع الاسم والصور والمقاسات' },
      { status: 400 },
    );
  }

  const fields = parsed.data;
  const slugBase = fields.slug ? slugify(fields.slug) : slugify(fields.name);
  if (fields.recommendationIds !== undefined && fields.recommendationIds.length > 8) {
    return NextResponse.json({ ok: false, error: 'يمكن اختيار 8 منتجات كحد أقصى في Complete the Look' }, { status: 400 });
  }
  if (fields.slug && !slugBase) {
    return NextResponse.json({ ok: false, error: 'الرابط المختصر يجب أن يحتوي على حروف إنجليزية أو أرقام' }, { status: 400 });
  }
  const slug = slugBase || `piece-${Date.now().toString(36)}`;

  const existing = await prisma.product.findFirst({
    where: { OR: [{ id: slug }, { slug }] },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل — جرّب رابطًا آخر' }, { status: 409 });
  }
  const recCheck = await validateRecommendationIds(fields.recommendationIds, slug);
  if (!recCheck.ok) return NextResponse.json({ ok: false, error: recCheck.error }, { status: 400 });
  if (fields.sku) {
    const skuOwner = await prisma.product.findUnique({ where: { sku: fields.sku } });
    if (skuOwner) return NextResponse.json({ ok: false, error: 'كود SKU مستخدم بالفعل' }, { status: 409 });
  }

  const variants = fields.variants ?? [fields.color ?? '#111111'];
  const color = variants[0];
  const code = fields.code || `SNK-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  const sizes = fields.sizes;
  const active = fields.status === 'ACTIVE' && fields.active !== false;
  const scheduledForDate = fields.scheduledFor ? new Date(fields.scheduledFor) : null;
  if (fields.scheduledFor && (!scheduledForDate || Number.isNaN(scheduledForDate.getTime()))) {
    return NextResponse.json({ ok: false, error: 'تاريخ الجدولة غير صالح' }, { status: 400 });
  }
  if (fields.status === 'SCHEDULED' && (!scheduledForDate || scheduledForDate.getTime() <= Date.now())) {
    return NextResponse.json({ ok: false, error: 'الجدولة تتطلب تاريخ نشر مستقبلي' }, { status: 400 });
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          id: slug,
          slug,
          name: fields.name,
          nameAr: fields.nameAr,
          type: fields.type,
          code,
          sizeLabel: fields.sizeLabel,
          sub: fields.sub,
          blurb: fields.blurb,
          price: fields.price,
          cost: fields.cost ?? null,
          compareAtPrice: fields.compareAtPrice ?? null,
          sku: fields.sku || null,
          details: (fields.details ?? undefined) as never,
          lowStockLimit: fields.lowStockLimit ?? null,
          color,
          accent: variants[0] || color,
          badge: fields.badge?.trim() ? fields.badge.trim() : null,
          hot: fields.hot,
          care: fields.care,
          images: JSON.stringify(fields.images),
          frames: JSON.stringify([]),
          variants: JSON.stringify(variants),
          active,
          status: active ? 'ACTIVE' : fields.status === 'ACTIVE' ? 'DRAFT' : fields.status,
          scheduledFor: fields.status === 'SCHEDULED' ? scheduledForDate : null,
          publishedAt: active ? new Date() : null,
          sizes: {
            create: sizes.map((s) => ({
              size: s.size,
              stock: s.stock,
              sku: s.sku || null,
              priceOverride: s.priceOverride ?? null,
              costOverride: s.costOverride ?? null,
              image: s.image || null,
              active: s.active !== false,
            })),
          },
          ...(fields.collectionIds?.length
            ? { collections: { create: fields.collectionIds.map((collectionId) => ({ collectionId })) } }
            : {}),
          ...(fields.dropIds?.length
            ? { drops: { create: [...new Set(fields.dropIds)].map((dropId, position) => ({ dropId, position })) } }
            : {}),
          ...(recCheck.ids.length
            ? {
                recommendations: {
                  create: recCheck.ids.map((recommendedProductId, position) => ({
                    recommendedProductId,
                    position,
                    kind: 'COMPLETE_THE_LOOK',
                  })),
                },
              }
            : {}),
        },
        include: { sizes: true },
      });
      const costRows: Prisma.ProductCostHistoryCreateManyInput[] = [];
      if (fields.cost != null) {
        costRows.push({
          productId: product.id,
          oldCost: null,
          newCost: fields.cost,
          changedById: admin.id,
          reason: 'PRODUCT_CREATED',
        });
      }
      for (const sizeRow of product.sizes) {
        const inputSize = sizes.find((s) => s.size === sizeRow.size);
        if (inputSize?.costOverride != null) {
          costRows.push({
            productId: product.id,
            variantId: sizeRow.id,
            size: sizeRow.size,
            oldCost: null,
            newCost: inputSize.costOverride,
            changedById: admin.id,
            reason: 'PRODUCT_CREATED',
          });
        }
      }
      if (costRows.length) await tx.productCostHistory.createMany({ data: costRows });
      return product;
    });
    await syncProductPublishTask(admin.id, created.id, created.status, created.scheduledFor);
    if (created.status === 'SCHEDULED') {
      await logActivity({
        adminId: admin.id,
        action: 'PRODUCT_SCHEDULED',
        resourceType: 'Product',
        resourceId: created.id,
        summary: `جدولة نشر المنتج ${created.name}`,
        metadata: { scheduledFor: created.scheduledFor?.toISOString() || null },
      });
    }
    await logActivity({
      adminId: admin.id,
      action: 'PRODUCT_CREATED',
      resourceType: 'Product',
      resourceId: created.id,
      summary: `إضافة منتج ${created.name}`,
      metadata: {
        price: created.price,
        cost: fields.cost != null ? moneyText(fields.cost) : null,
        sizeCosts: sizes
          .filter((s) => s.costOverride != null)
          .map((s) => ({ size: s.size, costOverride: moneyText(s.costOverride) })),
      },
    });
    return NextResponse.json({ ok: true, product: toAdminProduct(created) }, { status: 201 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ ok: false, error: 'الرابط المختصر أو SKU مستخدم بالفعل' }, { status: 409 });
    }
    console.error('admin product create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر إضافة المنتج — حاول مرة أخرى' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('products.edit');
  if (!admin) return response;

  const raw = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'بيانات غير صالحة — راجع الحقول وحاول مرة أخرى' }, { status: 400 });
  }

  const { id, sizes, collectionIds, dropIds, recommendationIds, scheduledFor, ...fields } = parsed.data as typeof parsed.data & {
    collectionIds?: string[];
    dropIds?: string[];
    recommendationIds?: string[];
    scheduledFor?: string | null;
  };
  if (
    sizes === undefined &&
    Object.keys(fields).length === 0 &&
    collectionIds === undefined &&
    dropIds === undefined &&
    recommendationIds === undefined &&
    scheduledFor === undefined
  ) {
    return NextResponse.json({ ok: false, error: 'لا توجد تعديلات للحفظ' }, { status: 400 });
  }

  const existing = await prisma.product.findUnique({ where: { id }, include: { sizes: true } });
  if (!existing) return NextResponse.json({ ok: false, error: 'المنتج غير موجود' }, { status: 404 });
  const recCheck = await validateRecommendationIds(recommendationIds, id);
  if (!recCheck.ok) return NextResponse.json({ ok: false, error: recCheck.error }, { status: 400 });

  const parsedScheduledFor = scheduledFor ? new Date(scheduledFor) : null;
  if (scheduledFor && (!parsedScheduledFor || Number.isNaN(parsedScheduledFor.getTime()))) {
    return NextResponse.json({ ok: false, error: 'تاريخ الجدولة غير صالح' }, { status: 400 });
  }
  const resultingStatus =
    fields.status !== undefined
      ? fields.status
      : fields.active !== undefined
        ? fields.active
          ? 'ACTIVE'
          : 'ARCHIVED'
        : existing.status || (existing.active ? 'ACTIVE' : 'ARCHIVED');
  const effectiveScheduledFor = scheduledFor !== undefined ? parsedScheduledFor : existing.scheduledFor;
  const schedulingChanged = fields.status === 'SCHEDULED' || scheduledFor !== undefined;
  if (resultingStatus === 'SCHEDULED' && schedulingChanged && (!effectiveScheduledFor || effectiveScheduledFor.getTime() <= Date.now())) {
    return NextResponse.json({ ok: false, error: 'الجدولة تتطلب تاريخ نشر مستقبلي' }, { status: 400 });
  }

  if (fields.sku) {
    const owner = await prisma.product.findUnique({ where: { sku: fields.sku } });
    if (owner && owner.id !== id) return NextResponse.json({ ok: false, error: 'كود SKU مستخدم بالفعل' }, { status: 409 });
  }

  const data: Prisma.ProductUpdateInput = {};
  if (fields.name !== undefined) data.name = fields.name;
  if (fields.nameAr !== undefined) data.nameAr = fields.nameAr;
  if (fields.sub !== undefined) data.sub = fields.sub;
  if (fields.blurb !== undefined) data.blurb = fields.blurb;
  if (fields.care !== undefined) data.care = fields.care;
  if (fields.badge !== undefined) data.badge = fields.badge ? fields.badge : null;
  if (fields.type !== undefined) data.type = fields.type;
  if (fields.code !== undefined) data.code = fields.code;
  if (fields.sizeLabel !== undefined) data.sizeLabel = fields.sizeLabel;
  if (fields.price !== undefined) data.price = fields.price;
  if (fields.cost !== undefined) data.cost = fields.cost ?? null;
  if (fields.compareAtPrice !== undefined) data.compareAtPrice = fields.compareAtPrice;
  if (fields.sku !== undefined) data.sku = fields.sku || null;
  if (fields.details !== undefined) data.details = (fields.details ?? Prisma.JsonNull) as never;
  if (fields.lowStockLimit !== undefined) data.lowStockLimit = fields.lowStockLimit;
  if (fields.hot !== undefined) data.hot = fields.hot;
  if (fields.status !== undefined) {
    data.status = fields.status;
    data.active = fields.status === 'ACTIVE';
    if (fields.status === 'ACTIVE') {
      if (!existing.publishedAt) data.publishedAt = new Date();
      data.scheduledFor = null;
    } else if (fields.status === 'SCHEDULED') {
      data.publishedAt = null;
      data.scheduledFor = effectiveScheduledFor;
    } else {
      data.scheduledFor = null;
    }
  } else if (fields.active !== undefined) {
    data.active = fields.active;
    data.status = fields.active ? 'ACTIVE' : 'ARCHIVED';
    if (fields.active && !existing.publishedAt) data.publishedAt = new Date();
    if (!fields.active) data.scheduledFor = null;
  } else if (resultingStatus === 'SCHEDULED' && scheduledFor !== undefined) {
    data.scheduledFor = effectiveScheduledFor;
  }
  const existingVariants = parseStringArray(existing.variants);
  if (fields.variants !== undefined) {
    data.variants = JSON.stringify(fields.variants);
    data.color = fields.variants[0];
  } else if (fields.color !== undefined) {
    const color = fields.color;
    data.color = color;
    if (existingVariants.length <= 1) {
      data.variants = JSON.stringify([color]);
    } else if (existingVariants[0]?.toLowerCase() !== color) {
      data.variants = JSON.stringify([color, ...existingVariants.slice(1).map((v) => v.toLowerCase())]);
    }
  }
  if (fields.images !== undefined) {
    data.images = JSON.stringify(fields.images);
    data.frames = JSON.stringify([]);
  } else if (fields.image !== undefined) {
    const existingImages = parseStringArray(existing.images);
    if (existingImages[0] !== fields.image) data.images = JSON.stringify([fields.image]);
  }
  if (collectionIds !== undefined) {
    data.collections = {
      deleteMany: {},
      create: collectionIds.map((collectionId) => ({ collectionId })),
    };
  }
  if (dropIds !== undefined) {
    data.drops = {
      deleteMany: {},
      create: [...new Set(dropIds)].map((dropId, position) => ({ dropId, position })),
    };
  }

  try {
    const sizeCostChanges: { size: string; before: string | null; after: string | null }[] = [];
    const alertThreshold = lowStockThreshold(
      fields.lowStockLimit !== undefined ? fields.lowStockLimit : existing.lowStockLimit,
    );
    const { updated, stockAlerts } = await prisma.$transaction(async (tx) => {
      const alerts: { productId: string; size: string; stock: number; name: string }[] = [];
      if (sizes !== undefined) {
        const currentSizes = await tx.sizeStock.findMany({ where: { productId: id } });
        const keep = sizes.map((s) => s.size);
        const removed = currentSizes.filter((s) => !keep.includes(s.size.toUpperCase()));
        for (const variant of removed) {
          if (variant.stock > 0) {
            await tx.inventoryMovement.create({
              data: {
                productId: id,
                variantId: variant.id,
                size: variant.size,
                delta: -variant.stock,
                previousQty: variant.stock,
                newQty: 0,
                reason: 'MANUAL_CORRECTION',
                referenceType: 'SIZE_DELETED',
                referenceId: id,
                note: 'حذف مقاس من محرر المنتج',
                adminId: admin.id,
              },
            });
          }
        }
        if (removed.length) {
          await tx.sizeStock.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
        }
        for (const s of sizes) {
          const current = currentSizes.find((c) => c.size.toUpperCase() === s.size);
          if (current) {
            const nextStock = s.stock;
            if (s.costOverride !== undefined) {
              const before = current.costOverride != null ? moneyText(current.costOverride) : null;
              const after = s.costOverride != null ? moneyText(s.costOverride) : null;
              if (before !== after) {
                sizeCostChanges.push({ size: current.size, before, after });
                await tx.productCostHistory.create({
                  data: {
                    productId: id,
                    variantId: current.id,
                    size: current.size,
                    oldCost: current.costOverride,
                    newCost: s.costOverride ?? null,
                    changedById: admin.id,
                    reason: 'PRODUCT_UPDATED',
                  },
                });
              }
            }
            const updatedSize = await tx.sizeStock.update({
              where: { id: current.id },
              data: {
                stock: nextStock,
                sku: s.sku === undefined ? current.sku : s.sku || null,
                priceOverride: s.priceOverride === undefined ? current.priceOverride : s.priceOverride,
                costOverride: s.costOverride === undefined ? current.costOverride : s.costOverride,
                image: s.image === undefined ? current.image : s.image || null,
                active: s.active === undefined ? current.active : s.active,
              },
            });
            if (nextStock !== current.stock) {
              await tx.inventoryMovement.create({
                data: {
                  productId: id,
                  variantId: current.id,
                  size: current.size,
                  delta: nextStock - current.stock,
                  previousQty: current.stock,
                  newQty: nextStock,
                  reason: 'MANUAL_CORRECTION',
                  referenceType: 'PRODUCT_EDITOR',
                  referenceId: id,
                  note: 'تعديل المخزون من محرر المنتج',
                  adminId: admin.id,
                },
              });
              if (nextStock <= alertThreshold) alerts.push({ productId: id, size: current.size, stock: nextStock, name: fields.name || existing.name });
            }
            void updatedSize;
          } else {
            const createdSize = await tx.sizeStock.create({
              data: {
                productId: id,
                size: s.size,
                stock: s.stock,
                sku: s.sku || null,
                priceOverride: s.priceOverride ?? null,
                costOverride: s.costOverride ?? null,
                image: s.image || null,
                active: s.active !== false,
              },
            });
            if (s.costOverride != null) {
              sizeCostChanges.push({ size: s.size, before: null, after: moneyText(s.costOverride) });
              await tx.productCostHistory.create({
                data: {
                  productId: id,
                  variantId: createdSize.id,
                  size: s.size,
                  oldCost: null,
                  newCost: s.costOverride,
                  changedById: admin.id,
                  reason: 'PRODUCT_UPDATED',
                },
              });
            }
            if (s.stock > 0) {
              await tx.inventoryMovement.create({
                data: {
                  productId: id,
                  variantId: createdSize.id,
                  size: s.size,
                  delta: s.stock,
                  previousQty: 0,
                  newQty: s.stock,
                  reason: 'OPENING_BALANCE',
                  referenceType: 'PRODUCT_EDITOR',
                  referenceId: id,
                  adminId: admin.id,
                },
              });
            }
            if (s.stock <= alertThreshold) alerts.push({ productId: id, size: s.size, stock: s.stock, name: fields.name || existing.name });
          }
        }
      }
      if (recommendationIds !== undefined) {
        await tx.productRecommendation.deleteMany({ where: { productId: id, kind: 'COMPLETE_THE_LOOK' } });
        if (recCheck.ids.length) {
          await tx.productRecommendation.createMany({
            data: recCheck.ids.map((recommendedProductId, position) => ({
              productId: id,
              recommendedProductId,
              position,
              kind: 'COMPLETE_THE_LOOK',
            })),
          });
        }
      }
      const updatedProduct = await tx.product.update({
        where: { id },
        data,
        include: { sizes: true },
      });
      if (fields.cost !== undefined) {
        const beforeBase = existing.cost != null ? moneyText(existing.cost) : null;
        const afterBase = fields.cost != null ? moneyText(fields.cost) : null;
        if (beforeBase !== afterBase) {
          await tx.productCostHistory.create({
            data: {
              productId: id,
              oldCost: existing.cost ?? null,
              newCost: fields.cost ?? null,
              changedById: admin.id,
              reason: 'PRODUCT_UPDATED',
            },
          });
        }
      }
      return { updated: updatedProduct, stockAlerts: alerts };
    });

    await syncProductPublishTask(admin.id, id, updated.status, updated.scheduledFor);
    if (updated.status === 'SCHEDULED') {
      await logActivity({
        adminId: admin.id,
        action: 'PRODUCT_SCHEDULED',
        resourceType: 'Product',
        resourceId: id,
        summary: `جدولة نشر المنتج ${updated.name}`,
        metadata: { scheduledFor: updated.scheduledFor?.toISOString() || null },
      });
    }
    for (const alert of stockAlerts) {
      void notifyLowStock(alert.productId, alert.name, alert.size, alert.stock);
    }
    await logActivity({
      adminId: admin.id,
      action: 'PRODUCT_UPDATED',
      resourceType: 'Product',
      resourceId: id,
      summary: `تعديل المنتج ${updated.name}`,
      metadata: {
        fields: Object.keys(fields),
        sizesUpdated: sizes !== undefined,
        recommendationsUpdated: recommendationIds !== undefined,
        price: { before: existing.price, after: fields.price ?? existing.price },
        cost: {
          before: existing.cost != null ? moneyText(existing.cost) : null,
          after: fields.cost !== undefined ? (fields.cost != null ? moneyText(fields.cost) : null) : existing.cost != null ? moneyText(existing.cost) : null,
        },
        sizeCostChanges,
      },
    });
    return NextResponse.json({ ok: true, product: toAdminProduct(updated) });
  } catch (e) {
    console.error('admin product update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حفظ التعديلات — حاول مرة أخرى' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('products.edit');
  if (!admin) return response;
  const url = new URL(request.url);
  let id = url.searchParams.get('id') || '';
  if (!id) {
    const raw = await request.json().catch(() => null);
    id = raw && typeof raw === 'object' ? String((raw as { id?: unknown }).id || '') : '';
  }
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المنتج مطلوب' }, { status: 400 });

  const existing = await prisma.product.findUnique({
    where: { id },
    include: { _count: { select: { items: true } } },
  });
  if (!existing) return NextResponse.json({ ok: false, error: 'المنتج غير موجود' }, { status: 404 });

  try {
    if (existing._count.items > 0) {
      const archived = await prisma.product.update({
        where: { id },
        data: { active: false, hot: false, status: 'ARCHIVED' },
        include: { sizes: true },
      });
      await logActivity({
        adminId: admin.id,
        action: 'PRODUCT_ARCHIVED',
        resourceType: 'Product',
        resourceId: id,
        summary: `أرشفة المنتج ${existing.name} (مرتبط بطلبات سابقة)`,
      });
      return NextResponse.json({
        ok: true,
        archived: true,
        deleted: false,
        product: toAdminProduct(archived),
        message: 'المنتج مرتبط بطلبات سابقة فتم أرشفته بدل الحذف النهائي.',
      });
    }

    await prisma.product.delete({ where: { id } });
    await logActivity({
      adminId: admin.id,
      action: 'PRODUCT_DELETED',
      resourceType: 'Product',
      resourceId: id,
      summary: `حذف المنتج ${existing.name}`,
    });
    return NextResponse.json({ ok: true, archived: false, deleted: true });
  } catch (e) {
    console.error('admin product delete failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حذف المنتج — حاول مرة أخرى' }, { status: 500 });
  }
}
