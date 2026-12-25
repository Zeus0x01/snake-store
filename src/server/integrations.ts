import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { getSetting, DEFAULT_NOTIFICATIONS, DEFAULT_WEBSITE } from '@/server/settings';
import { getMetaStatus, disconnectMeta } from '@/server/meta';

export type IntegrationStatus = 'CONNECTED' | 'CONFIGURED' | 'NOT_CONFIGURED' | 'ERROR' | 'DISCONNECTED';

export interface IntegrationProviderView {
  id: string;
  name: string;
  category: 'ads' | 'pixel' | 'capi' | 'shipping' | 'email' | 'whatsapp' | 'analytics';
  status: IntegrationStatus;
  configured: boolean;
  connected: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  details: Record<string, unknown>;
  actions: Array<{ id: string; label: string; href?: string; endpoint?: string; method?: 'POST' | 'DELETE' }>;
  note?: string;
}

export async function getIntegrationsOverview(): Promise<{ providers: IntegrationProviderView[]; checkedAt: string }> {
  const [status, notifications, website, shippingProviders, lastSync, lastSuccessSync, lastConversion, lastFailedConversion] =
    await Promise.all([
      getMetaStatus().catch(() => null),
      getSetting<typeof DEFAULT_NOTIFICATIONS>('notifications').catch(() => ({ ...DEFAULT_NOTIFICATIONS })),
      getSetting<typeof DEFAULT_WEBSITE>('website').catch(() => ({ ...DEFAULT_WEBSITE })),
      prisma.shippingProvider.findMany({ select: { id: true, active: true } }).catch(() => []),
      prisma.metaSyncRun.findFirst({ orderBy: { startedAt: 'desc' } }).catch(() => null),
      prisma.metaSyncRun
        .findFirst({ where: { status: 'SUCCESS' }, orderBy: { startedAt: 'desc' } })
        .catch(() => null),
      prisma.metaConversionEvent
        .findFirst({ where: { status: 'SENT' }, orderBy: { sentAt: 'desc' } })
        .catch(() => null),
      prisma.metaConversionEvent
        .findFirst({ where: { status: 'FAILED' }, orderBy: { updatedAt: 'desc' } })
        .catch(() => null),
    ]);

  const connection = status?.connection;
  const config = status?.config;
  const pixelId = status?.pixelId || '';
  const metaConnected = Boolean(connection && connection.status === 'CONNECTED' && connection.hasAccessToken);
  const metaLastError = connection?.lastError || lastSync?.error || null;
  const metaLastSuccess = lastSuccessSync?.finishedAt || lastSuccessSync?.startedAt || connection?.lastSyncAt || null;

  const providers: IntegrationProviderView[] = [];

  providers.push({
    id: 'meta-ads',
    name: 'Meta Ads',
    category: 'ads',
    status: metaConnected ? (metaLastError ? 'ERROR' : 'CONNECTED') : config?.oauthConfigured ? 'DISCONNECTED' : 'NOT_CONFIGURED',
    configured: Boolean(config?.oauthConfigured),
    connected: metaConnected,
    lastSuccessAt: metaLastSuccess ? new Date(metaLastSuccess).toISOString() : null,
    lastError: metaLastError,
    details: {
      adAccountId: connection?.adAccountId || null,
      adAccountName: connection?.adAccountName || null,
      tokenExpiresAt: connection?.tokenExpiresAt ? new Date(connection.tokenExpiresAt).toISOString() : null,
      oauthConfigured: Boolean(config?.oauthConfigured),
      missing: config?.missing || [],
    },
    actions: [
      ...(metaConnected ? [{ id: 'meta:disconnect', label: 'فصل الربط', endpoint: '/api/admin/integrations', method: 'POST' as const }] : []),
      { id: 'meta:connect', label: metaConnected ? 'إدارة Meta' : 'ربط Meta', href: '/admin/marketing' },
    ],
  });

  providers.push({
    id: 'meta-pixel',
    name: 'Meta Pixel',
    category: 'pixel',
    status: pixelId ? 'CONFIGURED' : 'NOT_CONFIGURED',
    configured: Boolean(pixelId),
    connected: Boolean(pixelId),
    lastSuccessAt: null,
    lastError: null,
    details: { pixelId: pixelId || null },
    actions: [{ id: 'pixel:settings', label: 'إعدادات البكسل', href: '/admin/marketing' }],
    note: 'يعمل على المتجر عبر /api/public/site عند ضبط رقم البكسل.',
  });

  const capiConfigured = Boolean(connection?.hasCapiToken || config?.capiEnvConfigured);
  const capiConnected = Boolean(connection?.hasCapiToken);
  const capiFailed = Boolean(lastFailedConversion?.lastError);
  providers.push({
    id: 'meta-capi',
    name: 'Meta Conversions API',
    category: 'capi',
    status: capiConnected ? (capiFailed ? 'ERROR' : 'CONNECTED') : capiConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    configured: capiConfigured,
    connected: capiConnected,
    lastSuccessAt: lastConversion?.sentAt ? new Date(lastConversion.sentAt).toISOString() : null,
    lastError: lastFailedConversion?.lastError || null,
    details: {
      hasToken: capiConnected,
      envTokenPresent: Boolean(config?.capiEnvConfigured),
      lastEventStatus: lastConversion?.status || lastFailedConversion?.status || null,
    },
    actions: [{ id: 'capi:settings', label: 'إعدادات CAPI', href: '/admin/marketing' }],
  });

  const activeShipping = shippingProviders.filter((p) => p.active).length;
  providers.push({
    id: 'shipping',
    name: 'الشحن',
    category: 'shipping',
    status: activeShipping > 0 ? 'CONFIGURED' : 'NOT_CONFIGURED',
    configured: activeShipping > 0,
    connected: false,
    lastSuccessAt: null,
    lastError: null,
    details: { activeProviders: activeShipping, totalProviders: shippingProviders.length },
    actions: [{ id: 'shipping:manage', label: 'إدارة مزودي الشحن', href: '/admin/operations' }],
    note: 'إعداد فقط — بوالص الشحن تُطبع يدويًا. عند تحويل المزود إلى وضع API تُستخدم المفاتيح المشفرة عبر طبقة محولات الشحن الجاهزة في src/server/shipping-adapters.ts.',
  });

  const emailConfigured = Boolean(notifications.emailEnabled && notifications.notificationEmail);
  providers.push({
    id: 'email',
    name: 'البريد الإلكتروني',
    category: 'email',
    status: emailConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    configured: emailConfigured,
    connected: false,
    lastSuccessAt: null,
    lastError: null,
    details: { enabled: Boolean(notifications.emailEnabled), hasAddress: Boolean(notifications.notificationEmail) },
    actions: [{ id: 'email:settings', label: 'إعدادات الإشعارات', href: '/admin/settings' }],
    note: 'إعداد فقط — لا يوجد مزود بريد مُفعَّل في الكود حاليًا؛ الإشعارات تُرسل عبر Web Push.',
  });

  const whatsappConfigured = Boolean(notifications.whatsappEnabled && website.whatsappNumber);
  providers.push({
    id: 'whatsapp',
    name: 'WhatsApp',
    category: 'whatsapp',
    status: whatsappConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    configured: whatsappConfigured,
    connected: false,
    lastSuccessAt: null,
    lastError: null,
    details: { enabled: Boolean(notifications.whatsappEnabled), hasNumber: Boolean(website.whatsappNumber) },
    actions: [{ id: 'whatsapp:settings', label: 'إعدادات الموقع', href: '/admin/settings' }],
    note: 'إعداد فقط — الطلبات تُفتح عبر روابط wa.me ولا يوجد إرسال تلقائي.',
  });

  providers.push({
    id: 'analytics',
    name: 'التحليلات',
    category: 'analytics',
    status: 'CONFIGURED',
    configured: true,
    connected: false,
    lastSuccessAt: null,
    lastError: null,
    details: { internalAnalytics: true, metaPixel: Boolean(pixelId) },
    actions: [{ id: 'analytics:open', label: 'التحليلات الحية', href: '/admin/analytics' }],
    note: 'تحليلات داخلية مدمجة في اللوحة. لا يوجد مزود تحليلات خارجي غير Meta Pixel.',
  });

  return { providers, checkedAt: new Date().toISOString() };
}

export async function performIntegrationAction(
  adminId: string,
  input: { providerId: string; action: string },
): Promise<{ ok: boolean; error?: string }> {
  const providerId = String(input.providerId || '').trim();
  const action = String(input.action || '').trim();
  if (providerId !== 'meta-ads' || action !== 'meta:disconnect') {
    return { ok: false, error: 'هذا الإجراء غير متاح' };
  }
  await disconnectMeta(adminId);
  await logActivity({
    adminId,
    action: 'INTEGRATION_ACTION',
    resourceType: 'Integration',
    resourceId: providerId,
    summary: 'فصل ربط Meta من صفحة التكاملات',
    metadata: { providerId, action },
  });
  return { ok: true };
}
