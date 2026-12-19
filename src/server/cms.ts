import { prisma } from '@/lib/db';
import {
  HOME_SECTION_DEFAULTS,
  PAGE_DEFAULTS,
  NAV_DEFAULTS,
  TEMPLATE_DEFAULTS,
} from '@/lib/cms-defaults';

let seeded = false;

export async function ensureCmsSeeded(force = false) {
  if (seeded && !force) return;
  try {
    const sectionCount = await prisma.homepageSection.count();
    if (sectionCount === 0) {
      for (const s of HOME_SECTION_DEFAULTS) {
        await prisma.homepageSection.upsert({
          where: { key: s.key },
          create: {
            key: s.key,
            type: s.type,
            name: s.name,
            position: s.position,
            visible: true,
            draftContent: s.content as never,
            publishedContent: s.content as never,
            publishedAt: new Date(),
          },
          update: {},
        });
      }
    }
    for (const p of PAGE_DEFAULTS) {
      await prisma.contentPage.upsert({
        where: { slug: p.slug },
        create: {
          slug: p.slug,
          title: p.title,
          seoTitle: p.seoTitle,
          seoDescription: p.seoDescription,
          draftBody: p.body,
          publishedBody: p.body,
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
        update: {},
      });
    }
    const navCount = await prisma.navItem.count();
    if (navCount === 0) {
      for (const n of NAV_DEFAULTS) {
        const id = `default-${n.location}-${n.position}`;
        await prisma.navItem.upsert({
          where: { id },
          create: { id, ...n, labelAr: n.labelAr || null },
          update: {},
        });
      }
    }
    for (const t of TEMPLATE_DEFAULTS) {
      await prisma.messageTemplate.upsert({
        where: { key: t.key },
        create: { ...t, enabled: true },
        update: {},
      });
    }
    seeded = true;
  } catch (e) {
    console.error('CMS seed failed', e);
  }
}

export async function getAdminCms() {
  await ensureCmsSeeded();
  const [sections, pages, nav, templates, revisions] = await Promise.all([
    prisma.homepageSection.findMany({ orderBy: { position: 'asc' } }),
    prisma.contentPage.findMany({ orderBy: { slug: 'asc' } }),
    prisma.navItem.findMany({ orderBy: [{ location: 'asc' }, { position: 'asc' }] }),
    prisma.messageTemplate.findMany({ orderBy: { key: 'asc' } }),
    prisma.contentRevision.findMany({ orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);
  return { sections, pages, nav, templates, revisions };
}

function defaultForSection(key: string) {
  return HOME_SECTION_DEFAULTS.find((s) => s.key === key);
}

export type PublicHomeSection = {
  id: string;
  key: string;
  type: string;
  name: string;
  position: number;
  content: Record<string, unknown>;
};

export async function getPublicHomeSections(): Promise<PublicHomeSection[]> {
  await ensureCmsSeeded();
  try {
    const rows = await prisma.homepageSection.findMany({
      where: { visible: true },
      orderBy: { position: 'asc' },
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    // Ensure every default exists even if an admin did not run seed.
    for (const d of HOME_SECTION_DEFAULTS) {
      if (!byKey.has(d.key)) {
        byKey.set(d.key, {
          id: `default-${d.key}`,
          key: d.key,
          type: d.type,
          name: d.name,
          position: d.position,
          visible: true,
          draftContent: d.content as never,
          publishedContent: d.content as never,
          publishedAt: new Date(),
          updatedBy: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never);
      }
    }
    // If DB uses a custom set, include only visible rows; otherwise table rows.
    const source = rows.length ? rows : Array.from(byKey.values());
    return source
      .filter((r) => r.visible)
      .map((r) => {
        const def = defaultForSection(r.key);
        const stored =
          (r.publishedContent as Record<string, unknown> | null) ||
          (r.draftContent as Record<string, unknown> | null) ||
          {};
        return {
          id: r.id,
          key: r.key,
          type: r.type,
          name: r.name,
          position: r.position,
          content: { ...(def?.content || {}), ...stored },
        };
      });
  } catch (e) {
    console.error('getPublicHomeSections fallback', e);
    return HOME_SECTION_DEFAULTS.map((d) => ({
      id: `default-${d.key}`,
      key: d.key,
      type: d.type,
      name: d.name,
      position: d.position,
      content: d.content,
    }));
  }
}

export async function getPublicPage(slug: string) {
  try {
    await ensureCmsSeeded();
    const page = await prisma.contentPage.findUnique({ where: { slug } });
    if (page && page.status === 'PUBLISHED' && page.publishedBody) {
      return {
        slug: page.slug,
        title: page.title,
        body: page.publishedBody,
        seoTitle: page.seoTitle,
        seoDescription: page.seoDescription,
      };
    }
  } catch (e) {
    console.error('getPublicPage failed', e);
  }
  return null;
}

export type PublicNavItem = {
  id: string;
  label: string;
  labelAr: string | null;
  href: string;
  position: number;
};

export async function getPublicNav(location: string): Promise<PublicNavItem[]> {
  try {
    await ensureCmsSeeded();
    const rows = await prisma.navItem.findMany({
      where: { location, visible: true },
      orderBy: { position: 'asc' },
    });
    if (rows.length) {
      return rows.map((r) => ({ id: r.id, label: r.label, labelAr: r.labelAr, href: r.href, position: r.position }));
    }
  } catch (e) {
    console.error('getPublicNav failed', e);
  }
  return NAV_DEFAULTS.filter((n) => n.location === location).map((n, i) => ({
    id: `${location}-${i}`,
    label: n.label,
    labelAr: n.labelAr || null,
    href: n.href,
    position: n.position,
  }));
}

export async function getActiveCollections() {
  try {
    const collections = await prisma.collection.findMany({
      where: { active: true },
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
      include: { products: { orderBy: { position: 'asc' }, include: { product: true } } },
    });
    return collections;
  } catch {
    return [];
  }
}

export async function getCurrentDrop() {
  try {
    return await prisma.drop.findFirst({
      where: { status: 'PUBLISHED' },
      orderBy: [{ isCurrent: 'desc' }, { number: 'desc' }],
      include: { products: { orderBy: { position: 'asc' }, include: { product: true } } },
    });
  } catch {
    return null;
  }
}

export async function getPublishedLookbooks() {
  try {
    return await prisma.lookbook.findMany({
      where: { published: true },
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
      include: { images: { orderBy: { position: 'asc' }, include: { media: true } } },
    });
  } catch {
    return [];
  }
}

export async function renderTemplate(key: string, vars: Record<string, string | number | null | undefined>) {
  try {
    await ensureCmsSeeded();
    const tpl = await prisma.messageTemplate.findUnique({ where: { key } });
    if (!tpl) return null;
    let subject = tpl.subject || '';
    let body = tpl.body;
    for (const [k, v] of Object.entries(vars)) {
      const token = `{{${k}}}`;
      subject = subject.split(token).join(String(v ?? ''));
      body = body.split(token).join(String(v ?? ''));
    }
    return { enabled: tpl.enabled, subject, body };
  } catch {
    return null;
  }
}
