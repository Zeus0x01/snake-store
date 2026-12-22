'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, useDebounced, fmtDateTime } from '@/components/admin/AdminUI';

type MediaAsset = {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  folder: string;
  alt: string | null;
  createdAt: string;
};

function prettyBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function MediaClient() {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [folder, setFolder] = useState('');
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadFolder, setUploadFolder] = useState('uploads');
  const [uploadAlt, setUploadAlt] = useState('');
  const [urlValue, setUrlValue] = useState('');
  const [urlFolder, setUrlFolder] = useState('library');
  const [urlAlt, setUrlAlt] = useState('');
  const [addingUrl, setAddingUrl] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [preview, setPreview] = useState<MediaAsset | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dq.trim()) p.set('q', dq.trim());
    if (folder.trim()) p.set('folder', folder.trim());
    return p.toString();
  }, [dq, folder]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ assets?: MediaAsset[] }>(`/api/admin/media${query ? `?${query}` : ''}`);
    if (res.ok) setAssets(res.data.assets || []);
    else toast(res.data.error || 'تعذّر تحميل مكتبة الوسائط', true);
    setLoading(false);
  }, [query, toast]);

  useEffect(() => { void load(); }, [load]);

  async function uploadFile(file: File) {
    if (!file) return;
    setUploading(true);
    const form = new FormData();
    form.set('file', file);
    form.set('folder', uploadFolder || 'uploads');
    form.set('alt', uploadAlt);
    const res = await adminFetch('/api/admin/media', { method: 'POST', body: form });
    setUploading(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر رفع الصورة', true);
      return;
    }
    toast('تم رفع الصورة إلى المكتبة');
    setUploadAlt('');
    void load();
  }

  async function addByUrl() {
    const url = urlValue.trim();
    if (!url) {
      toast('أدخل رابط الصورة أولًا', true);
      return;
    }
    setAddingUrl(true);
    const res = await adminFetch('/api/admin/media', {
      method: 'POST',
      json: { url, folder: urlFolder || 'library', alt: urlAlt, filename: url.split('/').pop() || 'image' },
    });
    setAddingUrl(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إضافة الصورة', true);
      return;
    }
    toast('تمت إضافة الصورة إلى المكتبة');
    setUrlValue('');
    setUrlAlt('');
    void load();
  }

  async function removeAsset(asset: MediaAsset) {
    if (!window.confirm(`حذف الصورة "${asset.filename}" نهائيًا؟`)) return;
    setDeletingId(asset.id);
    const res = await adminFetch(`/api/admin/media?id=${encodeURIComponent(asset.id)}`, { method: 'DELETE' });
    setDeletingId('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف الصورة', true);
      return;
    }
    toast('تم حذف الصورة');
    if (preview?.id === asset.id) setPreview(null);
    void load();
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast('تم نسخ رابط الصورة');
    } catch {
      toast('تعذّر النسخ من المتصفح', true);
    }
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>مكتبة الوسائط</h1>
          <p>ارفع صور المنتجات والمحتوى أو أضف روابط خارجية آمنة، ثم استخدم الرابط في المنتجات والمحتوى واللوك بوك.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      <div className="ad-grid ad-grid--2" style={{ marginBottom: 14 }}>
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>رفع صورة</h2>
              <p>JPG / PNG / WEBP / GIF — حتى 4MB</p>
            </div>
          </div>
          <div className="ad-card-body ad-stack">
            <label className="ad-field">
              <span>الصورة</span>
              <input
                className="ad-input"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                  e.target.value = '';
                }}
              />
            </label>
            <div className="ad-form-grid">
              <label className="ad-field">
                <span>المجلد</span>
                <input className="ad-input ad-input-ltr" value={uploadFolder} onChange={(e) => setUploadFolder(e.target.value)} placeholder="uploads" />
              </label>
              <label className="ad-field">
                <span>نص بديل (Alt)</span>
                <input className="ad-input" value={uploadAlt} onChange={(e) => setUploadAlt(e.target.value)} placeholder="وصف الصورة" maxLength={300} />
              </label>
            </div>
            {uploading && <div className="ad-small ad-muted">جاري رفع الصورة ومعالجتها…</div>}
          </div>
        </div>

        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>إضافة برابط</h2>
              <p>رابط /img/ محلي أو رابط https آمن</p>
            </div>
          </div>
          <div className="ad-card-body ad-stack">
            <label className="ad-field">
              <span>رابط الصورة</span>
              <input
                className="ad-input ad-input-ltr"
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                placeholder="https://example.com/image.webp"
              />
            </label>
            <div className="ad-form-grid">
              <label className="ad-field">
                <span>المجلد</span>
                <input className="ad-input ad-input-ltr" value={urlFolder} onChange={(e) => setUrlFolder(e.target.value)} placeholder="library" />
              </label>
              <label className="ad-field">
                <span>نص بديل (Alt)</span>
                <input className="ad-input" value={urlAlt} onChange={(e) => setUrlAlt(e.target.value)} placeholder="وصف الصورة" maxLength={300} />
              </label>
            </div>
            <div>
              <button type="button" className="ad-btn ad-btn--dark" onClick={() => void addByUrl()} disabled={addingUrl || !urlValue.trim()}>
                {addingUrl ? 'جاري الإضافة…' : 'إضافة إلى المكتبة'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="ad-filters">
        <input className="ad-input ad-search" placeholder="بحث باسم الملف أو النص البديل…" value={q} onChange={(e) => setQ(e.target.value)} />
        <input className="ad-input" placeholder="تصفية بالمجلد…" value={folder} onChange={(e) => setFolder(e.target.value)} />
      </div>

      <div className="ad-card">
        <div className="ad-card-head">
          <div>
            <h2>الصور</h2>
            <p>{assets.length} صورة</p>
          </div>
        </div>
        <div className="ad-card-body">
          {loading ? (
            <div className="ad-empty">جاري تحميل الوسائط…</div>
          ) : assets.length === 0 ? (
            <div className="ad-empty"><b>لا توجد صور</b>ارفع أول صورة أو أضف رابطًا لعرضها هنا.</div>
          ) : (
            <div className="ad-media-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 12 }}>
              {assets.map((asset) => (
                <div key={asset.id} className="ad-card" style={{ margin: 0, overflow: 'hidden' }}>
                  <button
                    type="button"
                    onClick={() => setPreview(asset)}
                    style={{ display: 'block', width: '100%', height: 150, padding: 0, border: 0, background: '#f1eee8', cursor: 'zoom-in' }}
                    aria-label={`معاينة ${asset.filename}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={asset.url} alt={asset.alt || asset.filename} style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
                  </button>
                  <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <b style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={asset.filename}>{asset.filename}</b>
                    <div className="ad-small ad-muted">{asset.folder} · {prettyBytes(asset.sizeBytes)}</div>
                    <div className="ad-small ad-muted">{fmtDateTime(asset.createdAt)}</div>
                    <div className="ad-row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                      <button type="button" className="ad-btn ad-btn--sm" onClick={() => void copyUrl(asset.url)}>نسخ الرابط</button>
                      <button type="button" className="ad-btn ad-btn--sm" onClick={() => setPreview(asset)}>معاينة</button>
                      <button
                        type="button"
                        className="ad-btn ad-btn--sm ad-btn--red"
                        onClick={() => void removeAsset(asset)}
                        disabled={deletingId === asset.id}
                      >
                        {deletingId === asset.id ? '…' : 'حذف'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {preview && (
        <div className="ad-modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setPreview(null); }}>
          <div className="ad-modal ad-modal--lg" role="dialog" aria-modal="true" aria-label={preview.filename}>
            <div className="ad-modal-head">
              <h2>{preview.filename}</h2>
              <button type="button" className="ad-close" onClick={() => setPreview(null)} aria-label="إغلاق">×</button>
            </div>
            <div className="ad-modal-body">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview.url} alt={preview.alt || preview.filename} style={{ display: 'block', maxWidth: '100%', maxHeight: '60vh', margin: '0 auto', objectFit: 'contain' }} />
              <div className="ad-small ad-muted" style={{ marginTop: 10, wordBreak: 'break-all' }}>
                {preview.folder} · {prettyBytes(preview.sizeBytes)} · {preview.mimeType}
              </div>
              <div className="ad-row" style={{ marginTop: 10 }}>
                <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => void copyUrl(preview.url)}>نسخ الرابط</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
