import { prisma } from '@/lib/db';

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

export async function getSetting<T extends Record<string, unknown>>(group: SettingGroup): Promise<T> {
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
}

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
  return {
    storeName: general.storeName,
    announcementEnabled: Boolean(website.announcementEnabled && website.announcementText),
    announcementText: String(website.announcementText || ''),
    maintenanceMode: Boolean(website.maintenanceMode),
    seoTitle: website.seoTitle,
    seoDescription: website.seoDescription,
    instagramUrl: website.instagramUrl,
    whatsappNumber: website.whatsappNumber,
    instapayEnabled: Boolean(checkout.instapayEnabled),
    metaPixelId: /^\d{5,25}$/.test(String(meta.pixelId || '')) ? String(meta.pixelId) : '',
  };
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
