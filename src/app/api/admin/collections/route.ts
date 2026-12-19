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

export async function GET() {
  const { admin, response } = await requireAdminApi('collections.manage');
  if (!admin) return response;
  const [collections, products] = await Promise.all([
    prisma.collection.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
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
    collections: collections.map((c) => ({
      ...c,
      productIds: c.products.map((p) => p.productId),
      products: c.products.map((p) => p.product),
    })),
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('collections.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(body.name || '').trim();
  if (name.length < 2) return NextResponse.json({ ok: false, error: 'اسم المجموعة قصير جدًا' }, { status: 400 });
  const slug = slugify(String(body.slug || name)) || `collection-${Date.now().toString(36)}`;
  const productIds = Array.isArray(body.productIds) ? body.productIds.map(String) : [];
  if (await prisma.collection.findUnique({ where: { slug } })) {
    return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
  }
  try {
    const collection = await prisma.collection.create({
      data: {
        name,
        slug,
        description: body.description ? String(body.description).trim() : null,
        coverMediaId: body.coverMediaId ? String(body.coverMediaId) : null,
        active: body.active !== false,
        position: Number(body.position) || 0,
        products: productIds.length ? { create: productIds.map((productId, i) => ({ productId, position: i })) } : undefined,
      },
    });
    await logActivity({ adminId: admin.id, action: 'COLLECTION_CREATED', resourceType: 'Collection', resourceId: collection.id, summary: `إنشاء مجموعة ${collection.name}` });
    return NextResponse.json({ ok: true, collection }, { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء المجموعة — تحقق من اختيار المنتجات' }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('collections.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المجموعة مطلوب' }, { status: 400 });
  const existing = await prisma.collection.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'المجموعة غير موجودة' }, { status: 404 });
  const data: Prisma.CollectionUpdateInput = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2) return NextResponse.json({ ok: false, error: 'اسم المجموعة قصير جدًا' }, { status: 400 });
    data.name = name;
  }
  if (body.slug !== undefined) {
    const slug = slugify(String(body.slug));
    if (!slug) return NextResponse.json({ ok: false, error: 'الرابط المختصر غير صالح' }, { status: 400 });
    const owner = await prisma.collection.findUnique({ where: { slug } });
    if (owner && owner.id !== id) return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
    data.slug = slug;
  }
  if (body.description !== undefined) data.description = String(body.description || '').trim() || null;
  if (body.coverMediaId !== undefined) data.coverMediaId = body.coverMediaId ? String(body.coverMediaId) : null;
  if (body.active !== undefined) data.active = Boolean(body.active);
  if (body.position !== undefined) data.position = Number(body.position) || 0;
  if (Array.isArray(body.productIds)) {
    const productIds = body.productIds.map(String);
    data.products = { deleteMany: {}, create: productIds.map((productId, i) => ({ productId, position: i })) };
  }
  try {
    const collection = await prisma.collection.update({
      where: { id },
      data,
      include: { products: { select: { productId: true } } },
    });
    await logActivity({ adminId: admin.id, action: 'COLLECTION_UPDATED', resourceType: 'Collection', resourceId: id, summary: `تعديل مجموعة ${collection.name}` });
    return NextResponse.json({ ok: true, collection });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تعديل المجموعة' }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('collections.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المجموعة مطلوب' }, { status: 400 });
  const existing = await prisma.collection.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'المجموعة غير موجودة' }, { status: 404 });
  await prisma.collection.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'COLLECTION_DELETED', resourceType: 'Collection', resourceId: id, summary: `حذف مجموعة ${existing.name}` });
  return NextResponse.json({ ok: true });
}
