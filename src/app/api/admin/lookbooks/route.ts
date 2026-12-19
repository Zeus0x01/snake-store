import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function slugify(v: string) {
  return v.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

function normalizeImages(input: unknown) {
  if (!Array.isArray(input)) return [];
  return input
    .map((raw, i) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const imageUrl = String(item.imageUrl || '').trim();
      const mediaId = item.mediaId ? String(item.mediaId) : null;
      if (!imageUrl && !mediaId) return null;
      return {
        imageUrl: imageUrl || null,
        mediaId,
        caption: item.caption ? String(item.caption).trim().slice(0, 300) : null,
        position: Number.isFinite(Number(item.position)) ? Number(item.position) : i,
      };
    })
    .filter((v): v is NonNullable<typeof v> => Boolean(v))
    .slice(0, 30);
}

export async function GET() {
  const { admin, response } = await requireAdminApi('lookbooks.manage');
  if (!admin) return response;
  const [lookbooks, media] = await Promise.all([
    prisma.lookbook.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
      include: { images: { orderBy: { position: 'asc' } } },
    }),
    prisma.mediaAsset.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
  ]);
  return NextResponse.json({ ok: true, lookbooks, media });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('lookbooks.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = String(body.title || '').trim();
  if (title.length < 2) return NextResponse.json({ ok: false, error: 'عنوان اللوك بوك قصير جدًا' }, { status: 400 });
  const slug = slugify(String(body.slug || title)) || `lookbook-${Date.now().toString(36)}`;
  if (await prisma.lookbook.findUnique({ where: { slug } })) {
    return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
  }
  const images = normalizeImages(body.images);
  try {
    const lookbook = await prisma.lookbook.create({
      data: {
        title,
        slug,
        coverMediaId: body.coverMediaId ? String(body.coverMediaId) : null,
        published: Boolean(body.published),
        position: Number(body.position) || 0,
        images: images.length ? { create: images } : undefined,
      },
      include: { images: { orderBy: { position: 'asc' } } },
    });
    await logActivity({ adminId: admin.id, action: 'LOOKBOOK_CREATED', resourceType: 'Lookbook', resourceId: lookbook.id, summary: `إنشاء لوك بوك ${lookbook.title}` });
    return NextResponse.json({ ok: true, lookbook }, { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء اللوك بوك' }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('lookbooks.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف اللوك بوك مطلوب' }, { status: 400 });
  const existing = await prisma.lookbook.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'اللوك بوك غير موجود' }, { status: 404 });
  const data: Record<string, unknown> = {};
  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (title.length < 2) return NextResponse.json({ ok: false, error: 'العنوان قصير جدًا' }, { status: 400 });
    data.title = title;
  }
  if (body.slug !== undefined) {
    const slug = slugify(String(body.slug));
    if (!slug) return NextResponse.json({ ok: false, error: 'الرابط المختصر غير صالح' }, { status: 400 });
    const owner = await prisma.lookbook.findUnique({ where: { slug } });
    if (owner && owner.id !== id) return NextResponse.json({ ok: false, error: 'الرابط المختصر مستخدم بالفعل' }, { status: 409 });
    data.slug = slug;
  }
  if (body.coverMediaId !== undefined) data.coverMediaId = body.coverMediaId ? String(body.coverMediaId) : null;
  if (body.published !== undefined) data.published = Boolean(body.published);
  if (body.position !== undefined) data.position = Number(body.position) || 0;
  if (Array.isArray(body.images)) {
    data.images = { deleteMany: {}, create: normalizeImages(body.images) };
  }
  try {
    const lookbook = await prisma.lookbook.update({
      where: { id },
      data: data as never,
      include: { images: { orderBy: { position: 'asc' } } },
    });
    await logActivity({ adminId: admin.id, action: 'LOOKBOOK_UPDATED', resourceType: 'Lookbook', resourceId: id, summary: `تعديل لوك بوك ${lookbook.title}` });
    return NextResponse.json({ ok: true, lookbook });
  } catch {
    return NextResponse.json({ ok: false, error: 'تعذّر تعديل اللوك بوك' }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('lookbooks.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف اللوك بوك مطلوب' }, { status: 400 });
  const existing = await prisma.lookbook.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'اللوك بوك غير موجود' }, { status: 404 });
  await prisma.lookbook.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'LOOKBOOK_DELETED', resourceType: 'Lookbook', resourceId: id, summary: `حذف لوك بوك ${existing.title}` });
  return NextResponse.json({ ok: true });
}
