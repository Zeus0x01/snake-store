import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { getCurrentAdmin } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { getPreviewPage, getPublicPage } from '@/server/cms';
import { getPreviewSettings } from '@/server/settings';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await getPublicPage(slug);
  if (!page) return { title: 'الصفحة غير موجودة — SNAKE' };
  return {
    title: page.seoTitle || `${page.title} — SNAKE`,
    description: page.seoDescription || undefined,
  };
}

export default async function CmsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ preview?: string | string[] }>;
}) {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const { slug } = await params;
  const query = searchParams ? await searchParams : {};
  const previewParam = Array.isArray(query.preview) ? query.preview[0] : query.preview;
  const wantsPreview = previewParam === '1' || previewParam === 'true';
  const admin = wantsPreview ? await getCurrentAdmin() : null;
  const preview = Boolean(admin && hasPermission(admin.role, 'content.view'));
  const [page, previewSettings] = await Promise.all([
    preview ? getPreviewPage(slug) : getPublicPage(slug),
    preview ? getPreviewSettings() : Promise.resolve(undefined),
  ]);
  if (!page) notFound();

  const paragraphs = page.body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const first = paragraphs[0] || '';
  const rest = paragraphs.slice(1);

  return (
    <div className="st st-dark-page">
      {preview ? (
        <div className="snake-preview-banner" data-preview-banner role="status">
          <span>وضع المعاينة: تشاهد مسودة الصفحة بصفتك مسؤولًا. الزوار يرون النسخة المنشورة فقط.</span>
          <Link href="/admin/content">رجوع للمحرر</Link>
        </div>
      ) : null}
      <StoreHeader initialSettings={previewSettings} />
      <main id="main-content" className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">SNAKE / {page.slug.toUpperCase()}</div>
          <h1 className="lb-title">{page.title}</h1>
          {first && <p className="lb-lead" style={{ whiteSpace: 'pre-line' }}>{first}</p>}
        </div>

        {rest.map((body, i) => (
          <section key={i} className="about-row">
            <span className="about-idx">{String(i + 1).padStart(2, '0')}</span>
            <div>
              <p style={{ whiteSpace: 'pre-line', margin: 0 }}>{body}</p>
            </div>
          </section>
        ))}

        <div className="st-section">
          <Link className="st-btn" href="/shop">
            استعرض المجموعة
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
