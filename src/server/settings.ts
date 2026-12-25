import { cache } from 'react';
import { prisma } from '@/lib/db';
import { isSafeCmsHref } from '@/lib/content-validation';
import type { PublicStoreControl } from '@/lib/store-control';

export type SettingsMap = Record<string, unknown>;

export const DEFAULT_GENERAL = {
  storeName: 'SNAKE',
  logo: '/img/brand/snake-logo-black-mark.png',
  contactPhone: '',
  supportEmail: '',
  currency: 'EGP',
  timeZone: 'Africa/Cairo',
  defaultShippingCairo: Number(process.env.NEXT_PUBLIC_SHIPPING_CAIRO || 60),
  defaultShippingOther: Number(process.env.NEXT_PUBLIC_SHIPPING_OTHER || 90),
  freeShippingOver: Number(process.env.NEXT_PUBLIC_FREE_SHIPPING_OVER || 2500),
};

export const DEFAULT_CHECKOUT = {
  instapayEnabled: Boolean(process.env.INSTAPAY_URL),
  codEnabled: false,
  requiredFields: ['customerName', 'phone', 'city', 'address'],
  shippingInfo: 'التوصيل خلال 24–48 ساعة داخل مصر.',
  checkoutNote: 'الدفع عبر InstaPay فقط، ويتم تأكيد الطلب بعد مراجعة التحويل.',
};

export const DEFAULT_ORDERS = {
  orderPrefix: 'SNK',
  defaultStatus: 'AWAITING_PAYMENT',
  restoreStockOnCancel: true,
  allowAdminCancel: true,
};

export const DEFAULT_WEBSITE = {
  announcementEnabled: false,
  announcementText: '',
  announcementHref: '',
  maintenanceMode: false,
  seoTitle: 'SNAKE — DROP 01 / CAIRO',
  seoDescription: 'قطع محدودة من الملابس بتصميم من القاهرة. الدفع عبر InstaPay والتوصيل خلال 24–48 ساعة.',
  instagramUrl: process.env.NEXT_PUBLIC_INSTAGRAM_URL || '',
  whatsappNumber: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '',
};

export const DEFAULT_NOTIFICATIONS = {
  soundEnabled: true,
  browserPushEnabled: false,
  telegramEnabled: false,
  emailEnabled: false,
  whatsappEnabled: false,
  telegramChatId: '',
  notificationEmail: '',
};

export const DEFAULT_FINANCE = {
  paymentFeePercent: '0',
  paymentFeeFixed: '0',
};

export const DEFAULT_META = {
  pixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID || '',
};

export type SettingGroup = 'general' | 'checkout' | 'orders' | 'website' | 'notifications' | 'finance' | 'meta';

const DEFAULTS: Record<SettingGroup, Record<string, unknown>> = {
  general: DEFAULT_GENERAL,
  checkout: DEFAULT_CHECKOUT,
  orders: DEFAULT_ORDERS,
  website: DEFAULT_WEBSITE,
  notifications: DEFAULT_NOTIFICATIONS,
  finance: DEFAULT_FINANCE,
  meta: DEFAULT_META,
};

export const getSetting = cache(async <T extends Record<string, unknown>>(group: SettingGroup): Promise<T> => {
  const defaults = { ...(DEFAULTS[group] as T) };
  try {
    const row = await prisma.storeSetting.findUnique({ where: { key: `group:${group}` } });
    if (row && row.value && typeof row.value === 'object' && !Array.isArray(row.value)) {
      return { ...defaults, ...(row.value as Partial<T>) };
    }
  } catch {
    // Fallback to defaults if DB is temporarily unavailable.
  }
  return defaults;
});

export async function setSetting(group: SettingGroup, patch: Record<string, unknown>, updatedBy?: string) {
  const current = await getSetting(group);
  const next = { ...current, ...patch };
  await prisma.storeSetting.upsert({
    where: { key: `group:${group}` },
    create: { key: `group:${group}`, group, value: next as never, updatedBy: updatedBy || null },
    update: { value: next as never, updatedBy: updatedBy || null },
  });
  return next;
}

export async function getAllSettingsForAdmin() {
  const [general, checkout, orders, website, notifications, finance, meta] = await Promise.all([
    getSetting<typeof DEFAULT_GENERAL>('general'),
    getSetting<typeof DEFAULT_CHECKOUT>('checkout'),
    getSetting<typeof DEFAULT_ORDERS>('orders'),
    getSetting<typeof DEFAULT_WEBSITE>('website'),
    getSetting<typeof DEFAULT_NOTIFICATIONS>('notifications'),
    getSetting<typeof DEFAULT_FINANCE>('finance'),
    getSetting<typeof DEFAULT_META>('meta'),
  ]);
  return { general, checkout, orders, website, notifications, finance, meta };
}

