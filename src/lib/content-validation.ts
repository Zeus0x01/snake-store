import { isSafeExternalImageUrl, validateImageDataUrl } from './image-validation';

export const MAX_ANNOUNCEMENT_LENGTH = 300;

type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

function stripControls(value: string, keepNewlines = false) {
  if (keepNewlines) {
    return value
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  }
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ');
}

function oneLine(raw: unknown, max: number) {
  return stripControls(String(raw ?? '')).replace(/\s+/g, ' ').trim().slice(0, max);
}

function multiline(raw: unknown, max: number) {
  return stripControls(String(raw ?? ''), true).trim().slice(0, max);
}

function stringList(raw: unknown, opts: { maxItems: number; maxLength: number }) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, opts.maxItems)
    .map((item) => oneLine(item, opts.maxLength))
    .filter(Boolean);
}

export function sanitizeAnnouncementText(raw: unknown) {
  return oneLine(raw, MAX_ANNOUNCEMENT_LENGTH);
}

export function isSafeCmsHref(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value || value.length > 500) return false;
  if (/[\s\u0000-\u001f\u007f\\]/.test(value)) return false;
  if (value.startsWith('//')) return false;
  if (value.startsWith('/')) return true;
  if (value.startsWith('#')) return true;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return Boolean(url.hostname) && !url.username && !url.password;
    }
    if (url.protocol === 'mailto:') return /^mailto:[^@\s]+@[^@\s]+/i.test(value);
    if (url.protocol === 'tel:') return /^tel:\+?[0-9().\-\s]{5,}$/i.test(value);
    return false;
  } catch {
    return false;
  }
}

export function isSafeCmsImageReference(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value) return true;
  if (value.length > 6_000_000) return false;
  if (value.startsWith('/img/') || value.startsWith('/uploads/')) {
    return value.length <= 300 && !value.includes('..') && !/[\u0000-\u001f<>"'`\\]/.test(value);
  }
  if (value.startsWith('data:')) {
    return validateImageDataUrl(value).ok;
  }
  return isSafeExternalImageUrl(value);
}

export function sanitizeHeroContent(input: Record<string, unknown>): Validation<Record<string, unknown>> {
  const titleLines = stringList(input.titleLines, { maxItems: 6, maxLength: 90 });
  if (titleLines.length === 0) return { ok: false, error: 'عنوان الهيرو مطلوب (سطر واحد على الأقل)' };
  const heroImage = typeof input.heroImage === 'string' ? input.heroImage.trim() : '';
  if (!isSafeCmsImageReference(heroImage)) return { ok: false, error: 'رابط صورة الهيرو غير صالح' };
  const mobileHeroImage = typeof input.mobileHeroImage === 'string' ? input.mobileHeroImage.trim() : '';
  if (!isSafeCmsImageReference(mobileHeroImage)) {
    return { ok: false, error: 'رابط صورة الهيرو للموبايل غير صالح' };
  }
  const ctaHref = oneLine(input.ctaHref, 500) || '/shop';
  if (!isSafeCmsHref(ctaHref)) return { ok: false, error: 'رابط زر الهيرو غير صالح' };
  return {
    ok: true,
    value: {
      kickerLeft: oneLine(input.kickerLeft, 80),
      kickerRight: oneLine(input.kickerRight, 80),
      titleLines,
      description: multiline(input.description, 600),
      ctaLabel: oneLine(input.ctaLabel, 60),
      ctaHref,
      heroImage,
      mobileHeroImage,
      heroProductId: oneLine(input.heroProductId, 120),
      showCount: input.showCount !== false,
      footerText: oneLine(input.footerText, 80),
    },
  };
}

export function sanitizeSectionContent(
  type: string,
  input: Record<string, unknown>,
): Validation<Record<string, unknown>> {
  if (type === 'hero') return sanitizeHeroContent(input);

  if (type === 'products') {
    return {
      ok: true,
      value: {
        label: oneLine(input.label, 80),
        heading: oneLine(input.heading, 120),
        badgeFallback: oneLine(input.badgeFallback, 80),
        productIds: stringList(input.productIds, { maxItems: 500, maxLength: 120 }),
        showColorHint: input.showColorHint !== false,
      },
    };
  }

  if (type === 'statement') {
    const rawSpecs = Array.isArray(input.specs) ? input.specs.slice(0, 12) : [];
    const specs = rawSpecs
      .map((raw) => {
        const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
        return { value: oneLine(item.value, 60), label: oneLine(item.label, 80) };
      })
      .filter((item) => item.value || item.label);
    return {
      ok: true,
      value: {
        label: oneLine(input.label, 80),
        titleLines: stringList(input.titleLines, { maxItems: 6, maxLength: 90 }),
        body: multiline(input.body, 3000),
        specs,
      },
    };
  }

  if (type === 'cta') {
    const image = typeof input.image === 'string' ? input.image.trim() : '';
    if (!isSafeCmsImageReference(image)) return { ok: false, error: 'رابط صورة البانر غير صالح' };
    const ctaHref = oneLine(input.ctaHref, 500) || '/shop';
    if (!isSafeCmsHref(ctaHref)) return { ok: false, error: 'رابط زر البانر غير صالح' };
    return {
      ok: true,
      value: {
        label: oneLine(input.label, 80),
        titleLines: stringList(input.titleLines, { maxItems: 6, maxLength: 90 }),
        body: multiline(input.body, 3000),
        ctaLabel: oneLine(input.ctaLabel, 60),
        ctaHref,
        image,
        featuredProductId: oneLine(input.featuredProductId, 120),
      },
    };
  }

  try {
    const serialized = JSON.stringify(input);
    if (!serialized || serialized.length > 100_000) {
      return { ok: false, error: 'محتوى القسم كبير جدًا' };
    }
    return { ok: true, value: JSON.parse(serialized) as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'محتوى القسم غير صالح' };
  }
}
