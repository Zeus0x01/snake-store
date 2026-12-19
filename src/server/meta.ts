import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { cairoDayStartUtc, resolveDateRange, type DateRange } from '@/lib/dates';
import { dec, moneyText, ratio, roundMoney } from '@/lib/decimal';
import { decryptSecret, encryptSecret, secretStorageConfigured } from '@/lib/secrets';
import { getSetting, setSetting, DEFAULT_META } from '@/server/settings';
import {
  MetaApiError,
  exchangeMetaOAuthCode,
  fetchMetaAdAccounts,
  insightActionValue,
  metaEnv,
  metaErrorSummary,
  metaGraphPaged,
  metaOAuthConfigured,
  type FetchLike,
  type MetaAdRow,
  type MetaAdSetRow,
  type MetaCampaignRow,
  type MetaInsightApiRow,
} from '@/server/meta-api';

export class MetaServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type StoredAccount = {
  id: string;
  accountId: string;
  name: string;
  currency: string;
  timezoneName: string;
  status: number | null;
};

function accountList(value: Prisma.JsonValue | null | undefined): StoredAccount[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row) => row && typeof row === 'object')
    .map((row) => {
      const obj = row as Record<string, unknown>;
      return {
        id: String(obj.id || ''),
        accountId: String(obj.accountId || ''),
        name: String(obj.name || ''),
        currency: String(obj.currency || 'EGP').toUpperCase(),
        timezoneName: String(obj.timezoneName || ''),
        status: typeof obj.status === 'number' ? obj.status : null,
      };
    })
    .filter((row) => row.id);
}

function normalizeAccountId(id: string): string {
  return id.startsWith('act_') ? id : `act_${id}`;
}

function safeDec(value: unknown): Prisma.Decimal {
  if (value === null || value === undefined || value === '') return dec(0);
  try {
    const parsed = dec(String(value));
    return parsed.isFinite() ? parsed : dec(0);
  } catch {
    return dec(0);
  }
}

function safeInt(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function safeDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseMetaBudgetMajor(value: unknown): Prisma.Decimal | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    // Marketing API budgets are expressed in the account currency's minor units.
    const parsed = dec(String(value));
    return parsed.isFinite() ? roundMoney(parsed.div(100)) : null;
  } catch {
    return null;
  }
}

const budgetMajor = parseMetaBudgetMajor;

function decimalMetric(value: unknown, places: number): Prisma.Decimal | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    const parsed = dec(String(value));
    return parsed.isFinite() ? parsed.toDecimalPlaces(places, Prisma.Decimal.ROUND_HALF_UP) : null;
  } catch {
    return null;
  }
}

export async function getMetaConnectionRow() {
  return prisma.metaConnection.findUnique({ where: { id: 'primary' } });
}

export async function getMetaPixelId(): Promise<string> {
  const meta = await getSetting<typeof DEFAULT_META>('meta');
  const value = String(meta.pixelId || '').trim();
  return /^\d{5,25}$/.test(value) ? value : '';
}

function sanitizeConnection(row: Awaited<ReturnType<typeof getMetaConnectionRow>>) {
  if (!row) {
    return {
      status: 'DISCONNECTED',
      adAccountId: null as string | null,
      adAccountName: null as string | null,
      adAccountCurrency: null as string | null,
      tokenExpiresAt: null as Date | null,
      connectedAt: null as Date | null,
      lastSyncAt: null as Date | null,
      lastError: null as string | null,
      hasAccessToken: false,
      hasCapiToken: false,
      availableAccounts: [] as StoredAccount[],
    };
  }
  let hasAccessToken = Boolean(row.accessTokenEnc);
  if (hasAccessToken) {
    try {
      decryptSecret(row.accessTokenEnc!);
    } catch {
      hasAccessToken = false;
    }
  }
  let hasCapiToken = Boolean(row.capiTokenEnc);
  if (hasCapiToken) {
    try {
      decryptSecret(row.capiTokenEnc!);
    } catch {
      hasCapiToken = false;
    }
  }
  return {
    status: row.status,
    adAccountId: row.adAccountId,
    adAccountName: row.adAccountName,
    adAccountCurrency: row.adAccountCurrency,
    tokenExpiresAt: row.tokenExpiresAt,
    connectedAt: row.connectedAt,
    lastSyncAt: row.lastSyncAt,
    lastError: row.lastError,
    hasAccessToken,
    hasCapiToken,
    availableAccounts: accountList(row.availableAccounts),
  };
}

