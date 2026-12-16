import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';
import { toAdminProduct } from '@/lib/admin-types';

const sizeSchema = z.object({
  size: z
    .string()
    .trim()
    .min(1)
    .max(6)
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9]+$/.test(s), 'invalid size'),
  stock: z.number().int().min(0).max(999),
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
  .max(500)
  .refine((v) => v.startsWith('/img/') || /^https?:\/\//i.test(v), 'invalid image');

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

const patchSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(2).max(100).optional(),
  nameAr: z.string().trim().min(1).max(100).optional(),
  sub: z.string().trim().min(1).max(200).optional(),
  blurb: z.string().trim().min(1).max(2000).optional(),
  care: z.string().trim().min(1).max(300).optional(),
  badge: z.string().trim().max(60).nullable().optional(),
  type: z.string().trim().min(1).max(30).optional(),
  code: z.string().trim().min(1).max(40).optional(),
  sizeLabel: z.string().trim().min(1).max(40).optional(),
  price: z.number().int().min(0).max(10_000_000).optional(),
  active: z.boolean().optional(),
  hot: z.boolean().optional(),
  color: hexColorSchema.optional(),
  variants: variantsSchema.optional(),
  image: imageSchema.optional(),
  sizes: sizesSchema.optional(),
});

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export async function PATCH(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  const raw = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'بيانات غير صالحة — راجع الحقول وحاول مرة أخرى' }, { status: 400 });
  }

  const { id, sizes, ...fields } = parsed.data;
  if (sizes === undefined && Object.keys(fields).length === 0) {
    return NextResponse.json({ ok: false, error: 'لا توجد تعديلات للحفظ' }, { status: 400 });
  }

  const existing = await prisma.product.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'المنتج غير موجود' }, { status: 404 });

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
  if (fields.active !== undefined) data.active = fields.active;
  if (fields.hot !== undefined) data.hot = fields.hot;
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
      // Changing the primary colour keeps the other colour options intact.
      data.variants = JSON.stringify([color, ...existingVariants.slice(1).map((v) => v.toLowerCase())]);
    }
  }
  if (fields.image !== undefined) {
    const existingImages = parseStringArray(existing.images);
    // Saving the editor with the same primary image must not drop extra
    // gallery photos (e.g. four-angle product shoots or colour photos).
    if (existingImages[0] !== fields.image) {
      data.images = JSON.stringify([fields.image]);
      data.frames = JSON.stringify([]);
    }
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (sizes !== undefined) {
        const keep = sizes.map((s) => s.size);
        await tx.sizeStock.deleteMany({
          where: { productId: id, size: { notIn: keep } },
        });
        for (const s of sizes) {
          await tx.sizeStock.upsert({
            where: { productId_size: { productId: id, size: s.size } },
            create: { productId: id, size: s.size, stock: s.stock },
            update: { stock: s.stock },
          });
        }
      }
      return tx.product.update({
        where: { id },
        data,
        include: { sizes: true },
      });
    });

    return NextResponse.json({ ok: true, product: toAdminProduct(updated) });
  } catch (e) {
    console.error('admin product update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حفظ التعديلات — حاول مرة أخرى' }, { status: 500 });
  }
}
