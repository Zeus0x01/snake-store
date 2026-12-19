import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { getPublicPage } from '@/server/cms';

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

export default async function CmsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await getPublicPage(slug);
  if (!page) notFound();

  const paragraphs = page.body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const first = paragraphs[0] || '';
  const rest = paragraphs.slice(1);

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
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