export async function getMetaConfigStatus() {
  const env = metaEnv();
  const missing: string[] = [];
  if (!env.appId) missing.push('META_APP_ID');
  if (!env.appSecret) missing.push('META_APP_SECRET');
  if (!secretStorageConfigured()) missing.push('META_ENCRYPTION_KEY');
  return {
    oauthConfigured: metaOAuthConfigured(),
    appIdPresent: Boolean(env.appId),
    appSecretPresent: Boolean(env.appSecret),
    encryptionConfigured: secretStorageConfigured(),
    capiEnvConfigured: Boolean(env.capiEnvToken),
    redirectUri: env.redirectUri,
    graphVersion: env.graphVersion,
    missing,
  };
}

export async function getMetaStatus() {
  const [row, pixelId] = await Promise.all([getMetaConnectionRow(), getMetaPixelId()]);
  return {
    connection: sanitizeConnection(row),
    pixelId,
    config: await getMetaConfigStatus(),
  };
}

export async function storeMetaOAuthResult(input: {
  adminId: string;
  code: string;
  fetchImpl?: FetchLike;
}) {
  const exchanged = await exchangeMetaOAuthCode(input.code, input.fetchImpl);
  const accounts = await fetchMetaAdAccounts(exchanged.accessToken, input.fetchImpl);
  const enc = encryptSecret(exchanged.accessToken);
  const now = new Date();
  const expiresAt = exchanged.expiresIn ? new Date(now.getTime() + exchanged.expiresIn * 1000) : null;
  const existing = await getMetaConnectionRow();
  let selected = existing?.adAccountId ? accounts.find((a) => a.id === existing.adAccountId) : undefined;
  if (!selected && accounts.length === 1) selected = accounts[0];
  const updated = await prisma.metaConnection.upsert({
    where: { id: 'primary' },
    create: {
      id: 'primary',
      accessTokenEnc: enc,
      tokenExpiresAt: expiresAt,
      scopes: exchanged.scopes,
      adAccountId: selected?.id ?? null,
      adAccountName: selected?.name ?? null,
      adAccountCurrency: selected?.currency ?? null,
      availableAccounts: accounts as unknown as Prisma.InputJsonValue,
      status: 'CONNECTED',
      lastError: null,
      connectedById: input.adminId,
      connectedAt: now,
      lastTokenRefreshAt: now,
    },
    update: {
      accessTokenEnc: enc,
      tokenExpiresAt: expiresAt,
      scopes: exchanged.scopes,
      adAccountId: selected?.id ?? null,
      adAccountName: selected?.name ?? null,
      adAccountCurrency: selected?.currency ?? null,
      availableAccounts: accounts as unknown as Prisma.InputJsonValue,
      status: 'CONNECTED',
      lastError: null,
      connectedById: input.adminId,
      connectedAt: now,
      lastTokenRefreshAt: now,
    },
  });
  await logActivity({
    adminId: input.adminId,
    action: 'META_CONNECTED',
    resourceType: 'MetaConnection',
    resourceId: 'primary',
    summary: `تم ربط حساب Meta (${accounts.length} حساب إعلاني متاح)`,
    metadata: { accounts: accounts.length, selectedAccount: selected?.id ?? null },
  });
  return sanitizeConnection(updated);
}

export function isMetaTokenExpired(
  input: { status?: string | null; tokenExpiresAt?: Date | null },
  now = new Date(),
): boolean {
  return input.status === 'EXPIRED' || Boolean(input.tokenExpiresAt && input.tokenExpiresAt.getTime() <= now.getTime());
}

export async function selectMetaAdAccount(adminId: string, accountIdInput: string, fetchImpl?: FetchLike) {
  const id = normalizeAccountId(String(accountIdInput || '').trim());
  if (!id || id === 'act_') throw new MetaServiceError('يرجى اختيار حساب إعلاني');
  const row = await getMetaConnectionRow();
  if (!row || !row.accessTokenEnc) throw new MetaServiceError('حساب Meta غير مربوط', 409);
  if (isMetaTokenExpired(row)) {
    throw new MetaServiceError('انتهت صلاحية ربط Meta — يرجى إعادة الربط', 401);
  }
  let accounts = accountList(row.availableAccounts);
  let selected = accounts.find((a) => a.id === id || a.accountId === id.replace(/^act_/, ''));
  if (!selected) {
    let token: string;
    try {
      token = decryptSecret(row.accessTokenEnc);
    } catch {
      throw new MetaServiceError('تعذر فك تشفير رمز Meta', 500);
    }
    accounts = await fetchMetaAdAccounts(token, fetchImpl);
    selected = accounts.find((a) => a.id === id || a.accountId === id.replace(/^act_/, ''));
    if (!selected) throw new MetaServiceError('الحساب الإعلاني غير متاح لهذا الربط', 404);
  }
  const updated = await prisma.metaConnection.update({
    where: { id: 'primary' },
    data: {
      adAccountId: selected.id,
      adAccountName: selected.name,
      adAccountCurrency: selected.currency,
      availableAccounts: accounts as unknown as Prisma.InputJsonValue,
      status: 'CONNECTED',
      lastError: null,
    },
  });
  await logActivity({
    adminId,
    action: 'META_ACCOUNT_SELECTED',
    resourceType: 'MetaConnection',
    resourceId: 'primary',
    summary: `اختيار الحساب الإعلاني: ${selected.name}`,
    metadata: { adAccountId: selected.id, currency: selected.currency },
  });
  return sanitizeConnection(updated);
}

