import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { decryptSecret, encryptSecret } from '@/lib/secrets';
import { cairoDateOf, cairoDayStartUtc, resolveDateRange } from '@/lib/dates';
import {
  AD_PLATFORM_LABELS,
  CONNECTABLE_AD_PLATFORMS,
  type ConnectableAdPlatform,
} from '@/lib/finance-types';

export class AdPlatformError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type AdPlatformField = {
  key: 'accessToken' | 'refreshToken' | 'developerToken' | 'clientId' | 'clientSecret';
  label: string;
  hint?: string;
  required?: boolean;
};

export const AD_PLATFORM_CATALOG: Record<
  ConnectableAdPlatform,
  {
    name: string;
    accountLabel: string;
    accountPlaceholder: string;
    fields: AdPlatformField[];
    note: string;
  }
> = {
  GOOGLE: {
    name: 'Google Ads',
    accountLabel: 'Customer ID',
    accountPlaceholder: '123-456-7890',
    fields: [
      { key: 'developerToken', label: 'Developer Token', required: true },
      { key: 'accessToken', label: 'Access Token (اختياري مع Refresh Token)' },
      { key: 'refreshToken', label: 'Refresh Token' },
      { key: 'clientId', label: 'OAuth Client ID' },
      { key: 'clientSecret', label: 'OAuth Client Secret' },
    ],
    note: 'اتصال أصلي بـ Google Ads API. يجلب إنفاق الحملات اليومي مباشرة إلى المالية.',
  },
  TIKTOK: {
    name: 'TikTok Ads',
    accountLabel: 'Advertiser ID',
    accountPlaceholder: '1234567890',
    fields: [{ key: 'accessToken', label: 'Access Token', required: true }],
    note: 'اتصال أصلي بـ TikTok Business API. يجلب الإنفاق اليومي لكل حملة.',
  },
  SNAPCHAT: {
    name: 'Snapchat Ads',
    accountLabel: 'Ad Account ID',
    accountPlaceholder: 'a1b2c3d4-...',
    fields: [{ key: 'accessToken', label: 'Access Token', required: true }],
    note: 'اتصال أصلي بـ Snapchat Marketing API. يجلب الإنفاق اليومي للحساب الإعلاني.',
  },
};

