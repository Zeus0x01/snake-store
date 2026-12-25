// Pure upload helpers (no native imports).

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGE_WIDTH = 1600;

export type UploadFileInfo = {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
};

/**
 * Validates a picked image before upload. Returns an error message in Arabic when invalid.
 */
export function validateUploadCandidate(info: UploadFileInfo): string | null {
  if (!info.uri) return 'لم يتم اختيار صورة';
  if (typeof info.fileSize === 'number' && info.fileSize > MAX_UPLOAD_BYTES) {
    return 'حجم الصورة أكبر من 4MB — جرّب صورة أصغر';
  }
  const mime = (info.mimeType || '').toLowerCase();
  const name = (info.name || info.uri || '').toLowerCase();
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
  const allowedExt = /\.(jpe?g|png|webp|gif)$/.test(name);
  if (mime && !allowed.includes(mime) && !allowedExt) {
    return 'صيغة الصورة غير مدعومة (JPG / PNG / WEBP / GIF فقط)';
  }
  return null;
}

/** Builds FormData matching the existing /api/admin/media multipart contract (`file` field). */
export function buildUploadFormData(info: UploadFileInfo, opts?: { folder?: string; alt?: string; filename?: string }): FormData {
  const form = new FormData();
  const name = opts?.filename || info.name || `upload-${Date.now()}.jpg`;
  const type = info.mimeType || guessMime(name);
  // React Native FormData accepts { uri, name, type } objects for file parts.
  form.append('file', { uri: info.uri, name, type } as unknown as Blob);
  if (opts?.folder) form.append('folder', opts.folder);
  if (opts?.alt) form.append('alt', opts.alt);
  form.append('filename', name);
  return form;
}

export function guessMime(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}