export async function updateMetaIntegrationSettings(
  adminId: string,
  input: { pixelId?: unknown; capiAccessToken?: unknown; clearCapiToken?: unknown },
) {
  const pixelRaw = input.pixelId === undefined ? undefined : String(input.pixelId ?? '').trim();
  if (pixelRaw !== undefined && pixelRaw && !/^\d{5,25}$/.test(pixelRaw)) {
    throw new MetaServiceError('معرف Meta Pixel يجب أن يكون رقمًا من 5 إلى 25 خانة');
  }
  const capiRaw = input.capiAccessToken === undefined ? undefined : String(input.capiAccessToken ?? '').trim();
  if (capiRaw !== undefined && capiRaw.length > 1000) throw new MetaServiceError('رمز CAPI طويل جدًا');
  const clearCapi = Boolean(input.clearCapiToken);
  const row = await getMetaConnectionRow();
  const tokenUpdate: { capiTokenEnc?: string | null } = {};
  if (capiRaw) {
    if (!secretStorageConfigured()) throw new MetaServiceError('مفتاح تشفير الأسرار غير مهيأ على الخادم', 500);
    tokenUpdate.capiTokenEnc = encryptSecret(capiRaw);
  } else if (clearCapi) {
    tokenUpdate.capiTokenEnc = null;
  }
  if (Object.keys(tokenUpdate).length > 0) {
    if (row) await prisma.metaConnection.update({ where: { id: 'primary' }, data: tokenUpdate });
    else await prisma.metaConnection.create({ data: { id: 'primary', ...tokenUpdate } });
  }
  if (pixelRaw !== undefined) await setSetting('meta', { pixelId: pixelRaw }, adminId);
  await logActivity({
    adminId,
    action: 'META_SETTINGS_UPDATED',
    resourceType: 'MetaConnection',
    resourceId: 'primary',
    summary: 'تحديث إعدادات Meta Pixel وConversions API',
    metadata: {
      pixelChanged: pixelRaw !== undefined,
      capiTokenUpdated: Boolean(capiRaw),
      capiTokenCleared: clearCapi,
    },
  });
  return getMetaStatus();
}

export async function disconnectMeta(adminId: string) {
  const row = await getMetaConnectionRow();
  if (!row) return getMetaStatus();
  await prisma.metaConnection.update({
    where: { id: 'primary' },
    data: {
      accessTokenEnc: null,
      tokenExpiresAt: null,
      scopes: null,
      adAccountId: null,
      adAccountName: null,
      adAccountCurrency: null,
      availableAccounts: Prisma.DbNull,
      status: 'DISCONNECTED',
      lastError: null,
    },
  });
  await logActivity({
    adminId,
    action: 'META_DISCONNECTED',
    resourceType: 'MetaConnection',
    resourceId: 'primary',
    summary: 'تم فصل ربط Meta وحذف رمز الوصول المخزن',
    metadata: {},
  });
  return getMetaStatus();
}

function validateSyncRange(fromInput: string, toInput: string): DateRange {
  const from = String(fromInput || '').trim();
  const to = String(toInput || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new MetaServiceError('نطاق تاريخ المزامنة غير صالح');
  }
  let range: DateRange;
  try {
    range = resolveDateRange({ period: 'custom', from, to });
  } catch {
    throw new MetaServiceError('نطاق تاريخ المزامنة غير صالح');
  }
  const days = Math.round((cairoDayStartUtc(to).getTime() - cairoDayStartUtc(from).getTime()) / 86_400_000) + 1;
  if (days > 92) throw new MetaServiceError('الحد الأقصى لمزامنة Meta هو 92 يومًا في المرة');
  return range;
}

