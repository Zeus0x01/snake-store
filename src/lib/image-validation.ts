export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export const DEFAULT_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const DEFAULT_MAX_IMAGE_PIXELS = 32_000_000;
export const DEFAULT_MAX_IMAGE_DIMENSION = 10_000;

export type ImageDimensions = { width: number; height: number };
export type ImageValidationResult =
  | { ok: true; mime: AllowedImageMime; width: number; height: number; sizeBytes: number }
  | { ok: false; error: string };

export function isAllowedImageMime(mime: string): mime is AllowedImageMime {
  return (ALLOWED_IMAGE_MIMES as readonly string[]).includes(mime);
}

export function detectImageMime(buffer: Buffer): AllowedImageMime | null {
  if (!buffer || buffer.length < 4) return null;
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  const gifHeader = buffer.length >= 6 ? buffer.subarray(0, 6).toString('ascii') : '';
  if (gifHeader === 'GIF89a' || gifHeader === 'GIF87a') return 'image/gif';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function pngDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 24) return null;
  if (buffer.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

function gifDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 10) return null;
  const width = buffer.readUInt16LE(6);
  const height = buffer.readUInt16LE(8);
  if (!width || !height) return null;
  return { width, height };
}

function jpegDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 4) return null;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = buffer[offset + 1];
    while (marker === 0xff && offset + 2 < buffer.length) {
      offset += 1;
      marker = buffer[offset + 1];
    }
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xda) break; // Start of scan; no SOF found before image data
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (offset + 7 > buffer.length) return null;
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      if (!width || !height) return null;
      return { width, height };
    }
    offset += length;
  }
  return null;
}

function webpDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 30) return null;
  const chunk = buffer.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return width && height ? { width, height } : null;
  }
  if (chunk === 'VP8 ') {
    if (buffer.length < 30) return null;
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return width && height ? { width, height } : null;
  }
  if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width && height ? { width, height } : null;
  }
  return null;
}

export function readImageDimensions(buffer: Buffer, mime: AllowedImageMime): ImageDimensions | null {
  if (mime === 'image/png') return pngDimensions(buffer);
  if (mime === 'image/jpeg') return jpegDimensions(buffer);
  if (mime === 'image/gif') return gifDimensions(buffer);
  if (mime === 'image/webp') return webpDimensions(buffer);
  return null;
}

export function validateImageBuffer(
  buffer: Buffer,
  declaredMime?: string | null,
  limits?: { maxBytes?: number; maxPixels?: number; maxDimension?: number },
): ImageValidationResult {
  const maxBytes = limits?.maxBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  const maxPixels = limits?.maxPixels ?? DEFAULT_MAX_IMAGE_PIXELS;
  const maxDimension = limits?.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;
  if (!buffer || buffer.length === 0) return { ok: false, error: 'الملف فارغ' };
  if (buffer.length > maxBytes) return { ok: false, error: 'حجم الصورة كبير جدًا' };
  const detected = detectImageMime(buffer);
  if (!detected) {
    return { ok: false, error: 'محتوى الملف ليس صورة صالحة (JPG / PNG / WEBP / GIF فقط)' };
  }
  const declared = declaredMime ? declaredMime.toLowerCase().trim() : '';
  if (declared && declared !== 'image/*' && declared !== detected) {
    return { ok: false, error: 'نوع الصورة المعلن لا يطابق محتوى الملف' };
  }
  const dims = readImageDimensions(buffer, detected);
  if (!dims) return { ok: false, error: 'تعذّر قراءة أبعاد الصورة — الملف قد يكون تالفًا' };
  if (dims.width > maxDimension || dims.height > maxDimension) {
    return { ok: false, error: 'أبعاد الصورة كبيرة جدًا' };
  }
  if (dims.width * dims.height > maxPixels) {
    return { ok: false, error: 'عدد بكسلات الصورة كبير جدًا' };
  }
  return { ok: true, mime: detected, width: dims.width, height: dims.height, sizeBytes: buffer.length };
}

export function validateImageDataUrl(
  dataUrl: string,
  limits?: { maxBytes?: number; maxPixels?: number; maxDimension?: number },
): { ok: true; mime: AllowedImageMime; buffer: Buffer; width: number; height: number; sizeBytes: number } | { ok: false; error: string } {
  if (typeof dataUrl !== 'string' || dataUrl.length > 6_000_000) return { ok: false, error: 'الصورة كبيرة جدًا' };
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return { ok: false, error: 'رابط الصورة غير صالح' };
  const declared = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, '');
  if (base64.length > Math.ceil((limits?.maxBytes ?? DEFAULT_MAX_IMAGE_BYTES) / 3) * 4 + 8) {
    return { ok: false, error: 'حجم الصورة كبير جدًا' };
  }
  const buffer = Buffer.from(base64, 'base64');
  const result = validateImageBuffer(buffer, declared, limits);
  if (!result.ok) return result;
  return { ...result, buffer };
}

export function sanitizeUploadFilename(raw: unknown, fallback = 'image') {
  const base = String(raw || '')
    .split(/[/\\]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (base || fallback).slice(0, 160);
}

export function sanitizeUploadFolder(raw: unknown, fallback = 'uploads') {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
  return clean || fallback;
}

export function isSafeExternalImageUrl(raw: string) {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value || value.length > 2048) return false;
  if (/[\s\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.startsWith('//')) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}