export async function getPublicSettings() {
  const [general, checkout, website, meta] = await Promise.all([
    getSetting<typeof DEFAULT_GENERAL>('general'),
    getSetting<typeof DEFAULT_CHECKOUT>('checkout'),
    getSetting<typeof DEFAULT_WEBSITE>('website'),
    getSetting<typeof DEFAULT_META>('meta'),
  ]);
  // Store-control state (no password hash). Dynamic import avoids a static
  // settings <-> store-control <-> scheduler cycle. Falls back to an open
  // ONLINE store when the control row cannot be read.
  let storeControl: PublicStoreControl = {
    mode: 'ONLINE',
    checkoutEnabled: true,
    maintenanceTitle: null as string | null,
    maintenanceMessage: null as string | null,
    comingSoonTitle: null as string | null,
    comingSoonMessage: null as string | null,
    comingSoonMediaUrl: null as string | null,
    comingSoonDropAt: null as string | null,
    emergencyTitle: null as string | null,
    emergencyMessage: null as string | null,
  };
  try {
    const { getPublicStoreControl } = await import('./store-control');
    storeControl = await getPublicStoreControl();
  } catch {
    // keep fallback above
  }
  return {
    storeName: general.storeName,
    announcementEnabled: Boolean(website.announcementEnabled && website.announcementText),
    announcementText: String(website.announcementText || ''),
    announcementHref: normalizeAnnouncementHref(website.announcementHref),
    // Legacy key preserved; also reflects the StoreControl MAINTENANCE mode.
    maintenanceMode: Boolean(website.maintenanceMode) || storeControl.mode === 'MAINTENANCE',
    storeControl,
    seoTitle: website.seoTitle,
    seoDescription: website.seoDescription,
    instagramUrl: website.instagramUrl,
    whatsappNumber: website.whatsappNumber,
    instapayEnabled: Boolean(checkout.instapayEnabled),
    metaPixelId: /^\d{5,25}$/.test(String(meta.pixelId || '')) ? String(meta.pixelId) : '',
  };
}

export async function getPreviewSettings() {
  const [base, announcement] = await Promise.all([getPublicSettings(), getAnnouncementAdminState()]);
  return {
    ...base,
    announcementEnabled: Boolean(announcement.draftEnabled && announcement.draftText),
    announcementText: announcement.draftText,
    announcementHref: announcement.draftHref,
  };
}

/** Only safe internal paths or absolute http(s)/mailto/tel links are kept. Empty hides the link. */
export function normalizeAnnouncementHref(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  if (!value) return '';
  return isSafeCmsHref(value) ? value : '';
}

export type AnnouncementAdminState = {
  publishedEnabled: boolean;
  publishedText: string;
  publishedHref: string;
  draftEnabled: boolean;
  draftText: string;
  draftHref: string;
  hasDraftFields: boolean;
  hasUnpublishedDraft: boolean;
};

async function getStoredWebsiteRaw(): Promise<Record<string, unknown>> {
  try {
    const row = await prisma.storeSetting.findUnique({ where: { key: 'group:website' } });
    if (row && row.value && typeof row.value === 'object' && !Array.isArray(row.value)) {
      return row.value as Record<string, unknown>;
    }
  } catch {
    // Fall back to defaults when the setting cannot be read.
  }
  return {};
}

export async function getAnnouncementAdminState(): Promise<AnnouncementAdminState> {
  const stored = await getStoredWebsiteRaw();
  const website = { ...DEFAULT_WEBSITE, ...stored } as Record<string, unknown>;
  const publishedEnabled = Boolean(website.announcementEnabled);
  const publishedText = String(website.announcementText || '');
  const publishedHref = normalizeAnnouncementHref(website.announcementHref);
  const hasDraftFields =
    Object.prototype.hasOwnProperty.call(stored, 'announcementDraftEnabled') ||
    Object.prototype.hasOwnProperty.call(stored, 'announcementDraftText') ||
    Object.prototype.hasOwnProperty.call(stored, 'announcementDraftHref');
  const draftEnabled = hasDraftFields ? Boolean(stored.announcementDraftEnabled) : publishedEnabled;
  const draftText = hasDraftFields ? String(stored.announcementDraftText || '') : publishedText;
  const hasDraftHref = Object.prototype.hasOwnProperty.call(stored, 'announcementDraftHref');
  const draftHref = hasDraftHref ? normalizeAnnouncementHref(stored.announcementDraftHref) : publishedHref;
  return {
    publishedEnabled,
    publishedText,
    publishedHref,
    draftEnabled,
    draftText,
    draftHref,
    hasDraftFields,
    hasUnpublishedDraft:
      draftEnabled !== publishedEnabled || draftText !== publishedText || draftHref !== publishedHref,
  };
}

export async function saveAnnouncementDraft(
  input: { enabled: boolean; text: string; href?: string },
  updatedBy?: string,
) {
  return setSetting(
    'website',
    {
      announcementDraftEnabled: input.enabled,
      announcementDraftText: input.text,
      announcementDraftHref: normalizeAnnouncementHref(input.href),
    },
    updatedBy,
  );
}

export async function publishAnnouncement(
  input: { enabled: boolean; text: string; href?: string },
  updatedBy?: string,
) {
  const href = normalizeAnnouncementHref(input.href);
  return setSetting(
    'website',
    {
      announcementEnabled: input.enabled,
      announcementText: input.text,
      announcementHref: href,
      announcementDraftEnabled: input.enabled,
      announcementDraftText: input.text,
      announcementDraftHref: href,
    },
    updatedBy,
  );
}

export async function publishCurrentAnnouncementDraft(updatedBy?: string) {
  const state = await getAnnouncementAdminState();
  return publishAnnouncement(
    { enabled: state.draftEnabled, text: state.draftText, href: state.draftHref },
    updatedBy,
  );
}

export async function getRawSecret(key: string): Promise<Record<string, unknown> | null> {
  const row = await prisma.storeSetting.findUnique({ where: { key } });
  if (!row || !row.value || typeof row.value !== 'object' || Array.isArray(row.value)) return null;
  return row.value as Record<string, unknown>;
}

export async function setRawSecret(key: string, value: Record<string, unknown>, group = 'secrets') {
  await prisma.storeSetting.upsert({
    where: { key },
    create: { key, group, value: value as never },
    update: { value: value as never },
  });
}