export function parseInsightRow(row: MetaInsightApiRow, level: 'CAMPAIGN' | 'ADSET' | 'AD', fallbackCurrency: string) {
  const date = String(row.date_start || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const objectId =
    level === 'CAMPAIGN' ? row.campaign_id : level === 'ADSET' ? row.adset_id : row.ad_id;
  if (!objectId) return null;
  const objectName =
    (level === 'CAMPAIGN' ? row.campaign_name : level === 'ADSET' ? row.adset_name : row.ad_name) ||
    objectId;
  const spend = roundMoney(safeDec(row.spend));
  const purchaseValueRaw = insightActionValue(row.action_values, ['omni_purchase', 'purchase']);
  const purchaseValue = roundMoney(safeDec(purchaseValueRaw));
  const purchaseCountRaw = insightActionValue(row.actions, ['omni_purchase', 'purchase']);
  const purchaseCountNumber = Number(purchaseCountRaw || 0);
  const purchases = Number.isFinite(purchaseCountNumber) ? Math.max(0, Math.round(purchaseCountNumber)) : 0;
  const currency = String(row.account_currency || fallbackCurrency || 'EGP').toUpperCase();
  return {
    accountId: normalizeAccountId(String(row.account_id || '')),
    level,
    objectId,
    objectName,
    campaignId: row.campaign_id || null,
    adSetId: row.adset_id || null,
    adId: row.ad_id || null,
    date,
    currency,
    spend,
    impressions: safeInt(row.impressions),
    reach: safeInt(row.reach),
    frequency: decimalMetric(row.frequency, 4),
    clicks: safeInt(row.clicks),
    linkClicks: safeInt(row.inline_link_clicks),
    ctr: decimalMetric(row.ctr, 6),
    cpc: decimalMetric(row.cpc, 4),
    cpm: decimalMetric(row.cpm, 4),
    purchases,
    purchaseValue,
    metaRoas: ratio(purchaseValue, spend, 4),
  };
}

export async function syncMetaConnection(input: {
  trigger: 'MANUAL' | 'CRON';
  from: string;
  to: string;
  adminId?: string | null;
  fetchImpl?: FetchLike;
  retryDelayMs?: number;
}) {
  const range = validateSyncRange(input.from, input.to);
  const run = await prisma.metaSyncRun.create({
    data: {
      trigger: input.trigger,
      status: 'RUNNING',
      dateFrom: range.from,
      dateTo: range.to,
      startedAt: new Date(),
    },
  });
  const connection = await getMetaConnectionRow();
  let token: string | null = null;
  let accountId = connection?.adAccountId ? normalizeAccountId(connection.adAccountId) : null;

  try {
    if (!connection || !connection.accessTokenEnc) throw new MetaServiceError('حساب Meta غير مربوط', 409);
    if (isMetaTokenExpired(connection)) {
      await prisma.metaConnection.update({
        where: { id: 'primary' },
        data: { status: 'EXPIRED', lastError: 'انتهت صلاحية رمز الوصول؛ يرجى إعادة الربط' },
      });
      throw new MetaServiceError('انتهت صلاحية ربط Meta', 401);
    }
    try {
      token = decryptSecret(connection.accessTokenEnc);
    } catch {
      throw new MetaServiceError('تعذر فك تشفير رمز Meta على الخادم', 500);
    }
    if (!accountId) throw new MetaServiceError('يرجى اختيار حساب إعلاني أولًا', 400);
    const fallbackCurrency = connection.adAccountCurrency || 'EGP';
    const now = new Date();
    let pagesFetched = 0;
    let rowsSynced = 0;
    let campaigns: MetaCampaignRow[] = [];
    let adsets: MetaAdSetRow[] = [];
    let ads: MetaAdRow[] = [];
    let insightRowsTotal = 0;
    const fetchOpts = { fetchImpl: input.fetchImpl, retryDelayMs: input.retryDelayMs };

    const campaignPage = await metaGraphPaged<MetaCampaignRow>(
      `${accountId}/campaigns`,
      { fields: 'id,name,status,objective,daily_budget,lifetime_budget,start_time,stop_time', limit: '200' },
      token,
      fetchOpts,
    );
    campaigns = campaignPage.rows;
    pagesFetched += campaignPage.pages;
    const adsetPage = await metaGraphPaged<MetaAdSetRow>(
      `${accountId}/adsets`,
      { fields: 'id,name,campaign_id,status,daily_budget,lifetime_budget,start_time,stop_time', limit: '200' },
      token,
      fetchOpts,
    );
    adsets = adsetPage.rows;
    pagesFetched += adsetPage.pages;
    const adPage = await metaGraphPaged<MetaAdRow>(
      `${accountId}/ads`,
      { fields: 'id,name,adset_id,campaign_id,status', limit: '200' },
      token,
      fetchOpts,
    );
    ads = adPage.rows;
    pagesFetched += adPage.pages;

    for (const row of campaigns) {
      if (!row.id) continue;
      const data = {
        accountId,
        metaId: row.id,
        name: row.name || row.id,
        status: row.status || null,
        objective: row.objective || null,
        dailyBudget: budgetMajor(row.daily_budget),
        lifetimeBudget: budgetMajor(row.lifetime_budget),
        currency: String(row.currency || fallbackCurrency).toUpperCase(),
        startTime: safeDate(row.start_time),
        stopTime: safeDate(row.stop_time),
        syncedAt: now,
      };
      await prisma.metaCampaign.upsert({
        where: { accountId_metaId: { accountId, metaId: row.id } },
        create: data,
        update: data,
      });
      rowsSynced += 1;
    }
    for (const row of adsets) {
      if (!row.id) continue;
      const data = {
        accountId,
        metaId: row.id,
        campaignId: row.campaign_id || '',
        name: row.name || row.id,
        status: row.status || null,
        dailyBudget: budgetMajor(row.daily_budget),
        lifetimeBudget: budgetMajor(row.lifetime_budget),
        currency: String(row.currency || fallbackCurrency).toUpperCase(),
        startTime: safeDate(row.start_time),
        stopTime: safeDate(row.stop_time),
        syncedAt: now,
      };
      await prisma.metaAdSet.upsert({
        where: { accountId_metaId: { accountId, metaId: row.id } },
        create: data,
        update: data,
      });
      rowsSynced += 1;
    }
    for (const row of ads) {
      if (!row.id) continue;
      const data = {
        accountId,
        metaId: row.id,
        adSetId: row.adset_id || '',
        campaignId: row.campaign_id || '',
        name: row.name || row.id,
        status: row.status || null,
        syncedAt: now,
      };
      await prisma.metaAd.upsert({
        where: { accountId_metaId: { accountId, metaId: row.id } },
        create: data,
        update: data,
      });
      rowsSynced += 1;
    }

    const levels: Array<{ stored: 'CAMPAIGN' | 'ADSET' | 'AD'; api: string }> = [
      { stored: 'CAMPAIGN', api: 'campaign' },
      { stored: 'ADSET', api: 'adset' },
      { stored: 'AD', api: 'ad' },
    ];
    for (const level of levels) {
      const page = await metaGraphPaged<MetaInsightApiRow>(
        `${accountId}/insights`,
        {
          level: level.api,
          time_increment: '1',
          time_range: JSON.stringify({ since: range.from, until: range.to }),
          fields:
            'account_id,account_currency,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,date_start,date_stop,spend,impressions,reach,frequency,clicks,inline_link_clicks,ctr,cpc,cpm,actions,action_values',
          limit: '500',
        },
        token,
        fetchOpts,
      );
      pagesFetched += page.pages;
      for (const apiRow of page.rows) {
        const parsed = parseInsightRow(apiRow, level.stored, fallbackCurrency);
        if (!parsed) continue;
        if (parsed.date < range.from || parsed.date > range.to) continue;
        const rowCurrency = parsed.currency || fallbackCurrency;
        const data = {
          accountId,
          level: parsed.level,
          objectId: parsed.objectId,
          objectName: parsed.objectName,
          campaignId: parsed.campaignId,
          adSetId: parsed.adSetId,
          adId: parsed.adId,
          date: parsed.date,
          currency: rowCurrency,
          spend: parsed.spend,
          impressions: parsed.impressions,
          reach: parsed.reach,
          frequency: parsed.frequency,
          clicks: parsed.clicks,
          linkClicks: parsed.linkClicks,
          ctr: parsed.ctr,
          cpc: parsed.cpc,
          cpm: parsed.cpm,
          purchases: parsed.purchases,
          purchaseValue: parsed.purchaseValue,
          metaRoas: parsed.metaRoas,
          syncedAt: now,
        };
        await prisma.metaInsightDaily.upsert({
          where: {
            accountId_level_objectId_date: {
              accountId,
              level: parsed.level,
              objectId: parsed.objectId,
              date: parsed.date,
            },
          },
          create: data,
          update: data,
        });
        insightRowsTotal += 1;
        rowsSynced += 1;
      }
    }

    const finishedAt = new Date();
    const [updatedRun] = await prisma.$transaction([
      prisma.metaSyncRun.update({
        where: { id: run.id },
        data: { status: 'SUCCESS', finishedAt, rowsSynced, pagesFetched, error: null },
      }),
      prisma.metaConnection.update({
        where: { id: 'primary' },
        data: { status: 'CONNECTED', lastSyncAt: finishedAt, lastError: null },
      }),
    ]);
    await logActivity({
      adminId: input.adminId || null,
      action: 'META_SYNC_SUCCESS',
      resourceType: 'MetaConnection',
      resourceId: 'primary',
      summary: `مزامنة Meta ناجحة (${range.from} → ${range.to})`,
      metadata: { trigger: input.trigger, rowsSynced, pagesFetched, insightRows: insightRowsTotal },
    });
    return { ok: true as const, run: updatedRun, rowsSynced, pagesFetched, insightRows: insightRowsTotal };
  } catch (error) {
    const summary = metaErrorSummary(error);
    const isExpired = error instanceof MetaApiError && error.code === 190;
    const finishedAt = new Date();
    const [updatedRun] = await prisma.$transaction([
      prisma.metaSyncRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', finishedAt, rowsSynced: 0, pagesFetched: 0, error: summary.message },
      }),
      ...(connection
        ? [
            prisma.metaConnection.update({
              where: { id: 'primary' },
              data: {
                lastError: summary.message,
                ...(isExpired || connection.status === 'EXPIRED' ? { status: 'EXPIRED' } : {}),
              },
            }),
          ]
        : []),
    ]);
    await logActivity({
      adminId: input.adminId || null,
      action: 'META_SYNC_FAILED',
      resourceType: 'MetaConnection',
      resourceId: 'primary',
      summary: `فشل مزامنة Meta (${range.from} → ${range.to})`,
      metadata: { trigger: input.trigger, code: summary.code, error: summary.message },
    });
    return { ok: false as const, error: summary.message, code: summary.code, run: updatedRun };
  }
}

