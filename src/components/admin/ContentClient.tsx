'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, Modal, fmtDateTime } from '@/components/admin/AdminUI';

type Section = {
  id: string;
  key: string;
  type: string;
  name: string;
  position: number;
  visible: boolean;
  draftContent: Record<string, unknown>;
  publishedContent: Record<string, unknown> | null;
  publishedAt: string | null;
};
type Page = {
  id: string;
  slug: string;
  title: string;
  draftBody: string;
  publishedBody: string | null;
  status: string;
  seoTitle: string | null;
  seoDescription: string | null;
  publishedAt: string | null;
  updatedAt: string;
};
type NavItem = { id?: string; location?: string; label: string; labelAr: string | null; href: string; position: number; visible: boolean };
type Template = { key: string; name: string; subject: string | null; body: string; enabled: boolean };
type MediaAsset = { id: string; url: string; filename: string; mimeType: string; sizeBytes: number | null; folder: string | null; alt: string | null; createdAt: string };
type ProductOpt = { id: string; name: string };
type Tab = 'home' | 'pages' | 'nav' | 'media' | 'templates';

const TYPE_LABELS: Record<string, string> = {
  hero: 'هيرو',
  products: 'شبكة منتجات',
  statement: 'رسالة علامة',
  cta: 'بانر ختامي',
};

function isDirty(s: Section) {
  return JSON.stringify(s.draftContent || {}) !== JSON.stringify(s.publishedContent || {});
}

function linesToArr(s: string) {
  return s.split('\n').map((x) => x.trim()).filter(Boolean);
}

