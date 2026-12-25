import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { isSafeCmsHref, sanitizeAnnouncementText, sanitizeSectionContent } from '@/lib/content-validation';
import {
  getAnnouncementAdminState,
  normalizeAnnouncementHref,
  publishAnnouncement,
  saveAnnouncementDraft,
} from '@/server/settings';
import { ensureCmsSeeded, getAdminCms } from '@/server/cms';

export const dynamic = 'force-dynamic';

async function snapshot(entityType: string, entityId: string, data: unknown, adminId: string) {
  await prisma.contentRevision.create({
    data: { entityType, entityId, snapshot: data as never, createdBy: adminId },
  });
}

export async function GET() {
  const { admin, response } = await requireAdminApi('content.view');
  if (!admin) return response;
  const data = await getAdminCms();
  return NextResponse.json({ ok: true, ...data });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('content.edit');
  if (!admin) return response;

  const limited = await rateLimit(`content:${admin.id}`, 180, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  await ensureCmsSeeded();
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const action = String(body.action || '');

  try {
    if (action === 'saveSection') {
      const id = String(body.id || '');
      const section = await prisma.homepageSection.findUnique({ where: { id } });
      if (!section) return NextResponse.json({ ok: false, error: 'القسم غير موجود' }, { status: 404 });
      const data: Record<string, unknown> = {};
      if (body.draftContent && typeof body.draftContent === 'object') {
        const merged = {
          ...((section.draftContent as Record<string, unknown>) || {}),
          ...(body.draftContent as Record<string, unknown>),
        };
        const sanitized = sanitizeSectionContent(section.type, merged);
        if (!sanitized.ok) {
          return NextResponse.json({ ok: false, error: sanitized.error }, { status: 400 });
        }
        data.draftContent = sanitized.value;
        if (body.publish) {
          data.publishedContent = sanitized.value;
          data.publishedAt = new Date();
          await snapshot('HomepageSection', id, sanitized.value, admin.id);
        }
      }
      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (!name) return NextResponse.json({ ok: false, error: 'اسم القسم مطلوب' }, { status: 400 });
        data.name = name;
      }
      if (body.visible !== undefined) data.visible = Boolean(body.visible);
      if (body.position !== undefined) data.position = Number(body.position) || 0;
      data.updatedBy = admin.id;
      const updated = await prisma.homepageSection.update({ where: { id }, data: data as never });
      await logActivity({
        adminId: admin.id,
        action: body.publish ? 'CONTENT_SECTION_PUBLISHED' : 'CONTENT_SECTION_SAVED',
        resourceType: 'HomepageSection',
        resourceId: id,
        summary: `${body.publish ? 'نشر' : 'حفظ'} قسم ${updated.name}`,
      });
      return NextResponse.json({ ok: true, section: updated });
    }

    if (action === 'publishSection' || action === 'unpublishSection') {
      const id = String(body.id || '');
      const section = await prisma.homepageSection.findUnique({ where: { id } });
      if (!section) return NextResponse.json({ ok: false, error: 'القسم غير موجود' }, { status: 404 });
      if (action === 'publishSection') {
        const updated = await prisma.homepageSection.update({
          where: { id },
          data: { publishedContent: section.draftContent as never, publishedAt: new Date(), updatedBy: admin.id },
        });
        await snapshot('HomepageSection', id, section.draftContent, admin.id);
        await logActivity({ adminId: admin.id, action: 'CONTENT_SECTION_PUBLISHED', resourceType: 'HomepageSection', resourceId: id, summary: `نشر قسم ${updated.name}` });
        return NextResponse.json({ ok: true, section: updated });
      }
      const updated = await prisma.homepageSection.update({ where: { id }, data: { visible: false, updatedBy: admin.id } });
      await logActivity({ adminId: admin.id, action: 'CONTENT_SECTION_HIDDEN', resourceType: 'HomepageSection', resourceId: id, summary: `إخفاء قسم ${updated.name}` });
      return NextResponse.json({ ok: true, section: updated });
    }

    if (action === 'saveAnnouncement' || action === 'publishAnnouncement') {
      const existing = await getAnnouncementAdminState();
      const usesProvidedDraft =
        body.draftEnabled !== undefined || body.draftText !== undefined;
      const enabled = usesProvidedDraft ? Boolean(body.draftEnabled) : existing.draftEnabled;
      const text = sanitizeAnnouncementText(usesProvidedDraft ? body.draftText : existing.draftText);
      const rawHref = body.draftHref !== undefined || body.href !== undefined
        ? body.draftHref !== undefined
          ? body.draftHref
          : body.href
        : existing.draftHref;
      if (typeof rawHref === 'string' && rawHref.trim() && !normalizeAnnouncementHref(rawHref)) {
        return NextResponse.json({ ok: false, error: 'رابط الإعلان غير صالح — استخدم مسارًا داخليًا يبدأ بـ / أو رابط https كامل' }, { status: 400 });
      }
      const href = normalizeAnnouncementHref(rawHref);
      const shouldPublish = action === 'publishAnnouncement' || Boolean(body.publish);
      if (enabled && !text) {
        return NextResponse.json({ ok: false, error: 'نص الإعلان مطلوب قبل تفعيله أو نشره' }, { status: 400 });
      }
      if (shouldPublish) {
        await publishAnnouncement({ enabled, text, href }, admin.id);
        await snapshot('Announcement', 'website', { enabled, text, href }, admin.id);
        await logActivity({
          adminId: admin.id,
          action: 'CONTENT_ANNOUNCEMENT_PUBLISHED',
          resourceType: 'StoreSetting',
          resourceId: 'announcement',
          summary: 'نشر إعلان الصفحة الرئيسية',
          metadata: { enabled, textLength: text.length, hasHref: Boolean(href) },
        });
      } else {
        await saveAnnouncementDraft({ enabled, text, href }, admin.id);
        await logActivity({
          adminId: admin.id,
          action: 'CONTENT_ANNOUNCEMENT_SAVED',
          resourceType: 'StoreSetting',
          resourceId: 'announcement',
          summary: 'حفظ مسودة إعلان الصفحة الرئيسية',
          metadata: { enabled, textLength: text.length },
        });
      }
      const announcement = await getAnnouncementAdminState();
      return NextResponse.json({ ok: true, announcement });
    }

    if (action === 'reorderSections') {
      const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
      const ids = items.map((raw) => String((raw as { id?: unknown })?.id || ''));
      if (!items.length || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
        return NextResponse.json({ ok: false, error: 'ترتيب الأقسام غير صالح' }, { status: 400 });
      }
      await prisma.$transaction(
        items.map((raw, i) => {
          const item = raw as { id?: string; position?: number };
          return prisma.homepageSection.update({
            where: { id: String(item.id) },
            data: { position: Number.isFinite(Number(item.position)) ? Number(item.position) : i, updatedBy: admin.id },
          });
        }),
      );
      await logActivity({
        adminId: admin.id,
        action: 'CONTENT_SECTIONS_REORDERED',
        resourceType: 'HomepageSection',
        resourceId: 'home',
        summary: 'تغيير ترتيب أقسام الصفحة الرئيسية',
        metadata: { order: ids },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'savePage') {
      const title = String(body.title || '').trim();
      const draftBody = String(body.draftBody || '');
      if (title.length < 2) return NextResponse.json({ ok: false, error: 'عنوان الصفحة قصير جدًا' }, { status: 400 });
      if (draftBody.length > 60_000) return NextResponse.json({ ok: false, error: 'محتوى الصفحة طويل جدًا' }, { status: 400 });
      const data = {
        title,
        draftBody,
        seoTitle: body.seoTitle ? String(body.seoTitle).trim().slice(0, 200) : null,
        seoDescription: body.seoDescription ? String(body.seoDescription).trim().slice(0, 400) : null,
        updatedBy: admin.id,
      };
      let page;
      if (body.id) {
        page = await prisma.contentPage.update({ where: { id: String(body.id) }, data });
      } else {
        const slug = String(body.slug || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '');
        if (!slug) return NextResponse.json({ ok: false, error: 'رابط الصفحة مطلوب (أحرف إنجليزية وأرقام)' }, { status: 400 });
        page = await prisma.contentPage.upsert({
          where: { slug },
          create: { ...data, slug, status: 'DRAFT' },
          update: data,
        });
      }
      await logActivity({ adminId: admin.id, action: 'CONTENT_PAGE_SAVED', resourceType: 'ContentPage', resourceId: page.id, summary: `حفظ صفحة ${page.title}` });
      return NextResponse.json({ ok: true, page });
    }

    if (action === 'publishPage' || action === 'unpublishPage') {
      const id = String(body.id || '');
      const page = await prisma.contentPage.findUnique({ where: { id } });
      if (!page) return NextResponse.json({ ok: false, error: 'الصفحة غير موجودة' }, { status: 404 });
      if (action === 'publishPage') {
        if (!page.title.trim() || !page.draftBody.trim()) {
          return NextResponse.json({ ok: false, error: 'لا يمكن نشر صفحة فارغة' }, { status: 400 });
        }
        const updated = await prisma.contentPage.update({
          where: { id },
          data: { publishedBody: page.draftBody, status: 'PUBLISHED', publishedAt: new Date(), updatedBy: admin.id },
        });
        await snapshot('ContentPage', id, { title: page.title, body: page.draftBody }, admin.id);
        await logActivity({ adminId: admin.id, action: 'CONTENT_PAGE_PUBLISHED', resourceType: 'ContentPage', resourceId: id, summary: `نشر صفحة ${page.title}` });
        return NextResponse.json({ ok: true, page: updated });
      }
      const updated = await prisma.contentPage.update({ where: { id }, data: { status: 'DRAFT', publishedBody: null, updatedBy: admin.id } });
      await logActivity({ adminId: admin.id, action: 'CONTENT_PAGE_UNPUBLISHED', resourceType: 'ContentPage', resourceId: id, summary: `إلغاء نشر صفحة ${page.title}` });
      return NextResponse.json({ ok: true, page: updated });
    }

    if (action === 'saveNav') {
      const location = String(body.location || '').trim();
      if (!['header', 'footer'].includes(location)) return NextResponse.json({ ok: false, error: 'موقع القائمة غير صالح' }, { status: 400 });
      const items = Array.isArray(body.items) ? body.items : [];
      const clean = items.map((raw, i) => {
        const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const label = String(item.label || '').trim().slice(0, 60);
        const href = String(item.href || '').trim().slice(0, 300);
        if (!label || !href || !isSafeCmsHref(href)) return null;
        return {
          location,
          label,
          labelAr: item.labelAr ? String(item.labelAr).trim().slice(0, 60) : null,
          href,
          position: Number.isFinite(Number(item.position)) ? Number(item.position) : i,
          visible: item.visible !== false,
        };
      }).filter((v): v is NonNullable<typeof v> => Boolean(v));
      const saved = await prisma.$transaction(async (tx) => {
        await tx.navItem.deleteMany({ where: { location } });
        if (clean.length) await tx.navItem.createMany({ data: clean });
        return tx.navItem.findMany({ where: { location }, orderBy: { position: 'asc' } });
      });
      await logActivity({ adminId: admin.id, action: 'CONTENT_NAV_SAVED', resourceType: 'NavItem', resourceId: location, summary: `تحديث قائمة ${location === 'header' ? 'الهيدر' : 'الفوتر'} (${saved.length} عنصر)` });
      return NextResponse.json({ ok: true, nav: saved });
    }

    if (action === 'saveTemplate') {
      const key = String(body.key || '');
      if (!key) return NextResponse.json({ ok: false, error: 'مفتاح القالب مطلوب' }, { status: 400 });
      const bodyText = String(body.body || '');
      const subject = String(body.subject || '').trim().slice(0, 250) || null;
      if (subject !== null && bodyText.length > 8000) return NextResponse.json({ ok: false, error: 'نص القالب طويل جدًا' }, { status: 400 });
      const template = await prisma.messageTemplate.upsert({
        where: { key },
        create: {
          key,
          name: String(body.name || key),
          subject,
          body: bodyText.slice(0, 8000),
          enabled: body.enabled !== false,
          updatedBy: admin.id,
        },
        update: {
          name: body.name ? String(body.name) : undefined,
          subject,
          body: bodyText.slice(0, 8000),
          enabled: body.enabled !== false,
          updatedBy: admin.id,
        },
      });
      await logActivity({ adminId: admin.id, action: 'TEMPLATE_SAVED', resourceType: 'MessageTemplate', resourceId: key, summary: `تحديث قالب ${template.name}` });
      return NextResponse.json({ ok: true, template });
    }

    if (action === 'deletePage') {
      const id = String(body.id || '').trim();
      if (!id) return NextResponse.json({ ok: false, error: 'معرّف الصفحة مطلوب' }, { status: 400 });
      const page = await prisma.contentPage.findUnique({ where: { id } });
      if (!page) return NextResponse.json({ ok: false, error: 'الصفحة غير موجودة' }, { status: 404 });
      await prisma.contentRevision.deleteMany({ where: { entityType: 'ContentPage', entityId: id } });
      await prisma.contentPage.delete({ where: { id } });
      await logActivity({ adminId: admin.id, action: 'CONTENT_PAGE_DELETED', resourceType: 'ContentPage', resourceId: id, summary: `حذف صفحة المحتوى «${page.title}» نهائيًا`, metadata: { slug: page.slug } });
      return NextResponse.json({ ok: true, deleted: true });
    }

    if (action === 'deleteTemplate') {
      const key = String(body.key || '').trim();
      if (!key) return NextResponse.json({ ok: false, error: 'مفتاح القالب مطلوب' }, { status: 400 });
      const template = await prisma.messageTemplate.findUnique({ where: { key } });
      if (!template) return NextResponse.json({ ok: false, error: 'القالب غير موجود' }, { status: 404 });
      await prisma.messageTemplate.delete({ where: { key } });
      await logActivity({ adminId: admin.id, action: 'TEMPLATE_DELETED', resourceType: 'MessageTemplate', resourceId: key, summary: `حذف قالب الرسالة «${template.name}» نهائيًا` });
      return NextResponse.json({ ok: true, deleted: true });
    }

    return NextResponse.json({ ok: false, error: 'إجراء غير معروف' }, { status: 400 });
  } catch (e) {
    console.error('content API failed', e);
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      return NextResponse.json({ ok: false, error: 'تعذّر حفظ المحتوى — تحقق من البيانات' }, { status: 400 });
    }
    return NextResponse.json({ ok: false, error: 'تعذّر حفظ المحتوى' }, { status: 500 });
  }
}