type InsightAgg = {
  spend: Prisma.Decimal;
  purchaseValue: Prisma.Decimal;
  purchases: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  currency: string;
  objectName: string;
};

function emptyAgg(name: string, currency: string): InsightAgg {
  return {
    spend: dec(0),
    purchaseValue: dec(0),
    purchases: 0,
    impressions: 0,
    reach: 0,
    clicks: 0,
    linkClicks: 0,
    currency,
    objectName: name,
  };
}

function addInsight(agg: InsightAgg, row: { spend: Prisma.Decimal; purchaseValue: Prisma.Decimal; purchases: number; impressions: number; reach: number; clicks: number; linkClicks: number; currency: string | null; objectName: string }) {
  agg.spend = agg.spend.add(row.spend);
  agg.purchaseValue = agg.purchaseValue.add(row.purchaseValue);
  agg.purchases += row.purchases;
  agg.impressions += row.impressions;
  agg.reach += row.reach;
  agg.clicks += row.clicks;
  agg.linkClicks += row.linkClicks;
  if (row.currency) agg.currency = row.currency.toUpperCase();
  if (row.objectName) agg.objectName = row.objectName;
}

function aggMetrics(agg: InsightAgg) {
  return {
    spend: moneyText(agg.spend),
    purchaseValue: moneyText(agg.purchaseValue),
    purchases: agg.purchases,
    impressions: agg.impressions,
    reach: agg.reach,
    clicks: agg.clicks,
    linkClicks: agg.linkClicks,
    ctr: ratio(agg.linkClicks * 100, agg.impressions, 2)?.toFixed(2) ?? null,
    cpc: ratio(agg.spend, agg.linkClicks, 4)?.toFixed(4) ?? null,
    cpm: ratio(agg.spend.times(1000), agg.impressions, 4)?.toFixed(4) ?? null,
    frequency: ratio(agg.impressions, agg.reach, 4)?.toFixed(4) ?? null,
    metaRoas: ratio(agg.purchaseValue, agg.spend, 4)?.toFixed(4) ?? null,
    metaCostPerPurchase: ratio(agg.spend, agg.purchases, 2)?.toFixed(2) ?? null,
    currency: agg.currency,
  };
}

