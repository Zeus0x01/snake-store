import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 4 * 1024 * 1024;

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('media.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const folder = (url.searchParams.get('folder') || '').trim();
  const where: Record<string, unknown> = {};
  if (q) where.OR = [{ filename: { contains: q, mode: 'insensitive' } }, { alt: { contains: q, mode: 'insensitive' } }];
  if (folder) where.folder = folder;
  const assets = await prisma.mediaAsset.findMany({
    where: where as never,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return NextResponse.json({ ok: true, assets });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('media.manage');
  if (!admin) return response;

  const contentType = request.headers.get('content-type') || '';
  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') {
        return NextResponse.json({ ok: false, error: 'يرجى اختيار صورة للرفع' }, { status: 400 });
      }
      if (!ALLOWED.includes(file.type)) {
        return NextResponse.json({ ok: false, error: 'صيغة الصورة غير مدعومة (JPG / PNG / WEBP / GIF فقط)' }, { status: 400 });
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json({ ok: false, error: 'حجم الصورة أكبر من 4MB — اضغطها أولًا' }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const dataUrl = `data:${file.type};base64,${buffer.toString('base64')}`;
      const asset = await prisma.mediaAsset.create({
        data: {
          url: dataUrl,
          filename: String(form.get('filename') || file.name || 'upload').slice(0, 200),
          mimeType: file.type,
          sizeBytes: file.size,
          folder: String(form.get('folder') || 'uploads').slice(0, 60),
          alt: String(form.get('alt') || '').slice(0, 300) || null,
          createdBy: admin.id,
        },
      });
      await logActivity({ adminId: admin.id, action: 'MEDIA_UPLOADED', resourceType: 'MediaAsset', resourceId: asset.id, summary: `رفع صورة ${asset.filename}` });
      return NextResponse.json({ ok: true, asset }, { status: 201 });
    }

    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const url = String(body.url || '').trim();
    if (!url || !(url.startsWith('/img/') || /^https?:\/\//i.test(url) || /^data:image\/(png|jpeg|webp|gif);base64,/i.test(url))) {
      return NextResponse.json({ ok: false, error: 'رابط الصورة غير صالح' }, { status: 400 });
    }
    if (url.length > 6_000_000) return NextResponse.json({ ok: false, error: 'الصورة كبيرة جدًا' }, { status: 400 });
    const asset = await prisma.mediaAsset.create({
      data: {
        url,
        filename: String(body.filename || 'image').slice(0, 200),
        mimeType: url.startsWith('data:') ? url.slice(5, url.indexOf(';')) : 'image/*',
        sizeBytes: url.length,
        folder: String(body.folder || 'library').slice(0, 60),
        alt: String(body.alt || '').slice(0, 300) || null,
        createdBy: admin.id,
      },
    });
    await logActivity({ adminId: admin.id, action: 'MEDIA_ADDED', resourceType: 'MediaAsset', resourceId: asset.id, summary: `إضافة صورة ${asset.filename}` });
    return NextResponse.json({ ok: true, asset }, { status: 201 });
  } catch (e) {
    console.error('media upload failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر رفع الصورة — حاول مرة أخرى' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('media.manage');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الصورة مطلوب' }, { status: 400 });
  const asset = await prisma.mediaAsset.findUnique({ where: { id } });
  if (!asset) return NextResponse.json({ ok: false, error: 'الصورة غير موجودة' }, { status: 404 });

  const [productImages, proofs, lookbookImages, productsUsing, lookbooksUsing] = await Promise.all([
    prisma.productImage.count({ where: { mediaId: id } }),
    prisma.paymentSubmission.count({ where: { proofMediaId: id } }),
    prisma.lookbookImage.count({ where: { mediaId: id } }),
    prisma.product.count({ where: { images: { contains: asset.url } } }),
    prisma.lookbookImage.count({ where: { imageUrl: { contains: asset.url } } }),
  ]);
  if (productImages + proofs + lookbookImages + productsUsing + lookbooksUsing > 0) {
    return NextResponse.json(
      { ok: false, error: 'الصورة مستخدمة في المنتجات أو المحتوى — أزلها من هناك أولًا' },
      { status: 409 },
    );
  }
  await prisma.mediaAsset.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'MEDIA_DELETED', resourceType: 'MediaAsset', resourceId: id, summary: `حذف صورة ${asset.filename}` });
  return NextResponse.json({ ok: true });
}
