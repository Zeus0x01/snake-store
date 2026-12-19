'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal } from '@/components/admin/AdminUI';

type LookImage = { id?: string; imageUrl: string | null; mediaId: string | null; caption: string | null; position: number; media?: { url: string } | null };
type Lookbook = { id: string; title: string; slug: string; published: boolean; position: number; images: LookImage[]; createdAt: string };
type Media = { id: string; url: string; filename: string };

type FormImage = { imageUrl: string; caption: string; mediaId: string | null };
type Form = { id?: string; title: string; slug: string; published: boolean; position: string; images: FormImage[] };

function emptyForm(): Form {
  return { title: '', slug: '', published: false, position: '0', images: [] };
}

function imgSrc(im: LookImage) {
  return im.media?.url || im.imageUrl || '';
}

export default function LookbooksClient() {
  const toast = useAdminToast();
  const [lookbooks, setLookbooks] = useState<Lookbook[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlInput, setUrlInput] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ lookbooks?: Lookbook[]; media?: Media[] }>('/api/admin/lookbooks');
    if (res.ok) {
      setLookbooks(res.data.lookbooks || []);
      setMedia(res.data.media || []);
    } else toast(res.data.error || 'تعذّر تحميل اللوك بوك', true);
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  function set<K extends keyof Form>(k: K, v: Form[K]) {
    setForm((p) => (p ? { ...p, [k]: v } : p));
  }

  async function upload(file: File) {
    setUploading(true);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('folder', 'lookbooks');
    const res = await adminFetch<{ asset?: { id: string; url: string }; error?: string }>('/api/admin/media', { method: 'POST', body: fd });
    setUploading(false);
    if (!res.ok || !res.data.asset) return toast(res.data.error || 'تعذّر رفع الصورة', true);
    setForm((p) => (p ? { ...p, images: [...p.images, { imageUrl: '', caption: '', mediaId: res.data.asset!.id }] } : p));
    toast('تم رفع الصورة وإضافتها');
  }

  function addUrl() {
    const url = urlInput.trim();
    if (!url) return;
    if (!url.startsWith('/img/') && !/^https?:\/\//i.test(url)) return toast('الرابط يجب أن يبدأ بـ /img/ أو http(s)://', true);
    setForm((p) => (p ? { ...p, images: [...p.images, { imageUrl: url, caption: '', mediaId: null }] } : p));
    setUrlInput('');
  }

  async function save() {
    if (!form) return;
    setError('');
    if (form.title.trim().length < 2) return setError('عنوان اللوك بوك قصير جدًا');
    setBusy(true);
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      title: form.title.trim(),
      slug: form.slug.trim() || undefined,
      published: form.published,
      position: Number(form.position) || 0,
      images: form.images.map((im, i) => ({ imageUrl: im.imageUrl || null, mediaId: im.mediaId, caption: im.caption, position: i })),
    };
    const res = await adminFetch('/api/admin/lookbooks', { method: form.id ? 'PATCH' : 'POST', json: payload });
    setBusy(false);
    if (!res.ok) return setError(res.data.error || 'تعذّر حفظ اللوك بوك');
    toast(form.id ? 'تم تحديث اللوك بوك' : 'تم إنشاء اللوك بوك');
    setForm(null);
    void load();
  }

  async function remove(l: Lookbook) {
    if (!window.confirm(`حذف لوك بوك «${l.title}»؟`)) return;
    const res = await adminFetch(`/api/admin/lookbooks?id=${encodeURIComponent(l.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر الحذف', true);
    toast('تم حذف اللوك بوك');
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>اللوك بوك</h1>
          <p>معارض صور منسقة للإطلالات والإصدارات، مع صور متعددة وتعليقات لكل صورة.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn ad-btn--dark" onClick={() => { setError(''); setForm(emptyForm()); }}>+ لوك بوك جديد</button>
        </div>
      </div>

      {loading ? (
        <div className="ad-card"><div className="ad-empty">جاري التحميل…</div></div>
      ) : lookbooks.length === 0 ? (
        <div className="ad-card"><div className="ad-empty"><b>لا يوجد لوك بوك</b>أنشئ معرضًا لإصدارك الأول.</div></div>
      ) : (
        <div className="ad-stack">
          {lookbooks.map((l) => (
            <div className="ad-card" key={l.id}>
              <div className="ad-card-head">
                <div>
                  <h2>{l.title}</h2>
                  <p className="ad-input-ltr" style={{ textAlign: 'right' }}>/{l.slug} · {l.images.length} صورة</p>
                </div>
                <span className={`ad-badge ${l.published ? 'ad-badge--green' : 'ad-badge--amber'}`}>{l.published ? 'منشور' : 'مسودة'}</span>
              </div>
              <div className="ad-card-body ad-stack">
                {l.images.length > 0 && (
                  <div className="ad-image-strip">
                    {l.images.map((im, i) => (
                      <div className="ad-image-tile" key={im.id || i}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={imgSrc(im)} alt={im.caption || ''} />
                      </div>
                    ))}
                  </div>
                )}
                <div className="ad-row">
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => { setError(''); setForm({ id: l.id, title: l.title, slug: l.slug, published: l.published, position: String(l.position), images: l.images.map((im) => ({ imageUrl: im.imageUrl || '', caption: im.caption || '', mediaId: im.mediaId })) }); }}>تعديل</button>
                  <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => remove(l)}>حذف</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <Modal
          title={form.id ? `تعديل لوك بوك — ${form.title}` : 'إنشاء لوك بوك جديد'}
          onClose={() => { if (!busy) setForm(null); }}
          footer={<><button type="button" className="ad-btn" onClick={() => setForm(null)} disabled={busy}>إلغاء</button><button type="button" className="ad-btn ad-btn--dark" onClick={save} disabled={busy || uploading}>{busy ? 'جاري الحفظ…' : 'حفظ اللوك بوك'}</button></>}
        >
          {error && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{error}</div>}
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field"><span>العنوان *</span><input className="ad-input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="NIGHT WALK — LOOKBOOK 01" /></label>
              <label className="ad-field"><span>الرابط المختصر</span><input className="ad-input ad-input-ltr" value={form.slug} onChange={(e) => set('slug', e.target.value)} placeholder="night-walk" /></label>
              <label className="ad-field"><span>الترتيب</span><input className="ad-input" type="number" value={form.position} onChange={(e) => set('position', e.target.value)} /></label>
              <div className="ad-field"><span>النشر</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={form.published} onChange={(e) => set('published', e.target.checked)} /> منشور في المتجر</label></div>
            </div>

            <div className="ad-field">
              <span>الصور ({form.images.length})</span>
              <div className="ad-row">
                <label className="ad-upload-zone" style={{ flex: 1 }}>
                  {uploading ? 'جاري الرفع…' : 'اضغط لرفع صورة جديدة'}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
                </label>
                <input className="ad-input ad-input--grow" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="أو رابط /img/... أو https://..." />
                <button type="button" className="ad-btn" onClick={addUrl}>إضافة رابط</button>
              </div>
              {media.length > 0 && (
                <div className="ad-row" style={{ marginTop: 6 }}>
                  <span className="ad-small ad-muted">من المكتبة:</span>
                  {media.slice(0, 8).map((m) => (
                    <button key={m.id} type="button" title={m.filename} style={{ border: '1px solid var(--ad-line)', padding: 0, borderRadius: 8, overflow: 'hidden', cursor: 'pointer', background: '#fff' }} onClick={() => setForm((p) => (p ? { ...p, images: [...p.images, { imageUrl: '', caption: '', mediaId: m.id }] } : p))}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url} alt={m.filename} style={{ width: 38, height: 46, objectFit: 'cover', display: 'block' }} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {form.images.length > 0 && (
              <div className="ad-stack">
                {form.images.map((im, i) => {
                  const src = im.mediaId ? media.find((m) => m.id === im.mediaId)?.url || '' : im.imageUrl;
                  return (
                    <div key={i} className="ad-order-item">
                      {src ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="ad-thumb" src={src} alt="" />
                      ) : <div className="ad-thumb" />}
                      <div className="ad-order-item-info">
                        <input className="ad-input" style={{ width: '100%' }} value={im.caption} onChange={(e) => set('images', form.images.map((x, xi) => (xi === i ? { ...x, caption: e.target.value } : x)))} placeholder="تعليق على الصورة (اختياري)" />
                        <div className="ad-small ad-muted" style={{ marginTop: 3, direction: 'ltr', textAlign: 'right' }}>{im.mediaId ? 'من مكتبة الصور' : im.imageUrl}</div>
                      </div>
                      <div className="ad-row" style={{ gap: 4 }}>
                        <button type="button" className="ad-btn ad-btn--sm" disabled={i === 0} onClick={() => {
                          const next = [...form.images];
                          [next[i - 1], next[i]] = [next[i], next[i - 1]];
                          set('images', next);
                        }}>↑</button>
                        <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => set('images', form.images.filter((_, xi) => xi !== i))}>×</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