function TextField({ label, value, onChange, placeholder, ltr }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; ltr?: boolean }) {
  return (
    <label className="ad-field">
      <span>{label}</span>
      <input className={`ad-input${ltr ? ' ad-input-ltr' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}

function LinesField({ label, value, onChange, rows = 3, hint }: { label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: string }) {
  return (
    <label className="ad-field">
      <span>{label}</span>
      <textarea className="ad-textarea ad-input-ltr" rows={rows} style={{ minHeight: rows * 30 }} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

function SectionEditor({ section, products, onChange }: { section: Section; products: ProductOpt[]; onChange: (content: Record<string, unknown>) => void }) {
  const c = section.draftContent || {};
  const set = (key: string, value: unknown) => onChange({ ...c, [key]: value });
  const str = (key: string) => String(c[key] ?? '');

  if (section.type === 'hero') {
    return (
      <div className="ad-stack">
        <div className="ad-form-grid">
          <TextField label="نص أعلى اليسار" value={str('kickerLeft')} onChange={(v) => set('kickerLeft', v)} />
          <TextField label="نص أعلى اليمين" value={str('kickerRight')} onChange={(v) => set('kickerRight', v)} />
        </div>
        <LinesField label="العنوان الرئيسي (كل سطر يظهر كسطر منفصل)" value={Array.isArray(c.titleLines) ? (c.titleLines as string[]).join('\n') : str('titleLines')} onChange={(v) => set('titleLines', linesToArr(v))} hint="مثال: SNAKE / FORM AND / FUNCTION." />
        <div className="ad-form-grid">
          <TextField label="نص زر الدعوة" value={str('ctaLabel')} onChange={(v) => set('ctaLabel', v)} />
          <TextField label="رابط الزر" value={str('ctaHref')} onChange={(v) => set('ctaHref', v)} ltr />
          <label className="ad-field">
            <span>المنتج المعروض في الخلفية (اختياري)</span>
            <select className="ad-select" value={str('heroProductId')} onChange={(e) => set('heroProductId', e.target.value)}>
              <option value="">أول منتج متاح تلقائيًا</option>
              {products.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
            </select>
          </label>
          <TextField label="صورة مخصصة للهيرو (رابط أو /img/...)" value={str('heroImage')} onChange={(v) => set('heroImage', v)} ltr />
          <TextField label="نص أسفل الهيرو (Scroll)" value={str('footerText')} onChange={(v) => set('footerText', v)} ltr />
          <div className="ad-field"><span>خيارات</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={c.showCount !== false} onChange={(e) => set('showCount', e.target.checked)} /> إظهار شريط عدد المنتجات</label></div>
        </div>
      </div>
    );
  }
  if (section.type === 'products') {
    const selected = Array.isArray(c.productIds) ? (c.productIds as string[]) : [];
    return (
      <div className="ad-stack">
        <div className="ad-form-grid">
          <TextField label="التسمية العلوية" value={str('label')} onChange={(v) => set('label', v)} ltr />
          <TextField label="العنوان" value={str('heading')} onChange={(v) => set('heading', v)} ltr />
          <TextField label="شارة افتراضية" value={str('badgeFallback')} onChange={(v) => set('badgeFallback', v)} ltr />
          <div className="ad-field"><span>خيارات</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={c.showColorHint !== false} onChange={(e) => set('showColorHint', e.target.checked)} /> إظهار أسماء الألوان</label></div>
        </div>
        <div className="ad-field">
          <span>المنتجات المعروضة (اتركها فارغة لعرض كل المنتجات النشطة)</span>
          <div className="ad-chips" style={{ maxHeight: 160, overflowY: 'auto', padding: 5, border: '1px solid var(--ad-line)', borderRadius: 10 }}>
            {products.map((p) => {
              const on = selected.includes(p.id);
              return <button key={p.id} type="button" className={`ad-chip${on ? ' is-active' : ''}`} onClick={() => set('productIds', on ? selected.filter((x) => x !== p.id) : [...selected, p.id])}>{p.name}</button>;
            })}
          </div>
        </div>
      </div>
    );
  }
  if (section.type === 'statement') {
    const specs = Array.isArray(c.specs) ? (c.specs as { value: string; label: string }[]) : [];
    return (
      <div className="ad-stack">
        <TextField label="التسمية" value={str('label')} onChange={(v) => set('label', v)} ltr />
        <LinesField label="العنوان (سطر لكل سطر)" value={Array.isArray(c.titleLines) ? (c.titleLines as string[]).join('\n') : str('titleLines')} onChange={(v) => set('titleLines', linesToArr(v))} />
        <label className="ad-field">
          <span>النص</span>
          <textarea className="ad-textarea" value={str('body')} onChange={(e) => set('body', e.target.value)} />
        </label>
        <div className="ad-field">
          <div className="ad-row ad-row--between">
            <span>الأرقام / المواصفات (3 خانات)</span>
            <button type="button" className="ad-btn ad-btn--sm" onClick={() => set('specs', [...specs, { value: '', label: '' }])}>+ إضافة</button>
          </div>
          {specs.map((sp, i) => (
            <div className="ad-row" key={i} style={{ marginTop: 6 }}>
              <input className="ad-input ad-input-ltr" style={{ width: 130 }} placeholder="24—48H" value={sp.value} onChange={(e) => set('specs', specs.map((x, xi) => (xi === i ? { ...x, value: e.target.value } : x)))} />
              <input className="ad-input ad-input--grow" placeholder="CAIRO DELIVERY" value={sp.label} onChange={(e) => set('specs', specs.map((x, xi) => (xi === i ? { ...x, label: e.target.value } : x)))} />
              <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => set('specs', specs.filter((_, xi) => xi !== i))}>×</button>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (section.type === 'cta') {
    return (
      <div className="ad-stack">
        <div className="ad-form-grid">
          <TextField label="التسمية" value={str('label')} onChange={(v) => set('label', v)} ltr />
          <TextField label="رابط الزر" value={str('ctaHref')} onChange={(v) => set('ctaHref', v)} ltr />
        </div>
        <LinesField label="العنوان (سطر لكل سطر)" value={Array.isArray(c.titleLines) ? (c.titleLines as string[]).join('\n') : str('titleLines')} onChange={(v) => set('titleLines', linesToArr(v))} />
        <label className="ad-field"><span>النص</span><textarea className="ad-textarea" value={str('body')} onChange={(e) => set('body', e.target.value)} /></label>
        <div className="ad-form-grid">
          <TextField label="نص الزر" value={str('ctaLabel')} onChange={(v) => set('ctaLabel', v)} ltr />
          <label className="ad-field">
            <span>المنتج المميز في الصورة</span>
            <select className="ad-select" value={str('featuredProductId')} onChange={(e) => set('featuredProductId', e.target.value)}>
              <option value="">المنتج الأول تلقائيًا</option>
              {products.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
            </select>
          </label>
          <TextField label="صورة مخصصة (رابط)" value={str('image')} onChange={(v) => set('image', v)} ltr />
        </div>
      </div>
    );
  }
  return (
    <label className="ad-field">
      <span>محتوى القسم (JSON)</span>
      <textarea className="ad-textarea ad-input-ltr" style={{ minHeight: 180 }} value={JSON.stringify(c, null, 2)} onChange={(e) => { try { onChange(JSON.parse(e.target.value)); } catch { /* ignore while typing */ } }} />
    </label>
  );
}

export default function ContentClient({ canEdit, canMedia, products }: { canEdit: boolean; canMedia: boolean; products: ProductOpt[] }) {
  const toast = useAdminToast();
  const [tab, setTab] = useState<Tab>('home');
  const [loading, setLoading] = useState(true);
  const [sections, setSections] = useState<Section[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [nav, setNav] = useState<NavItem[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const [sectionDraft, setSectionDraft] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);

  const [editingPage, setEditingPage] = useState<{ id?: string; slug: string; title: string; draftBody: string; seoTitle: string; seoDescription: string } | null>(null);
  const [pageError, setPageError] = useState('');

  const [navDraft, setNavDraft] = useState<{ header: NavItem[]; footer: NavItem[] }>({ header: [], footer: [] });
  const [navDirty, setNavDirty] = useState(false);

  const [editingTpl, setEditingTpl] = useState<Template | null>(null);

  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [mediaFolder, setMediaFolder] = useState('uploads');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ sections?: Section[]; pages?: Page[]; nav?: NavItem[]; templates?: Template[] }>('/api/admin/content');
    if (res.ok) {
      setSections(res.data.sections || []);
      setPages(res.data.pages || []);
      const navItems = res.data.nav || [];
      setNav(navItems);
      setNavDraft({
        header: navItems.filter((n) => n.location === 'header').sort((a, b) => a.position - b.position).map((n) => ({ ...n })),
        footer: navItems.filter((n) => n.location === 'footer').sort((a, b) => a.position - b.position).map((n) => ({ ...n })),
      });
      setNavDirty(false);
      setTemplates(res.data.templates || []);
    } else toast(res.data.error || 'تعذّر تحميل المحتوى', true);
    setLoading(false);
  }, [toast]);

  const loadMedia = useCallback(async () => {
    const res = await adminFetch<{ assets?: MediaAsset[] }>('/api/admin/media');
    if (res.ok) {
      setMedia(res.data.assets || []);
      setMediaLoaded(true);
    } else toast(res.data.error || 'تعذّر تحميل مكتبة الصور', true);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (tab === 'media' && !mediaLoaded) void loadMedia(); }, [tab, mediaLoaded, loadMedia]);

  function openSection(s: Section) {
    setEditingSection(s);
    setSectionDraft(JSON.parse(JSON.stringify(s.draftContent || {})));
  }

  async function saveSection(publish: boolean) {
    if (!editingSection) return;
    setBusy(true);
    const res = await adminFetch('/api/admin/content', {
      method: 'PATCH',
      json: { action: 'saveSection', id: editingSection.id, draftContent: sectionDraft, publish },
    });
    setBusy(false);
    if (!res.ok) return toast(res.data.error || 'تعذّر حفظ القسم', true);
    toast(publish ? 'تم حفظ القسم ونشره فورًا' : 'تم حفظ مسودة القسم');
    setEditingSection(null);
    void load();
  }

  async function quickSection(payload: Record<string, unknown>, message: string) {
    const res = await adminFetch('/api/admin/content', { method: 'PATCH', json: payload });
    if (!res.ok) return toast(res.data.error || 'تعذّر تحديث القسم', true);
    toast(message);
    void load();
  }

  function openPage(p?: Page) {
    setPageError('');
    setEditingPage(
      p
        ? { id: p.id, slug: p.slug, title: p.title, draftBody: p.draftBody, seoTitle: p.seoTitle || '', seoDescription: p.seoDescription || '' }
        : { slug: '', title: '', draftBody: '', seoTitle: '', seoDescription: '' },
    );
  }

  async function savePage(publish: boolean) {
    if (!editingPage) return;
    setPageError('');
    if (editingPage.title.trim().length < 2) return setPageError('عنوان الصفحة مطلوب');
    if (!editingPage.id && !editingPage.slug.trim()) return setPageError('رابط الصفحة (slug) مطلوب للصفحات الجديدة');
    setBusy(true);
    const res = await adminFetch<{ page?: Page }>('/api/admin/content', {
      method: 'PATCH',
      json: { action: 'savePage', ...editingPage },
    });
    if (!res.ok || !res.data.page) {
      setBusy(false);
      return setPageError(res.data.error || 'تعذّر حفظ الصفحة');
    }
    if (publish) {
      const pub = await adminFetch('/api/admin/content', { method: 'PATCH', json: { action: 'publishPage', id: res.data.page.id } });
      if (!pub.ok) {
        setBusy(false);
        return setPageError(pub.data.error || 'تم الحفظ لكن تعذّر النشر');
      }
    }
    setBusy(false);
    toast(publish ? 'تم حفظ الصفحة ونشرها' : 'تم حفظ الصفحة كمسودة');
    setEditingPage(null);
    void load();
  }

  async function unpublishPage(p: Page) {
    if (!window.confirm(`إلغاء نشر صفحة «${p.title}»؟ ستصبح غير متاحة للزوار.`)) return;
    const res = await adminFetch('/api/admin/content', { method: 'PATCH', json: { action: 'unpublishPage', id: p.id } });
    if (!res.ok) return toast(res.data.error || 'تعذّر إلغاء النشر', true);
    toast('تم إلغاء نشر الصفحة');
    void load();
  }

  function updateNavItem(loc: 'header' | 'footer', index: number, patch: Partial<NavItem>) {
    setNavDraft((prev) => ({ ...prev, [loc]: prev[loc].map((it, i) => (i === index ? { ...it, ...patch } : it)) }));
    setNavDirty(true);
  }

  function moveNav(loc: 'header' | 'footer', index: number, dir: -1 | 1) {
    setNavDraft((prev) => {
      const arr = [...prev[loc]];
      const target = index + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[index], arr[target]] = [arr[target], arr[index]];
      return { ...prev, [loc]: arr };
    });
    setNavDirty(true);
  }

  async function saveNav(loc: 'header' | 'footer') {
    setBusy(true);
    const res = await adminFetch('/api/admin/content', {
      method: 'PATCH',
      json: { action: 'saveNav', location: loc, items: navDraft[loc].map((it, i) => ({ ...it, position: i })) },
    });
    setBusy(false);
    if (!res.ok) return toast(res.data.error || 'تعذّر حفظ القائمة', true);
    toast(`تم حفظ قائمة ${loc === 'header' ? 'الهيدر' : 'الفوتر'}`);
    setNavDirty(false);
    void load();
  }

  async function saveTemplate() {
    if (!editingTpl) return;
    setBusy(true);
    const res = await adminFetch('/api/admin/content', {
      method: 'PATCH',
      json: { action: 'saveTemplate', key: editingTpl.key, name: editingTpl.name, subject: editingTpl.subject || '', body: editingTpl.body, enabled: editingTpl.enabled },
    });
    setBusy(false);
    if (!res.ok) return toast(res.data.error || 'تعذّر حفظ القالب', true);
    toast('تم حفظ القالب');
    setEditingTpl(null);
    void load();
  }

  async function uploadMedia(file: File) {
    setUploading(true);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('folder', mediaFolder || 'uploads');
    const res = await adminFetch('/api/admin/media', { method: 'POST', body: fd });
    setUploading(false);
    if (!res.ok) return toast(res.data.error || 'تعذّر رفع الصورة', true);
    toast('تم رفع الصورة إلى المكتبة');
    void loadMedia();
  }

  async function addMediaUrl() {
    const url = urlInput.trim();
    if (!url) return;
    const res = await adminFetch('/api/admin/media', { method: 'POST', json: { url, filename: url.split('/').pop() || 'image', folder: mediaFolder || 'library' } });
    if (!res.ok) return toast(res.data.error || 'تعذّر إضافة الصورة', true);
    setUrlInput('');
    toast('تمت إضافة الصورة للمكتبة');
    void loadMedia();
  }

  async function deleteMedia(m: MediaAsset) {
    if (!window.confirm(`حذف الصورة «${m.filename}» من المكتبة؟`)) return;
    const res = await adminFetch(`/api/admin/media?id=${encodeURIComponent(m.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر حذف الصورة', true);
    toast('تم حذف الصورة');
    void loadMedia();
  }

  function copyUrl(url: string) {
    navigator.clipboard?.writeText(url).then(() => toast('تم نسخ رابط الصورة')).catch(() => toast('تعذّر النسخ', true));
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>محتوى الموقع</h1>
          <p>تحكم كامل في الصفحة الرئيسية، الصفحات، قوائم التنقل، مكتبة الصور، وقوالب الرسائل — مع مسودات ونشر.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <a className="ad-btn" href="/" target="_blank">معاينة المتجر ↗</a>
        </div>
      </div>

      <div className="ad-tabs">
        <button type="button" className={`ad-tab${tab === 'home' ? ' is-active' : ''}`} onClick={() => setTab('home')}>الصفحة الرئيسية</button>
        <button type="button" className={`ad-tab${tab === 'pages' ? ' is-active' : ''}`} onClick={() => setTab('pages')}>الصفحات</button>
        <button type="button" className={`ad-tab${tab === 'nav' ? ' is-active' : ''}`} onClick={() => setTab('nav')}>قوائم التنقل</button>
        <button type="button" className={`ad-tab${tab === 'media' ? ' is-active' : ''}`} onClick={() => setTab('media')}>مكتبة الصور</button>
        <button type="button" className={`ad-tab${tab === 'templates' ? ' is-active' : ''}`} onClick={() => setTab('templates')}>قوالب الرسائل</button>
      </div>

      {loading ? (
        <div className="ad-card"><div className="ad-empty">جاري تحميل المحتوى…</div></div>
      ) : tab === 'home' ? (
        <div className="ad-stack">
          {sections.map((s) => (
            <div className="ad-card" key={s.id}>
              <div className="ad-card-head">
                <div>
                  <h2>
                    {s.name} <span className="ad-badge ad-badge--muted">{TYPE_LABELS[s.type] || s.type}</span>{' '}
                    {!s.visible && <span className="ad-badge ad-badge--red">مخفي</span>}{' '}
                    {isDirty(s) ? <span className="ad-badge ad-badge--amber">مسودة غير منشورة</span> : <span className="ad-badge ad-badge--green">منشور</span>}
                  </h2>
                  <p>
                    <span className="ad-code">{s.key}</span> · ترتيب {s.position}{s.publishedAt ? ` · آخر نشر ${fmtDateTime(s.publishedAt)}` : ''}
                  </p>
                </div>
                {canEdit && (
                  <div className="ad-row">
                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => quickSection({ action: 'saveSection', id: s.id, visible: !s.visible }, s.visible ? 'تم إخفاء القسم' : 'تم إظهار القسم')}>
                      {s.visible ? 'إخفاء' : 'إظهار'}
                    </button>
                    {isDirty(s) && (
                      <button type="button" className="ad-btn ad-btn--green ad-btn--sm" onClick={() => quickSection({ action: 'publishSection', id: s.id }, 'تم نشر مسودة القسم')}>
                        نشر المسودة
                      </button>
                    )}
                    <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => openSection(s)}>تعديل المحتوى</button>
                  </div>
                )}
              </div>
              <div className="ad-card-body">
                <div className="ad-json">{JSON.stringify(s.publishedContent || s.draftContent, null, 2)}</div>
              </div>
            </div>
          ))}
          <div className="ad-alert ad-alert--info">أي تعديل يُحفظ كمسودة أولًا ثم يمكنك معاينته من زر «معاينة المتجر» ونشره بزر «نشر المسودة» أو مباشرة عند الحفظ.</div>
        </div>
      ) : tab === 'pages' ? (
        <div className="ad-card">
          <div className="ad-card-head">
            <div><h2>صفحات المحتوى</h2><p>الصفحات المنشورة تظهر على /pages/&#123;slug&#125; ويمكن ربطها من القوائم.</p></div>
            {canEdit && <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => openPage()}>+ صفحة جديدة</button>}
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {pages.length === 0 ? (
              <div className="ad-empty"><b>لا توجد صفحات</b>أنشئ صفحة «الأسئلة الشائعة» أو «الشحن» أو أي محتوى إضافي.</div>
            ) : (
              <div className="ad-table-wrap">
                <table className="ad-table">
                  <thead><tr><th>العنوان</th><th>الرابط</th><th>الحالة</th><th>آخر نشر</th><th>آخر تحديث</th><th></th></tr></thead>
                  <tbody>
                    {pages.map((p) => (
                      <tr key={p.id}>
                        <td className="ad-strong">{p.title}{p.seoTitle ? <div className="ad-small ad-muted">{p.seoTitle}</div> : null}</td>
                        <td><span className="ad-code">/pages/{p.slug}</span></td>
                        <td><span className={`ad-badge ${p.status === 'PUBLISHED' ? 'ad-badge--green' : 'ad-badge--amber'}`}>{p.status === 'PUBLISHED' ? 'منشورة' : 'مسودة'}</span></td>
                        <td className="ad-muted">{p.publishedAt ? fmtDateTime(p.publishedAt) : '—'}</td>
                        <td className="ad-muted">{fmtDateTime(p.updatedAt)}</td>
                        <td>
                          <div className="ad-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                            {p.status === 'PUBLISHED' && <a className="ad-btn ad-btn--sm" href={`/pages/${p.slug}`} target="_blank">عرض ↗</a>}
                            {canEdit && <button type="button" className="ad-btn ad-btn--sm" onClick={() => openPage(p)}>تعديل</button>}
                            {canEdit && p.status === 'PUBLISHED' && <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => unpublishPage(p)}>إلغاء النشر</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === 'nav' ? (
        <div className="ad-grid ad-grid--2">
          {(['header', 'footer'] as const).map((loc) => (
            <div className="ad-card" key={loc}>
              <div className="ad-card-head">
                <div><h2>{loc === 'header' ? 'قائمة الهيدر' : 'قائمة الفوتر'}</h2><p>روابط التنقل المعروضة في المتجر</p></div>
                {canEdit && <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" disabled={busy} onClick={() => saveNav(loc)}>حفظ القائمة</button>}
              </div>
              <div className="ad-card-body ad-stack">
                {navDraft[loc].length === 0 && <div className="ad-muted">لا توجد عناصر.</div>}
                {navDraft[loc].map((it, i) => (
                  <div key={i} style={{ border: '1px solid var(--ad-line)', borderRadius: 10, padding: 10 }}>
                    <div className="ad-form-grid">
                      <label className="ad-field"><span>النص (English)</span><input className="ad-input ad-input-ltr" value={it.label} onChange={(e) => updateNavItem(loc, i, { label: e.target.value })} /></label>
                      <label className="ad-field"><span>النص العربي (اختياري)</span><input className="ad-input" value={it.labelAr || ''} onChange={(e) => updateNavItem(loc, i, { labelAr: e.target.value })} /></label>
                      <label className="ad-field ad-span-2"><span>الرابط</span><input className="ad-input ad-input-ltr" value={it.href} onChange={(e) => updateNavItem(loc, i, { href: e.target.value })} placeholder="/shop أو https://..." /></label>
                    </div>
                    <div className="ad-row" style={{ marginTop: 8 }}>
                      <label className="ad-check"><input type="checkbox" checked={it.visible} onChange={(e) => updateNavItem(loc, i, { visible: e.target.checked })} /> ظاهر</label>
                      <div className="ad-top-spacer" />
                      <button type="button" className="ad-btn ad-btn--sm" disabled={i === 0} onClick={() => moveNav(loc, i, -1)}>↑</button>
                      <button type="button" className="ad-btn ad-btn--sm" disabled={i === navDraft[loc].length - 1} onClick={() => moveNav(loc, i, 1)}>↓</button>
                      <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => { setNavDraft((p) => ({ ...p, [loc]: p[loc].filter((_, xi) => xi !== i) })); setNavDirty(true); }}>حذف</button>
                    </div>
                  </div>
                ))}
                {canEdit && (
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => { setNavDraft((p) => ({ ...p, [loc]: [...p[loc], { label: '', labelAr: '', href: '/', position: p[loc].length, visible: true }] })); setNavDirty(true); }}>
                    + إضافة رابط
                  </button>
                )}
                {navDirty && <div className="ad-alert ad-alert--warn">توجد تغييرات غير محفوظة — اضغط «حفظ القائمة».</div>}
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'media' ? (
        <div className="ad-stack">
          {canMedia ? (
            <div className="ad-card">
              <div className="ad-card-head"><h2>إضافة صور</h2></div>
              <div className="ad-card-body ad-stack">
                <div className="ad-row">
                  <label className="ad-field" style={{ minWidth: 160 }}>
                    <span>المجلد</span>
                    <select className="ad-select" value={mediaFolder} onChange={(e) => setMediaFolder(e.target.value)}>
                      <option value="uploads">uploads</option>
                      <option value="products">products</option>
                      <option value="lookbooks">lookbooks</option>
                      <option value="homepage">homepage</option>
                      <option value="payment-proofs">payment-proofs</option>
                    </select>
                  </label>
                  <label className="ad-upload-zone" style={{ flex: 1, minWidth: 220 }}>
                    {uploading ? 'جاري رفع الصورة…' : 'اضغط لاختيار صورة ورفعها (JPG / PNG / WEBP / GIF — حتى 4MB)'}
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadMedia(f); e.target.value = ''; }} />
                  </label>
                </div>
                <div className="ad-row">
                  <input className="ad-input ad-input--grow ad-input-ltr" placeholder="أو أضف رابط صورة: /img/... أو https://..." value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
                  <button type="button" className="ad-btn" onClick={addMediaUrl} disabled={!urlInput.trim()}>إضافة الرابط</button>
                </div>
                <div className="ad-alert ad-alert--info">الصور المرفوعة تُحفظ داخل قاعدة البيانات (ملف مضمّن) لتعمل على Vercel بدون تخزين خارجي. يُفضّل صور أقل من 600KB لسرعة المتجر.</div>
              </div>
            </div>
          ) : (
            <div className="ad-alert ad-alert--warn">لا تملك صلاحية إدارة الصور، يمكنك التصفح فقط.</div>
          )}

          <div className="ad-card">
            <div className="ad-card-head">
              <div><h2>مكتبة الصور</h2><p>{media.length} صورة</p></div>
              <button type="button" className="ad-btn ad-btn--sm" onClick={() => void loadMedia()}>⟳ تحديث</button>
            </div>
            <div className="ad-card-body">
              {media.length === 0 ? (
                <div className="ad-empty"><b>المكتبة فارغة</b>ارفع أول صورة أو أضف رابطًا.</div>
              ) : (
                <div className="ad-media-grid">
                  {media.map((m) => (
                    <div className="ad-media-card" key={m.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url} alt={m.alt || m.filename} loading="lazy" />
                      <div className="ad-media-meta">
                        <b title={m.filename}>{m.filename}</b>
                        <div>{m.folder || 'uploads'} · {m.sizeBytes ? `${Math.max(1, Math.round(m.sizeBytes / 1024))} KB` : m.mimeType}</div>
                        <div className="ad-row" style={{ gap: 4, marginTop: 6 }}>
                          {!m.url.startsWith('data:') && <button type="button" className="ad-btn ad-btn--sm" onClick={() => copyUrl(m.url)}>نسخ الرابط</button>}
                          {canMedia && <button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => deleteMedia(m)}>حذف</button>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="ad-card">
          <div className="ad-card-head"><div><h2>قوالب الرسائل</h2><p>نصوص الرسائل الجاهزة المستخدمة في إشعارات ورسائل الطلبات. المتغيرات تُستبدل تلقائيًا.</p></div></div>
          <div className="ad-card-body ad-card-body--flush">
            {templates.map((t) => (
              <div className="ad-list-item" key={t.key}>
                <div className="ad-list-main">
                  <b>{t.name} <span className="ad-code">{t.key}</span> {!t.enabled && <span className="ad-badge ad-badge--muted">معطّل</span>}</b>
                  <p><b>الموضوع:</b> {t.subject || '—'}</p>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{t.body}</p>
                </div>
                {canEdit && <button type="button" className="ad-btn ad-btn--sm" onClick={() => setEditingTpl({ ...t })}>تعديل</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {editingSection && (
        <Modal
          title={`تعديل قسم — ${editingSection.name}`}
          size="ad-modal--lg"
          onClose={() => { if (!busy) setEditingSection(null); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setEditingSection(null)} disabled={busy}>إلغاء</button>
              <button type="button" className="ad-btn" onClick={() => saveSection(false)} disabled={busy}>{busy ? '…' : 'حفظ كمسودة'}</button>
              <button type="button" className="ad-btn ad-btn--dark" onClick={() => saveSection(true)} disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ ونشر'}</button>
            </>
          }
        >
          <SectionEditor section={{ ...editingSection, draftContent: sectionDraft }} products={products} onChange={setSectionDraft} />
        </Modal>
      )}

      {editingPage && (
        <Modal
          title={editingPage.id ? `تعديل صفحة — ${editingPage.title}` : 'صفحة محتوى جديدة'}
          size="ad-modal--lg"
          onClose={() => { if (!busy) setEditingPage(null); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setEditingPage(null)} disabled={busy}>إلغاء</button>
              <button type="button" className="ad-btn" onClick={() => savePage(false)} disabled={busy}>حفظ كمسودة</button>
              <button type="button" className="ad-btn ad-btn--dark" onClick={() => savePage(true)} disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ ونشر'}</button>
            </>
          }
        >
          {pageError && <div className="ad-alert ad-alert--err" style={{ marginBottom: 12 }}>{pageError}</div>}
          <div className="ad-stack">
            <div className="ad-form-grid">
              <TextField label="عنوان الصفحة *" value={editingPage.title} onChange={(v) => setEditingPage({ ...editingPage, title: v })} />
              <TextField label="الرابط المختصر (slug) *" value={editingPage.slug} onChange={(v) => setEditingPage({ ...editingPage, slug: v.toLowerCase().replace(/[^a-z0-9-]+/g, '-') })} ltr placeholder="faq" />
              <TextField label="SEO Title" value={editingPage.seoTitle} onChange={(v) => setEditingPage({ ...editingPage, seoTitle: v })} />
              <TextField label="SEO Description" value={editingPage.seoDescription} onChange={(v) => setEditingPage({ ...editingPage, seoDescription: v })} />
            </div>
            <label className="ad-field">
              <span>نص الصفحة (الأسطر الفارغة تصنع فقرات جديدة)</span>
              <textarea className="ad-textarea" style={{ minHeight: 280 }} value={editingPage.draftBody} onChange={(e) => setEditingPage({ ...editingPage, draftBody: e.target.value })} />
            </label>
            <div className="ad-small ad-muted">ستظهر الصفحة للزوار على: <span className="ad-code">/pages/{editingPage.slug || 'slug'}</span></div>
          </div>
        </Modal>
      )}

      {editingTpl && (
        <Modal
          title={`تعديل قالب — ${editingTpl.name}`}
          onClose={() => { if (!busy) setEditingTpl(null); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setEditingTpl(null)} disabled={busy}>إلغاء</button>
              <button type="button" className="ad-btn ad-btn--dark" onClick={saveTemplate} disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ القالب'}</button>
            </>
          }
        >
          <div className="ad-stack">
            <div className="ad-form-grid">
              <label className="ad-field"><span>اسم القالب</span><input className="ad-input" value={editingTpl.name} onChange={(e) => setEditingTpl({ ...editingTpl, name: e.target.value })} /></label>
              <div className="ad-field"><span>الحالة</span><label className="ad-check" style={{ minHeight: 36 }}><input type="checkbox" checked={editingTpl.enabled} onChange={(e) => setEditingTpl({ ...editingTpl, enabled: e.target.checked })} /> القالب مفعّل</label></div>
            </div>
            <label className="ad-field"><span>موضوع الرسالة</span><input className="ad-input" value={editingTpl.subject || ''} onChange={(e) => setEditingTpl({ ...editingTpl, subject: e.target.value })} /></label>
            <label className="ad-field"><span>نص الرسالة</span><textarea className="ad-textarea" style={{ minHeight: 180 }} value={editingTpl.body} onChange={(e) => setEditingTpl({ ...editingTpl, body: e.target.value })} /></label>
            <div className="ad-alert ad-alert--info" style={{ fontSize: 11.5 }}>
              المتغيرات المتاحة: {'{{customerName}} {{orderNumber}} {{total}} {{trackingNumber}} {{city}} {{paymentMethod}}'}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
