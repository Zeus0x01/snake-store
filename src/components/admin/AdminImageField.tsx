'use client';

import { useState } from 'react';
import { adminFetch, useAdminToast } from '@/components/admin/AdminUI';

export default function AdminImageField({
  label,
  value,
  onChange,
  folder = 'uploads',
  hint,
  inputId,
  allowUrl = true,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  hint?: string;
  inputId?: string;
  allowUrl?: boolean;
  className?: string;
}) {
  const toast = useAdminToast();
  const [uploading, setUploading] = useState(false);

  async function upload(file: File) {
    if (!file) return;
    setUploading(true);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('folder', folder);
    const res = await adminFetch<{ asset?: { url?: string } }>('/api/admin/media', { method: 'POST', body: fd });
    setUploading(false);
    if (!res.ok || !res.data.asset?.url) {
      toast(res.data.error || 'تعذّر رفع الصورة', true);
      return;
    }
    onChange(res.data.asset.url);
    toast('تم رفع الصورة وربطها');
  }

  return (
    <div className={`ad-field ad-image-field ${className}`.trim()}>
      <span>{label}</span>
      <div className="ad-image-field-box">
        <div className="ad-image-field-preview">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" />
          ) : (
            <span className="ad-image-field-empty">لا توجد صورة</span>
          )}
        </div>
        <div className="ad-image-field-actions">
          <label className={`ad-btn ad-btn--dark ad-btn--sm ad-upload-inline${uploading ? ' is-busy' : ''}`}>
            {uploading ? 'جاري الرفع…' : value ? 'استبدال الصورة' : 'رفع صورة'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={uploading}
              data-upload-target={label}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void upload(file);
              }}
            />
          </label>
          {value && (
            <button type="button" className="ad-btn ad-btn--sm ad-btn--red" onClick={() => onChange('')} disabled={uploading}>
              إزالة
            </button>
          )}
        </div>
      </div>
      {allowUrl && (
        <input
          id={inputId}
          className="ad-input ad-input-ltr"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="أو ألصق رابط الصورة /img/... أو https://..."
        />
      )}
      {hint && <small>{hint}</small>}
    </div>
  );
}
