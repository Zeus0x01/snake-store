import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { del, put } from '@vercel/blob';
import {
  sanitizeUploadFolder,
  validateImageBuffer,
  validateImageDataUrl,
  type AllowedImageMime,
} from './image-validation';

export const UPLOADS_URL_PREFIX = '/uploads';

const MIME_EXT: Record<AllowedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function useBlobStorage() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function uploadsRoot() {
  return path.join(process.cwd(), 'public', 'uploads');
}

function safeRelativeKey(folder: string, filename: string) {
  const cleanFolder = sanitizeUploadFolder(folder, 'uploads');
  const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '');
  return `${cleanFolder}/${cleanName}`;
}

function resolveUploadPath(relativeKey: string) {
  const root = uploadsRoot();
  const full = path.resolve(root, relativeKey);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

export async function saveStoredImageBuffer(
  buffer: Buffer,
  opts: { folder?: string | null; mime: AllowedImageMime },
): Promise<{ url: string; storageKey: string; sizeBytes: number }> {
  const folder = sanitizeUploadFolder(opts.folder, 'uploads');
  const filename = `${randomUUID().replace(/-/g, '').slice(0, 20)}.${MIME_EXT[opts.mime]}`;

  if (useBlobStorage()) {
    const pathname = `${folder}/${filename}`;
    const blob = await put(pathname, buffer, {
      access: 'public',
      contentType: opts.mime,
    });
    return {
      url: blob.url,
      storageKey: blob.pathname,
      sizeBytes: buffer.length,
    };
  }

  const relativeKey = safeRelativeKey(folder, filename);
  const full = resolveUploadPath(relativeKey);
  if (!full) throw new Error('Invalid upload path');
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buffer);
  return {
    url: `${UPLOADS_URL_PREFIX}/${relativeKey}`,
    storageKey: relativeKey,
    sizeBytes: buffer.length,
  };
}

export async function saveStoredImageDataUrl(
  dataUrl: string,
  opts: { folder?: string | null; maxBytes?: number },
): Promise<
  | { ok: true; url: string; storageKey: string; sizeBytes: number; mime: AllowedImageMime; width: number; height: number }
  | { ok: false; error: string }
> {
  const validation = validateImageDataUrl(dataUrl, { maxBytes: opts.maxBytes });
  if (!validation.ok) return validation;
  const saved = await saveStoredImageBuffer(validation.buffer, {
    folder: opts.folder,
    mime: validation.mime,
  });
  return {
    ok: true,
    ...saved,
    mime: validation.mime,
    width: validation.width,
    height: validation.height,
  };
}

export async function saveUploadedFile(
  buffer: Buffer,
  opts: { declaredMime?: string | null; folder?: string | null; maxBytes?: number },
): Promise<
  | { ok: true; url: string; storageKey: string; sizeBytes: number; mime: AllowedImageMime; width: number; height: number }
  | { ok: false; error: string }
> {
  const validation = validateImageBuffer(buffer, opts.declaredMime ?? null, { maxBytes: opts.maxBytes });
  if (!validation.ok) return validation;
  const saved = await saveStoredImageBuffer(buffer, { folder: opts.folder, mime: validation.mime });
  return {
    ok: true,
    ...saved,
    mime: validation.mime,
    width: validation.width,
    height: validation.height,
  };
}

export function isUploadUrl(url: string) {
  return typeof url === 'string' && url.startsWith(`${UPLOADS_URL_PREFIX}/`) && !url.includes('..');
}

export async function deleteStoredImage(asset: {
  url?: string | null;
  storageKey?: string | null;
}): Promise<void> {
  const url = asset.url || '';
  if (isUploadUrl(url)) {
    let relativeKey = '';
    if (asset.storageKey && !asset.storageKey.includes('..')) {
      relativeKey = asset.storageKey.replace(/^\/+/, '');
    } else {
      relativeKey = url.slice(UPLOADS_URL_PREFIX.length + 1);
    }
    if (!relativeKey) return;
    const full = resolveUploadPath(relativeKey);
    if (!full) return;
    try {
      await fs.unlink(full);
    } catch {
      // Missing file is fine; the DB row is already gone.
    }
    return;
  }

  if (useBlobStorage() && url.startsWith('http')) {
    try {
      await del(url);
    } catch {
      // Missing blob is fine; the DB row is already gone.
    }
  }
}