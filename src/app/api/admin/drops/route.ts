import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function slugify(v: string) {
  return v.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

function parseDate(v: unknown) {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET() {
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const [drops, products] = await Promise.all([
    prisma.drop.findMany({
      orderBy: [{ isCurrent: 'desc' }, { number: 'desc' }],
      include: { products: { include: { product: { select: { id: true, name: true, images: true } } } } },
    }),
    prisma.product.findMany({ select: { id: true, name: true, images: true }, orderBy: { name: 'asc' } }),
  ]);
  return NextResponse.json({
    ok: true,
    products: products.map((p) => {
      let image = '';
      try {
        image = (JSON.parse(p.images) as string[])[0] || '';
      } catch {}
      return { id: p.id, name: p.name, image };
    }),
    drops: drops.map((d) => ({
      ...d,
      productIds: d.products.map((p) => p.productId),
      products: d.products.map((p) => p.product),
    })),
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(body.name || '').trim();
  if (name.length < 2) return NextResponse.json({ ok: false, error: 'اسم الدروب قصير جدًا' }, { status: 400 });
  const last = await prisma.drop.findFirst({ orderBy: { number: 'desc' }, select: { number: true } });
  const number = Number(body.number) > 0 ? Math.floor(Number(body.number)) : (last?.number || 0) + 1;
  const slug = slugify(String(body.slug || name)) || `drop-${number}`;
  if (await prisma.drop.findUnique({ where: { slug } })) {
    return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
  }
  const status = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'].includes(String(body.status)) ? String(body.status) : 'DRAFT';
  const isCurrent = Boolean(body.isCurrent);
  const productIds = Array.isArray(body.productIds) ? body.productIds.map(String) : [];
  try {
    const drop = await prisma.$transaction(async (tx) => {
      if (isCurrent) await tx.drop.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } });
      return tx.drop.create({
        data: {
          name,
          slug,
          number,
          description: body.description ? String(body.description).trim() : null,
          coverMediaId: body.coverMediaId ? String(body.coverMediaId) : null,
          releaseDate: parseDate(body.releaseDate),
          status,
          isCurrent,
          publishedAt: status === 'PUBLISHED' ? new Date() : null,
          products: productIds.length ? { create: productIds.map((productId, i) => ({ productId, position: i })) } : undefined,
        },
      });
    });
    await logActivity({ adminId: admin.id, action: 'DROP_CREATED', resourceType: 'Drop', resourceId: drop.id, summary: `إنشاء دروب ${drop.name}` });
    return NextResponse.json({ ok: true, drop }, { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء الدروب — تحقق من البيانات والمنتجات' }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الدروب مطلوب' }, { status: 400 });
  const existing = await prisma.drop.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الدروب غير موجود' }, { status: 404 });
  const data: Prisma.DropUpdateInput = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2) return NextResponse.json({ ok: false, error: 'اسم الدروب قصير جدًا' }, { status: 400 });
    data.name = name;
  }
  if (body.slug !== undefined) {
    const slug = slugify(String(body.slug));
    if (!slug) return NextResponse.json({ ok: false, error: 'الرابط المختصر غير صالح' }, { status: 400 });
    const owner = await prisma.drop.findUnique({ where: { slug } });
    if (owner && owner.id !== id) return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
    data.slug = slug;
  }
  if (body.number !== undefined && Number(body.number) > 0) data.number = Math.floor(Number(body.number));
  if (body.description !== undefined) data.description = String(body.description || '').trim() || null;
  if (body.coverMediaId !== undefined) data.coverMediaId = body.coverMediaId ? String(body.coverMediaId) : null;
  if (body.releaseDate !== undefined) data.releaseDate = parseDate(body.releaseDate);
  if (body.status !== undefined && ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'].includes(String(body.status))) {
    data.status = String(body.status);
    if (body.status === 'PUBLISHED' && !existing.publishedAt) data.publishedAt = new Date();
  }
  if (body.isCurrent !== undefined) data.isCurrent = Boolean(body.isCurrent);
  if (Array.isArray(body.productIds)) {
    const productIds = body.productIds.map(String);
    data.products = { deleteMany: {}, create: productIds.map((productId, i) => ({ productId, position: i })) };
  }
  try {
    const drop = await prisma.$transaction(async (tx) => {
      if (body.isCurrent === true) await tx.drop.updateMany({ where: { isCurrent: true, NOT: { id } }, data: { isCurrent: false } });
      return tx.drop.update({ where: { id }, data });
    });
    await logActivity({ adminId: admin.id, action: 'DROP_UPDATED', resourceType: 'Drop', resourceId: id, summary: `تعديل الدروب ${drop.name}` });
    return NextResponse.json({ ok: true, drop });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تعديل الدروب' }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الدروب مطلوب' }, { status: 400 });
  const existing = await prisma.drop.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الدروب غير موجود' }, { status: 404 });
  await prisma.drop.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'DROP_DELETED', resourceType: 'Drop', resourceId: id, summary: `حذف دروب ${existing.name}` });
  return NextResponse.json({ ok: true });
}