type TrackedAgg = {
  trackedOrders: number;
  trackedRevenue: Prisma.Decimal;
  confirmedOrders: number;
  deliveredOrders: number;
  collectedRevenue: Prisma.Decimal;
};

function emptyTracked(): TrackedAgg {
  return {
    trackedOrders: 0,
    trackedRevenue: dec(0),
    confirmedOrders: 0,
    deliveredOrders: 0,
    collectedRevenue: dec(0),
  };
}

function trackedMetrics(agg: TrackedAgg) {
  return {
    trackedOrders: agg.trackedOrders,
    trackedRevenue: moneyText(agg.trackedRevenue),
    confirmedOrders: agg.confirmedOrders,
    deliveredOrders: agg.deliveredOrders,
    collectedRevenue: moneyText(agg.collectedRevenue),
  };
}

function addTracked(agg: TrackedAgg, order: { total: number; status: string; paymentStatus: string; collectedAt: Date | null }) {
  agg.trackedOrders += 1;
  agg.trackedRevenue = agg.trackedRevenue.add(order.total);
  if (['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status)) {
    agg.confirmedOrders += 1;
  }
  if (order.status === 'DELIVERED') agg.deliveredOrders += 1;
  if (order.collectedAt && ['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
    agg.collectedRevenue = agg.collectedRevenue.add(order.total);
  }
}

function isTrackedOrder(order: { utmSource?: string | null; fbclid?: string | null; fbc?: string | null }) {
  const source = String(order.utmSource || '').trim().toLowerCase();
  return Boolean(order.fbclid || order.fbc || ['facebook', 'meta', 'fb', 'instagram', 'ig'].includes(source));
}

export async function getMetaDashboard(range: DateRange) {
  const [connectionRow, pixelId, config, syncRuns, financeMeta, conversionEvents] = await Promise.all([
    getMetaConnectionRow(),
    getMetaPixelId(),
    getMetaConfigStatus(),
    prisma.metaSyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 8 }),
    getSetting<typeof DEFAULT_META>('meta'),
    prisma.metaConversionEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        id: true,
        eventId: true,
        orderId: true,
        eventName: true,
        status: true,
        attempts: true,
        lastError: true,
        eventTime: true,
        sentAt: true,
        createdAt: true,
      },
    }),
  ]);
  void financeMeta;
  const connection = sanitizeConnection(connectionRow);
  const lastSuccess = syncRuns.find((run) => run.status === 'SUCCESS') || null;
  const base = {
    connection,
    accounts: connection.availableAccounts,
    pixelId,
    config,
    lastSync: lastSuccess
      ? {
          id: lastSuccess.id,
          trigger: lastSuccess.trigger,
          dateFrom: lastSuccess.dateFrom,
          dateTo: lastSuccess.dateTo,
          startedAt: lastSuccess.startedAt,
          finishedAt: lastSuccess.finishedAt,
          rowsSynced: lastSuccess.rowsSynced,
          pagesFetched: lastSuccess.pagesFetched,
        }
      : null,
    syncRuns: syncRuns.map((run) => ({
      id: run.id,
      trigger: run.trigger,
      status: run.status,
      dateFrom: run.dateFrom,
      dateTo: run.dateTo,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      rowsSynced: run.rowsSynced,
      pagesFetched: run.pagesFetched,
      error: run.error,
    })),
    conversionEvents,
    range: { period: range.period, from: range.from, to: range.to, label: range.label },
  };

  const accountId = connectionRow?.adAccountId ? normalizeAccountId(connectionRow.adAccountId) : null;
  if (!accountId) {
    return {
      ...base,
      account: null,
      currency: connection.adAccountCurrency || 'EGP',
      summary: null,
      campaigns: [],
      adsets: [],
      ads: [],
      historyNote: null,
    };
  }

  const [insights, campaignsDb, adsetsDb, adsDb, orders] = await Promise.all([
    prisma.metaInsightDaily.findMany({
      where: { accountId, date: { gte: range.from, lte: range.to } },
      orderBy: { date: 'asc' },
    }),
    prisma.metaCampaign.findMany({ where: { accountId } }),
    prisma.metaAdSet.findMany({ where: { accountId } }),
    prisma.metaAd.findMany({ where: { accountId } }),
    prisma.order.findMany({
      where: {
        createdAt: { gte: range.start, lt: range.endExclusive },
        status: { notIn: ['CANCELLED', 'RETURNED', 'REFUNDED'] },
      },
      select: {
        id: true,
        total: true,
        status: true,
        paymentStatus: true,
        collectedAt: true,
        utmSource: true,
        utmCampaign: true,
        utmContent: true,
        fbclid: true,
        fbc: true,
      },
    }),
  ]);

  const campaignAggs = new Map<string, InsightAgg>();
  const adsetAggs = new Map<string, InsightAgg>();
  const adAggs = new Map<string, InsightAgg>();
  const fallbackCurrency = connection.adAccountCurrency || 'EGP';
  let totalCurrency = fallbackCurrency;
  for (const row of insights) {
    totalCurrency = row.currency || totalCurrency;
    const target =
      row.level === 'CAMPAIGN' ? campaignAggs : row.level === 'ADSET' ? adsetAggs : row.level === 'AD' ? adAggs : null;
    if (!target) continue;
    const agg = target.get(row.objectId) || emptyAgg(row.objectName, row.currency || fallbackCurrency);
    addInsight(agg, row);
    target.set(row.objectId, agg);
  }

  const campaignLookup = new Map<string, string>();
  for (const campaign of campaignsDb) {
    campaignLookup.set(campaign.metaId.toLowerCase(), campaign.metaId);
    campaignLookup.set(campaign.name.trim().toLowerCase(), campaign.metaId);
  }
  const campaignTracked = new Map<string, TrackedAgg>();
  const totalTracked = emptyTracked();
  let unattributedTrackedOrders = 0;
  for (const order of orders) {
    if (!isTrackedOrder(order)) continue;
    addTracked(totalTracked, order);
    const key = String(order.utmCampaign || '').trim().toLowerCase();
    const matched = key ? campaignLookup.get(key) : undefined;
    if (matched) {
      const agg = campaignTracked.get(matched) || emptyTracked();
      addTracked(agg, order);
      campaignTracked.set(matched, agg);
    } else {
      unattributedTrackedOrders += 1;
    }
  }

  const allCampaignIds = new Set<string>([...campaignsDb.map((c) => c.metaId), ...campaignAggs.keys()]);
  const campaigns = [...allCampaignIds]
    .map((id) => {
      const db = campaignsDb.find((c) => c.metaId === id);
      const agg = campaignAggs.get(id) || emptyAgg(db?.name || id, db?.currency || fallbackCurrency);
      return {
        id,
        name: db?.name || agg.objectName || id,
        status: db?.status || null,
        objective: db?.objective || null,
        dailyBudget: db?.dailyBudget === null || db?.dailyBudget === undefined ? null : moneyText(db.dailyBudget),
        lifetimeBudget: db?.lifetimeBudget === null || db?.lifetimeBudget === undefined ? null : moneyText(db.lifetimeBudget),
        ...aggMetrics(agg),
        ...trackedMetrics(campaignTracked.get(id) || emptyTracked()),
        currency: db?.currency || agg.currency || fallbackCurrency,
      };
    })
    .sort((a, b) => Number(b.spend) - Number(a.spend));

  const allAdSetIds = new Set<string>([...adsetsDb.map((a) => a.metaId), ...adsetAggs.keys()]);
  const adsets = [...allAdSetIds]
    .map((id) => {
      const db = adsetsDb.find((a) => a.metaId === id);
      const agg = adsetAggs.get(id) || emptyAgg(db?.name || id, db?.currency || fallbackCurrency);
      return {
        id,
        name: db?.name || agg.objectName || id,
        status: db?.status || null,
        campaignId: db?.campaignId || '',
        dailyBudget: db?.dailyBudget === null || db?.dailyBudget === undefined ? null : moneyText(db.dailyBudget),
        lifetimeBudget: db?.lifetimeBudget === null || db?.lifetimeBudget === undefined ? null : moneyText(db.lifetimeBudget),
        ...aggMetrics(agg),
        currency: db?.currency || agg.currency || fallbackCurrency,
      };
    })
    .sort((a, b) => Number(b.spend) - Number(a.spend));

  const allAdIds = new Set<string>([...adsDb.map((a) => a.metaId), ...adAggs.keys()]);
  const ads = [...allAdIds]
    .map((id) => {
      const db = adsDb.find((a) => a.metaId === id);
      const agg = adAggs.get(id) || emptyAgg(db?.name || id, fallbackCurrency);
      return {
        id,
        name: db?.name || agg.objectName || id,
        status: db?.status || null,
        adSetId: db?.adSetId || '',
        campaignId: db?.campaignId || '',
        ...aggMetrics(agg),
      };
    })
    .sort((a, b) => Number(b.spend) - Number(a.spend));

  const summaryAgg = [...campaignAggs.values()].reduce((acc, row) => {
    addInsight(acc, {
      spend: row.spend,
      purchaseValue: row.purchaseValue,
      purchases: row.purchases,
      impressions: row.impressions,
      reach: row.reach,
      clicks: row.clicks,
      linkClicks: row.linkClicks,
      currency: row.currency,
      objectName: row.objectName,
    });
    return acc;
  }, emptyAgg('', totalCurrency));

  return {
    ...base,
    account: {
      id: connectionRow?.adAccountId,
      name: connectionRow?.adAccountName,
      currency: connectionRow?.adAccountCurrency,
    },
    currency: totalCurrency,
    historyNote:
      totalCurrency.toUpperCase() !== 'EGP'
        ? 'عملة الحساب الإعلاني ليست EGP؛ تُعرض بيانات Meta بعملتها ولا تُضاف إلى إجماليات المالية بالجنيه دون تحويل عملة حقيقي.'
        : insights.length === 0
          ? 'لا توجد بيانات Meta متزامنة لهذه الفترة بعد؛ شغّل المزامنة لعرض النتائج. القيم الظاهرة فارغة وليست أصفارًا فعلية.'
          : null,
    summary: {
      ...aggMetrics(summaryAgg),
      ...trackedMetrics(totalTracked),
      attributedTrackedOrders: [...campaignTracked.values()].reduce((sum, agg) => sum + agg.trackedOrders, 0),
      unattributedTrackedOrders,
    },
    campaigns,
    adsets,
    ads,
  };
}