type ConnectionRow = {
  id: string;
  platform: string;
  accountId: string;
  accountName: string | null;
  currency: string;
  accessTokenEnc: string | null;
  refreshTokenEnc: string | null;
  developerTokenEnc: string | null;
  clientIdEnc: string | null;
  clientSecretEnc: string | null;
  status: string;
  lastError: string | null;
  lastSyncAt: Date | null;
  lastSuccessAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AdPlatformConnectionView = {
  platform: ConnectableAdPlatform;
  name: string;
  accountId: string;
  accountName: string | null;
  currency: string;
  status: string;
  configured: boolean;
  connected: boolean;
  lastError: string | null;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  hasAccessToken: boolean;
  hasRefreshToken: boolean;
  hasDeveloperToken: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

function isConnectable(platform: string): platform is ConnectableAdPlatform {
  return (CONNECTABLE_AD_PLATFORMS as readonly string[]).includes(platform);
}

function toView(row: ConnectionRow | null, platform: ConnectableAdPlatform): AdPlatformConnectionView {
  const catalog = AD_PLATFORM_CATALOG[platform];
  if (!row) {
    return {
      platform,
      name: catalog.name,
      accountId: '',
      accountName: null,
      currency: 'EGP',
      status: 'DISCONNECTED',
      configured: false,
      connected: false,
      lastError: null,
      lastSyncAt: null,
      lastSuccessAt: null,
      hasAccessToken: false,
      hasRefreshToken: false,
      hasDeveloperToken: false,
      createdAt: null,
      updatedAt: null,
    };
  }
  const hasAccessToken = Boolean(row.accessTokenEnc);
  const hasRefreshToken = Boolean(row.refreshTokenEnc);
  return {
    platform,
    name: catalog.name,
    accountId: row.accountId,
    accountName: row.accountName,
    currency: row.currency,
    status: row.status,
    configured: row.status !== 'DISCONNECTED',
    connected: row.status === 'CONFIGURED' && (hasAccessToken || hasRefreshToken),
    lastError: row.lastError,
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    lastSuccessAt: row.lastSuccessAt ? row.lastSuccessAt.toISOString() : null,
    hasAccessToken,
    hasRefreshToken,
    hasDeveloperToken: Boolean(row.developerTokenEnc),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAdPlatformConnections(): Promise<AdPlatformConnectionView[]> {
  const rows = await prisma.adPlatformConnection.findMany();
  const byPlatform = new Map(rows.map((row) => [row.platform.toUpperCase(), row]));
  return CONNECTABLE_AD_PLATFORMS.map((platform) => toView(byPlatform.get(platform) || null, platform));
}

export type SaveAdPlatformInput = {
  platform: string;
  accountId: string;
  accountName?: string | null;
  currency?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  developerToken?: string | null;
  clientId?: string | null;
  clientSecret?: string | null;
  clearAccessToken?: boolean;
  clearRefreshToken?: boolean;
};

export async function saveAdPlatformConnection(
  adminId: string,
  input: SaveAdPlatformInput,
): Promise<AdPlatformConnectionView> {
  const platform = String(input.platform || '').trim().toUpperCase();
  if (!isConnectable(platform)) throw new AdPlatformError('منصة الإعلانات غير مدعومة');
  const accountId = String(input.accountId || '').trim();
  if (!accountId || accountId.length > 120) throw new AdPlatformError('معرّف الحساب الإعلاني مطلوب');
  const currency = String(input.currency || 'EGP').trim().toUpperCase().slice(0, 3) || 'EGP';
  if (!/^[A-Z]{3}$/.test(currency)) throw new AdPlatformError('العملة يجب أن تكون رمزًا من 3 أحرف مثل EGP');

  const existing = await prisma.adPlatformConnection.findUnique({ where: { platform } });
  const data: Prisma.AdPlatformConnectionUncheckedUpdateInput = {
    accountId,
    accountName: input.accountName ? String(input.accountName).slice(0, 160) : null,
    currency,
    connectedById: adminId,
  };

  function setSecret(
    value: string | null | undefined,
    clear: boolean | undefined,
    field: 'accessTokenEnc' | 'refreshTokenEnc' | 'developerTokenEnc' | 'clientIdEnc' | 'clientSecretEnc',
  ) {
    if (clear) data[field] = null;
    if (typeof value === 'string' && value.trim()) data[field] = encryptSecret(value.trim());
  }

  setSecret(input.accessToken, input.clearAccessToken, 'accessTokenEnc');
  setSecret(input.refreshToken, input.clearRefreshToken, 'refreshTokenEnc');
  setSecret(input.developerToken, false, 'developerTokenEnc');
  setSecret(input.clientId, false, 'clientIdEnc');
  setSecret(input.clientSecret, false, 'clientSecretEnc');

  const nextAccess = data.accessTokenEnc !== undefined ? Boolean(data.accessTokenEnc) : Boolean(existing?.accessTokenEnc);
  const nextRefresh = data.refreshTokenEnc !== undefined ? Boolean(data.refreshTokenEnc) : Boolean(existing?.refreshTokenEnc);
  const nextClientId = data.clientIdEnc !== undefined ? Boolean(data.clientIdEnc) : Boolean(existing?.clientIdEnc);
  const nextClientSecret = data.clientSecretEnc !== undefined ? Boolean(data.clientSecretEnc) : Boolean(existing?.clientSecretEnc);
  const hasToken = platform === 'GOOGLE' ? nextAccess || (nextRefresh && nextClientId && nextClientSecret) : nextAccess;
  if (!hasToken) {
    throw new AdPlatformError(
      platform === 'GOOGLE'
        ? 'أدخل Access Token أو Refresh Token مع Client ID وClient Secret'
        : 'أدخل Access Token الخاص بالمنصة',
    );
  }
  data.status = 'CONFIGURED';
  data.lastError = null;

  const saved = existing
    ? await prisma.adPlatformConnection.update({ where: { id: existing.id }, data })
    : await prisma.adPlatformConnection.create({
        data: {
          platform,
          accountId,
          accountName: input.accountName ? String(input.accountName).slice(0, 160) : null,
          currency,
          connectedById: adminId,
          accessTokenEnc: data.accessTokenEnc as string | null | undefined,
          refreshTokenEnc: data.refreshTokenEnc as string | null | undefined,
          developerTokenEnc: data.developerTokenEnc as string | null | undefined,
          clientIdEnc: data.clientIdEnc as string | null | undefined,
          clientSecretEnc: data.clientSecretEnc as string | null | undefined,
          status: 'CONFIGURED',
        },
      });

  await logActivity({
    adminId,
    action: existing ? 'AD_PLATFORM_UPDATED' : 'AD_PLATFORM_CONNECTED',
    resourceType: 'AdPlatformConnection',
    resourceId: saved.id,
    summary: `${existing ? 'تحديث' : 'ربط'} حساب ${AD_PLATFORM_LABELS[platform]} (${accountId})`,
    metadata: { platform, accountId, currency, hasAccessToken: nextAccess, hasRefreshToken: nextRefresh },
  });
  return toView(saved, platform);
}

export async function deleteAdPlatformConnection(adminId: string, platformInput: string): Promise<void> {
  const platform = String(platformInput || '').trim().toUpperCase();
  if (!isConnectable(platform)) throw new AdPlatformError('منصة الإعلانات غير مدعومة');
  const existing = await prisma.adPlatformConnection.findUnique({ where: { platform } });
  if (!existing) return;
  await prisma.adPlatformConnection.delete({ where: { id: existing.id } });
  await logActivity({
    adminId,
    action: 'AD_PLATFORM_DISCONNECTED',
    resourceType: 'AdPlatformConnection',
    resourceId: existing.id,
    summary: `فصل حساب ${AD_PLATFORM_LABELS[platform]}`,
    metadata: { platform },
  });
}

type NormalizedAdRow = {
  campaignId: string;
  campaignName: string;
  date: string;
  spend: string;
  currency: string;
  attributedRevenue: string;
  impressions: number;
  clicks: number;
};

function secretsFor(row: ConnectionRow) {
  const read = (value: string | null) => {
    if (!value) return '';
    try {
      return decryptSecret(value);
    } catch {
      throw new AdPlatformError('تعذّر قراءة بيانات الاعتماد المشفرة — أعد إدخال المفاتيح', 400);
    }
  };
  return {
    accessToken: read(row.accessTokenEnc),
    refreshToken: read(row.refreshTokenEnc),
    developerToken: read(row.developerTokenEnc),
    clientId: read(row.clientIdEnc),
    clientSecret: read(row.clientSecretEnc),
  };
}

async function fetchJson(url: string, init: RequestInit, label: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new AdPlatformError(`تعذّر الاتصال بـ ${label} — تحقق من الشبكة`, 502);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // keep null; error handling below uses status/text
  }
  if (!res.ok) {
    const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    const errObj = (obj.error && typeof obj.error === 'object' ? obj.error : obj) as Record<string, unknown>;
    const message =
      (typeof errObj.message === 'string' && errObj.message) ||
      (typeof obj.message === 'string' && obj.message) ||
      text.slice(0, 240) ||
      `HTTP ${res.status}`;
    throw new AdPlatformError(`${label}: ${message}`, 502);
  }
  if (json === null) throw new AdPlatformError(`${label}: رد غير صالح`, 502);
  return json;
}

async function googleRows(row: ConnectionRow, from: string, to: string): Promise<NormalizedAdRow[]> {
  const secrets = secretsFor(row);
  let accessToken = secrets.accessToken;
  if (!accessToken) {
    if (!secrets.refreshToken || !secrets.clientId || !secrets.clientSecret) {
      throw new AdPlatformError('بيانات OAuth لـ Google Ads غير مكتملة');
    }
    const tokenJson = (await fetchJson(
      'https://oauth2.googleapis.com/token',
      {
                method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: secrets.clientId,
          client_secret: secrets.clientSecret,
          refresh_token: secrets.refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
      },
      'Google OAuth',
    )) as { access_token?: string };
    if (!tokenJson.access_token) throw new AdPlatformError('Google OAuth لم يُرجع Access Token', 502);
    accessToken = tokenJson.access_token;
  }
  if (!secrets.developerToken) throw new AdPlatformError('Developer Token مطلوب لـ Google Ads');
  const customerId = row.accountId.replace(/[^0-9]/g, '');
  if (!customerId) throw new AdPlatformError('Customer ID الخاص بـ Google Ads غير صالح');
  const version = process.env.GOOGLE_ADS_API_VERSION || 'v18';
  const query = `SELECT customer.currency_code, campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}' AND campaign.status != 'REMOVED'`;
  const json = await fetchJson(
    `https://googleads.googleapis.com/${version}/customers/${customerId}/googleAds:searchStream`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'developer-token': secrets.developerToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    },
    'Google Ads API',
  );
  const chunks = Array.isArray(json) ? json : [json];
  const rows: NormalizedAdRow[] = [];
  for (const chunk of chunks) {
    const results = (chunk as { results?: unknown[] })?.results;
    if (!Array.isArray(results)) continue;
    for (const raw of results) {
      const r = raw as {
        customer?: { currencyCode?: string; currency_code?: string };
        campaign?: { id?: string; name?: string };
        segments?: { date?: string };
        metrics?: { costMicros?: string | number; cost_micros?: string | number; impressions?: string | number; clicks?: string | number; conversionsValue?: string | number; conversions_value?: string | number };
      };
      const date = String(r.segments?.date || '').slice(0, 10);
      const costMicros = Number(r.metrics?.costMicros ?? r.metrics?.cost_micros ?? 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(costMicros)) continue;
      rows.push({
        campaignId: String(r.campaign?.id || 'account'),
        campaignName: String(r.campaign?.name || 'Google Ads'),
        date,
        spend: (costMicros / 1_000_000).toFixed(2),
        currency: String(r.customer?.currencyCode || r.customer?.currency_code || row.currency || 'EGP').toUpperCase(),
        attributedRevenue: Number(r.metrics?.conversionsValue ?? r.metrics?.conversions_value ?? 0).toFixed(2),
        impressions: Math.max(0, Math.round(Number(r.metrics?.impressions || 0))),
        clicks: Math.max(0, Math.round(Number(r.metrics?.clicks || 0))),
      });
    }
  }
  return rows;
}

async function tiktokRows(row: ConnectionRow, from: string, to: string): Promise<NormalizedAdRow[]> {
  const secrets = secretsFor(row);
  if (!secrets.accessToken) throw new AdPlatformError('Access Token الخاص بـ TikTok Ads مطلوب');
  const params = new URLSearchParams({
    advertiser_id: row.accountId,
    report_type: 'BASIC',
    data_level: 'AUCTION_CAMPAIGN',
    dimensions: JSON.stringify(['campaign_id', 'stat_time_day']),
    metrics: JSON.stringify(['campaign_name', 'spend', 'impressions', 'clicks']),
    start_date: from,
    end_date: to,
    page: '1',
    page_size: '1000',
  });
  const json = (await fetchJson(
    `https://business-api.tiktok.com/open_api/v3.0/report/integrated/get/?${params.toString()}`,
    { headers: { 'Access-Token': secrets.accessToken } },
    'TikTok Ads API',
  )) as {
    code?: number;
    message?: string;
    data?: { list?: Array<{ dimensions?: Record<string, string>; metrics?: Record<string, string | number> }> };
  };
  if (typeof json.code === 'number' && json.code !== 0) {
    throw new AdPlatformError(`TikTok Ads API: ${json.message || `code ${json.code}`}`, 502);
  }
  const list = json.data?.list || [];
  const rows: NormalizedAdRow[] = [];
  for (const item of list) {
    const dims = item.dimensions || {};
    const metrics = item.metrics || {};
    const date = String(dims.stat_time_day || '').slice(0, 10);
    const spend = Number(metrics.spend || 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(spend)) continue;
    rows.push({
      campaignId: String(dims.campaign_id || 'account'),
      campaignName: String(metrics.campaign_name || dims.campaign_id || 'TikTok Ads'),
      date,
      spend: spend.toFixed(2),
      currency: row.currency || 'EGP',
      attributedRevenue: '0.00',
      impressions: Math.max(0, Math.round(Number(metrics.impressions || 0))),
      clicks: Math.max(0, Math.round(Number(metrics.clicks || 0))),
    });
  }
  return rows;
}

async function snapchatRows(row: ConnectionRow, from: string, to: string): Promise<NormalizedAdRow[]> {
  const secrets = secretsFor(row);
  if (!secrets.accessToken) throw new AdPlatformError('Access Token الخاص بـ Snapchat Ads مطلوب');
  const params = new URLSearchParams({
    granularity: 'DAY',
    start_time: `${from}T00:00:00.000Z`,
    end_time: `${to}T23:59:59.999Z`,
    fields: 'spend,impressions,clicks',
  });
  const json = (await fetchJson(
    `https://adsapi.snapchat.com/v1/adaccounts/${encodeURIComponent(row.accountId)}/stats?${params.toString()}`,
    { headers: { Authorization: `Bearer ${secrets.accessToken}` } },
    'Snapchat Ads API',
  )) as {
    request_status?: string;
    request_id?: string;
    total_stats?: Array<{
      timeseries?: Array<{ start_time?: string; stats?: Record<string, string | number> }>;
      total_stat?: { stats?: Record<string, string | number> };
      stats?: Record<string, string | number>;
    }>;
  };
  if (json.request_status && json.request_status !== 'SUCCESS') {
    throw new AdPlatformError(`Snapchat Ads API: ${json.request_status}`, 502);
  }
  const rows: NormalizedAdRow[] = [];
  for (const block of json.total_stats || []) {
    const series = Array.isArray(block.timeseries) && block.timeseries.length
      ? block.timeseries
      : [{ start_time: `${from}T00:00:00.000Z`, stats: block.total_stat?.stats || block.stats || {} }];
    for (const point of series) {
      const date = String(point.start_time || from).slice(0, 10);
      const stats = point.stats || {};
      const spend = Number(stats.spend || 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(spend)) continue;
      rows.push({
        campaignId: row.accountId,
        campaignName: `${AD_PLATFORM_CATALOG.SNAPCHAT.name} — ${row.accountId}`,
        date,
        spend: spend.toFixed(2),
        currency: row.currency || 'EGP',
        attributedRevenue: '0.00',
        impressions: Math.max(0, Math.round(Number(stats.impressions || 0))),
        clicks: Math.max(0, Math.round(Number(stats.clicks || 0))),
      });
    }
  }
  return rows;
}

async function fetchPlatformRows(
  platform: ConnectableAdPlatform,
  row: ConnectionRow,
  from: string,
  to: string,
): Promise<NormalizedAdRow[]> {
  if (platform === 'GOOGLE') return googleRows(row, from, to);
  if (platform === 'TIKTOK') return tiktokRows(row, from, to);
  return snapchatRows(row, from, to);
}

function expenseKey(platform: string, row: NormalizedAdRow): string {
  const hash = crypto
    .createHash('sha1')
    .update(`${row.campaignId}:${row.campaignName}`)
    .digest('hex')
    .slice(0, 14);
  return `adplatform:${platform}:${row.date}:${hash}`;
}

export async function syncAdPlatform(
  adminId: string,
  platformInput: string,
  rangeInput?: { from?: string; to?: string },
): Promise<{ rowsSynced: number; rowsUpdated: number; totalSpend: string; from: string; to: string }> {
  const platform = String(platformInput || '').trim().toUpperCase();
  if (!isConnectable(platform)) throw new AdPlatformError('منصة الإعلانات غير مدعومة');
  const row = await prisma.adPlatformConnection.findUnique({ where: { platform } });
  if (!row) throw new AdPlatformError('الحساب الإعلاني غير مربوط بعد', 400);

  const today = cairoDateOf(new Date());
  let from = rangeInput?.from || '';
  let to = rangeInput?.to || today;
  if (!from) {
    const start = new Date(`${to}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - 29);
    from = cairoDateOf(start);
  }
  try {
    const resolved = resolveDateRange({ period: 'custom', from, to });
    from = resolved.from;
    to = resolved.to;
  } catch {
    throw new AdPlatformError('نطاق التاريخ غير صالح');
  }

  try {
    const rows = await fetchPlatformRows(platform, row, from, to);
    let synced = 0;
    let updated = 0;
    let totalSpend = new Prisma.Decimal(0);
    for (const item of rows) {
      if (Number(item.spend) <= 0) continue;
      const key = expenseKey(platform, item);
      const existing = await prisma.adExpense.findUnique({ where: { idempotencyKey: key } });
      const dayStart = cairoDayStartUtc(item.date);
      const amount = new Prisma.Decimal(item.spend);
      const attributed = new Prisma.Decimal(item.attributedRevenue || '0');
      const payload = {
        platform,
        campaignName: item.campaignName.slice(0, 180),
        date: dayStart,
        amount,
        attributedRevenue: attributed,
        currency: item.currency,
        paymentStatus: 'PAID',
        paidAt: dayStart,
        notes: `مزامنة تلقائية — ظهورات ${item.impressions} · نقرات ${item.clicks}`,
        reference: item.campaignId.slice(0, 120),
      };
      if (existing) {
        if (existing.voidedAt) continue;
        await prisma.adExpense.update({ where: { id: existing.id }, data: payload });
        updated += 1;
      } else {
        await prisma.adExpense.create({ data: { ...payload, idempotencyKey: key, createdById: adminId } });
        synced += 1;
      }
      totalSpend = totalSpend.add(amount);
    }
    await prisma.adPlatformConnection.update({
      where: { id: row.id },
      data: { status: 'CONFIGURED', lastError: null, lastSyncAt: new Date(), lastSuccessAt: new Date() },
    });
    await logActivity({
      adminId,
      action: 'AD_PLATFORM_SYNCED',
      resourceType: 'AdPlatformConnection',
      resourceId: row.id,
      summary: `مزامنة ${AD_PLATFORM_LABELS[platform]} (${from} → ${to})`,
      metadata: { platform, rowsSynced: synced, rowsUpdated: updated, totalSpend: totalSpend.toFixed(2) },
    });
    return { rowsSynced: synced, rowsUpdated: updated, totalSpend: totalSpend.toFixed(2), from, to };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'فشلت المزامنة';
    await prisma.adPlatformConnection
      .update({ where: { id: row.id }, data: { status: 'ERROR', lastError: message.slice(0, 1000), lastSyncAt: new Date() } })
      .catch(() => undefined);
    if (error instanceof AdPlatformError) throw error;
    throw new AdPlatformError(message, 502);
  }
}

export async function testAdPlatformConnection(platformInput: string): Promise<{ ok: true; campaigns: number; note: string }> {
  const platform = String(platformInput || '').trim().toUpperCase();
  if (!isConnectable(platform)) throw new AdPlatformError('منصة الإعلانات غير مدعومة');
  const row = await prisma.adPlatformConnection.findUnique({ where: { platform } });
  if (!row) throw new AdPlatformError('الحساب الإعلاني غير مربوط بعد', 400);
  const today = cairoDateOf(new Date());
  const rows = await fetchPlatformRows(platform, row, today, today);
  return { ok: true, campaigns: rows.length, note: rows.length ? `تم الاتصال بنجاح — ${rows.length} صف اليوم` : 'تم الاتصال بنجاح — لا توجد بيانات اليوم' };
}
