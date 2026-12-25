import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  ALLOWED_IMAGE_MIMES,
  isSafeExternalImageUrl,
  sanitizeUploadFilename,
  sanitizeUploadFolder,
} from '@/lib/image-validation';
import {
  deleteStoredImage,
  isUploadUrl,
  saveStoredImageDataUrl,
  saveUploadedFile,
} from '@/lib/media-files';

export const dynamic = 'force-dynamic';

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

  const limited = await rateLimit(`media:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const contentType = request.headers.get('content-type') || '';
  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') {
        return NextResponse.json({ ok: false, error: 'يرجى اختيار صورة للرفع' }, { status: 400 });
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json({ ok: false, error: 'حجم الصورة أكبر من 4MB — اضغطها أولًا' }, { status: 400 });
      }
      const declared = String(file.type || '').toLowerCase();
      if (declared && !(ALLOWED_IMAGE_MIMES as readonly string[]).includes(declared)) {
        return NextResponse.json({ ok: false, error: 'صيغة الصورة غير مدعومة (JPG / PNG / WEBP / GIF فقط)' }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const folder = sanitizeUploadFolder(form.get('folder'), 'uploads');
      const saved = await saveUploadedFile(buffer, {
        declaredMime: declared || null,
        folder,
        maxBytes: MAX_BYTES,
      });
      if (!saved.ok) {
        return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
      }
      const validation = saved;
      const asset = await prisma.mediaAsset.create({
        data: {
          url: saved.url,
          storageKey: saved.storageKey,
          filename: sanitizeUploadFilename(form.get('filename') || file.name, 'upload'),
          mimeType: validation.mime,
          width: validation.width,
          height: validation.height,
          sizeBytes: validation.sizeBytes,
          folder,
          alt: String(form.get('alt') || '').slice(0, 300) || null,
          createdBy: admin.id,
        },
      });
      await logActivity({
        adminId: admin.id,
        action: 'MEDIA_UPLOADED',
        resourceType: 'MediaAsset',
        resourceId: asset.id,
        summary: `رفع صورة ${asset.filename}`,
        metadata: { mimeType: validation.mime, width: validation.width, height: validation.height, bytes: validation.sizeBytes },
      });
      return NextResponse.json({ ok: true, asset }, { status: 201 });
    }

    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const url = String(body.url || '').trim();
    if (!url || url.length > 6_000_000) {
      return NextResponse.json({ ok: false, error: 'رابط الصورة غير صالح' }, { status: 400 });
    }

    let mimeType = 'image/*';
    let sizeBytes = url.length;
    let imageMeta: { width: number; height: number } | null = null;
    let storedUrl = url;
    let storageKey: string | null = null;
    let width: number | null = null;
    let height: number | null = null;

    if (url.startsWith('/img/')) {
      if (url.length > 300 || url.includes('..') || /[\u0000-\u001f<>"'`\\]/.test(url)) {
        return NextResponse.json({ ok: false, error: 'رابط الصورة غير صالح' }, { status: 400 });
      }
    } else if (isUploadUrl(url)) {
      if (url.length > 300 || /[\u0000-\u001f<>"'`\\]/.test(url)) {
        return NextResponse.json({ ok: false, error: 'رابط الصورة غير صالح' }, { status: 400 });
      }
    } else if (url.startsWith('data:')) {
      // Old clients could send a base64 image. Store it as a file, never in the DB.
      const saved = await saveStoredImageDataUrl(url, {
        folder: sanitizeUploadFolder(body.folder, 'library'),
        maxBytes: MAX_BYTES,
      });
      if (!saved.ok) return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
      storedUrl = saved.url;
      storageKey = saved.storageKey;
      mimeType = saved.mime;
      sizeBytes = saved.sizeBytes;
      width = saved.width;
      height = saved.height;
      imageMeta = { width: saved.width, height: saved.height };
    } else if (isSafeExternalImageUrl(url)) {
      // Remote URL is stored as a reference only; it is never fetched server-side.
    } else {
      return NextResponse.json({ ok: false, error: 'رابط الصورة غير صالح' }, { status: 400 });
    }

    const asset = await prisma.mediaAsset.create({
      data: {
        url: storedUrl,
        storageKey,
        filename: sanitizeUploadFilename(body.filename, 'image'),
        mimeType,
        width,
        height,
        sizeBytes,
        folder: sanitizeUploadFolder(body.folder, 'library'),
        alt: String(body.alt || '').slice(0, 300) || null,
        createdBy: admin.id,
      },
    });
    await logActivity({
      adminId: admin.id,
      action: 'MEDIA_ADDED',
      resourceType: 'MediaAsset',
      resourceId: asset.id,
      summary: `إضافة صورة ${asset.filename}`,
      metadata: { mimeType, bytes: sizeBytes, ...(imageMeta || {}) },
    });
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
  const remainingWithFile = await prisma.mediaAsset.count({
    where: {
      OR: [
        { url: asset.url },
        ...(asset.storageKey ? [{ storageKey: asset.storageKey }] : []),
      ],
    },
  });
  if (remainingWithFile === 0) await deleteStoredImage({ url: asset.url, storageKey: asset.storageKey });
  await logActivity({ adminId: admin.id, action: 'MEDIA_DELETED', resourceType: 'MediaAsset', resourceId: id, summary: `حذف صورة ${asset.filename}` });
  return NextResponse.json({ ok: true });
}
