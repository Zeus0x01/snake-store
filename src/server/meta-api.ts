export type FetchLike = typeof fetch;

export class MetaApiError extends Error {
  code: number | null;
  subcode: number | null;
  httpStatus: number;
  constructor(message: string, opts: { code?: number | null; subcode?: number | null; httpStatus?: number } = {}) {
    super(message);
    this.name = 'MetaApiError';
    this.code = opts.code ?? null;
    this.subcode = opts.subcode ?? null;
    this.httpStatus = opts.httpStatus ?? 500;
  }
}

export function metaEnv() {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return {
    appId: (process.env.META_APP_ID || '').trim(),
    appSecret: (process.env.META_APP_SECRET || '').trim(),
    redirectUri: (process.env.META_REDIRECT_URI || `${siteUrl}/api/admin/meta/oauth/callback`).trim(),
    graphVersion: (process.env.META_GRAPH_VERSION || 'v23.0').trim(),
    siteUrl,
    capiEnvToken: (process.env.META_CAPI_ACCESS_TOKEN || '').trim(),
  };
}

export function metaOAuthConfigured(): boolean {
  const env = metaEnv();
  return Boolean(env.appId && env.appSecret && env.redirectUri);
}

export function graphUrl(path: string, version = metaEnv().graphVersion): string {
  const clean = path.replace(/^\/+/, '');
  return `https://graph.facebook.com/${version}/${clean}`;
}

export function buildMetaOAuthUrl(state: string): string {
  const env = metaEnv();
  if (!env.appId || !env.redirectUri) throw new MetaApiError('إعدادات تطبيق Meta غير مكتملة على الخادم', { httpStatus: 503 });
  const url = new URL(`https://www.facebook.com/${env.graphVersion}/dialog/oauth`);
  url.searchParams.set('client_id', env.appId);
  url.searchParams.set('redirect_uri', env.redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'ads_read');
  return url.toString();
}

function redactMetaSecrets(text: string): string {
  return text.replace(/(access_token|client_secret|fb_exchange_token)=([^&\s"']+)/gi, '$1=[redacted]');
}

function parseMetaError(json: unknown, httpStatus: number): MetaApiError {
  const obj = (json && typeof json === 'object' ? json : {}) as {
    error?: { message?: string; code?: number; error_subcode?: number; type?: string };
  };
  const error = obj.error;
  if (error) {
    const message = redactMetaSecrets(String(error.message || 'Meta API request failed')).slice(0, 500);
    return new MetaApiError(message, {
      code: typeof error.code === 'number' ? error.code : null,
      subcode: typeof error.error_subcode === 'number' ? error.error_subcode : null,
      httpStatus,
    });
  }
  return new MetaApiError('Meta API request failed', { httpStatus });
}

export function isRateLimitError(error: unknown): boolean {
  if (!(error instanceof MetaApiError)) return false;
  return (
    error.httpStatus === 429 ||
    [4, 17, 32, 613, 80000].includes(Number(error.code)) ||
    [2446079, 1487534].includes(Number(error.subcode))
  );
}

export function metaErrorSummary(error: unknown): { message: string; code: number | null; httpStatus: number | null } {
  if (error instanceof MetaApiError) {
    return { message: redactMetaSecrets(error.message).slice(0, 500), code: error.code, httpStatus: error.httpStatus };
  }
  if (error instanceof Error) return { message: redactMetaSecrets(error.message).slice(0, 500), code: null, httpStatus: null };
  return { message: 'Meta API request failed', code: null, httpStatus: null };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function metaGraphFetch<T>(
  url: string,
  opts: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    fetchImpl?: FetchLike;
    maxRetries?: number;
    retryDelayMs?: number;
  } = {},
): Promise<T> {
  const doFetch = opts.fetchImpl || fetch;
  const maxRetries = opts.maxRetries ?? 3;
  const retryDelayMs = opts.retryDelayMs ?? 700;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response: Response;
    try {
      response = await doFetch(url, {
        method: opts.method || 'GET',
        headers: opts.headers,
        body: opts.body,
        cache: 'no-store',
      });
    } catch (error) {
      lastError = new MetaApiError('تعذر الاتصال بخدمة Meta', { httpStatus: 503 });
      if (attempt < maxRetries) {
        await sleep(Math.min(5000, retryDelayMs * 2 ** attempt));
        continue;
      }
      throw lastError;
    }

    const json = await response.json().catch(() => null);
    if (response.ok) {
      if (json && typeof json === 'object' && 'error' in (json as Record<string, unknown>)) {
        const err = parseMetaError(json, response.status);
        if (isRateLimitError(err) && attempt < maxRetries) {
          await sleep(Math.min(5000, retryDelayMs * 2 ** attempt));
          continue;
        }
        throw err;
      }
      return json as T;
    }

    const err = parseMetaError(json, response.status);
    if (isRateLimitError(err) && attempt < maxRetries) {
      const retryAfter = Number(response.headers.get('retry-after') || 0);
      const wait = retryAfter > 0 ? Math.min(15_000, retryAfter * 1000) : Math.min(5000, retryDelayMs * 2 ** attempt);
      await sleep(wait);
      continue;
    }
    throw err;
  }
  throw lastError || new MetaApiError('Meta API request failed');
}

export async function metaGraphPostForm<T>(
  url: string,
  form: Record<string, string>,
  opts: { fetchImpl?: FetchLike; maxRetries?: number; retryDelayMs?: number } = {},
): Promise<T> {
  return metaGraphFetch<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    fetchImpl: opts.fetchImpl,
    maxRetries: opts.maxRetries,
    retryDelayMs: opts.retryDelayMs,
  });
}

export async function metaGraphPostJson<T>(
  url: string,
  payload: unknown,
  opts: { fetchImpl?: FetchLike; maxRetries?: number; retryDelayMs?: number } = {},
): Promise<T> {
  return metaGraphFetch<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    fetchImpl: opts.fetchImpl,
    maxRetries: opts.maxRetries,
    retryDelayMs: opts.retryDelayMs,
  });
}

type PagedResponse<T> = {
  data?: T[];
  paging?: { cursors?: { after?: string }; next?: string };
};

export async function metaGraphPaged<T>(
  path: string,
  params: Record<string, string>,
  accessToken: string,
  opts: { fetchImpl?: FetchLike; maxPages?: number; retryDelayMs?: number } = {},
): Promise<{ rows: T[]; pages: number }> {
  const version = metaEnv().graphVersion;
  const rows: T[] = [];
  let pages = 0;
  let after: string | undefined;
  const maxPages = opts.maxPages ?? 100;
  while (pages < maxPages) {
    const query = new URLSearchParams({ ...params, access_token: accessToken });
    if (after) query.set('after', after);
    const url = `${graphUrl(path, version)}?${query.toString()}`;
    const page = await metaGraphFetch<PagedResponse<T>>(url, {
      fetchImpl: opts.fetchImpl,
      retryDelayMs: opts.retryDelayMs,
    });
    pages += 1;
    rows.push(...(Array.isArray(page.data) ? page.data : []));
    const nextAfter = page.paging?.cursors?.after;
    if (!page.paging?.next || !nextAfter || nextAfter === after) break;
    after = nextAfter;
  }
  return { rows, pages };
}

export type MetaAdAccount = {
  id: string;
  account_id?: string;
  name?: string;
  currency?: string;
  timezone_name?: string;
  account_status?: number;
};

export async function fetchMetaAdAccounts(
  accessToken: string,
  fetchImpl?: FetchLike,
): Promise<Array<{ id: string; accountId: string; name: string; currency: string; timezoneName: string; status: number | null }>> {
  const { rows } = await metaGraphPaged<MetaAdAccount>(
    'me/adaccounts',
    { fields: 'id,account_id,name,currency,timezone_name,account_status', limit: '100' },
    accessToken,
    { fetchImpl },
  );
  return rows
    .filter((row) => typeof row.id === 'string' && row.id)
    .map((row) => ({
      id: row.id.startsWith('act_') ? row.id : `act_${row.id}`,
      accountId: row.account_id || row.id.replace(/^act_/, ''),
      name: row.name || row.id,
      currency: (row.currency || 'EGP').toUpperCase(),
      timezoneName: row.timezone_name || '',
      status: typeof row.account_status === 'number' ? row.account_status : null,
    }));
}

export async function exchangeMetaOAuthCode(
  code: string,
  fetchImpl?: FetchLike,
): Promise<{ accessToken: string; expiresIn: number | null; scopes: string }> {
  const env = metaEnv();
  if (!env.appId || !env.appSecret) throw new MetaApiError('إعدادات تطبيق Meta غير مكتملة على الخادم', { httpStatus: 503 });
  const tokenUrl = graphUrl('oauth/access_token', env.graphVersion);
  const short = await metaGraphPostForm<{ access_token?: string; expires_in?: number }>(
    tokenUrl,
    {
      client_id: env.appId,
      client_secret: env.appSecret,
      redirect_uri: env.redirectUri,
      code,
    },
    { fetchImpl },
  );
  if (!short.access_token) throw new MetaApiError('لم يتم استلام رمز وصول من Meta', { httpStatus: 502 });

  let accessToken = short.access_token;
  let expiresIn = typeof short.expires_in === 'number' ? short.expires_in : null;
  try {
    const long = await metaGraphPostForm<{ access_token?: string; expires_in?: number }>(
      tokenUrl,
      {
        grant_type: 'fb_exchange_token',
        client_id: env.appId,
        client_secret: env.appSecret,
        fb_exchange_token: short.access_token,
      },
      { fetchImpl },
    );
    if (long.access_token) {
      accessToken = long.access_token;
      expiresIn = typeof long.expires_in === 'number' ? long.expires_in : expiresIn;
    }
  } catch {
    // Long-lived exchange may not be enabled for a newly created app; keep the short-lived token
    // and store its expiry so the UI can ask the admin to reconnect when needed.
  }
  return { accessToken, expiresIn, scopes: 'ads_read' };
}

export type MetaCampaignRow = {
  id: string;
  name?: string;
  status?: string;
  objective?: string;
  daily_budget?: string | number;
  lifetime_budget?: string | number;
  currency?: string;
  start_time?: string;
  stop_time?: string;
};

export type MetaAdSetRow = {
  id: string;
  name?: string;
  campaign_id?: string;
  status?: string;
  daily_budget?: string | number;
  lifetime_budget?: string | number;
  currency?: string;
  start_time?: string;
  stop_time?: string;
};

export type MetaAdRow = {
  id: string;
  name?: string;
  adset_id?: string;
  campaign_id?: string;
  status?: string;
};

export type MetaInsightAction = { action_type?: string; value?: string | number };

export type MetaInsightApiRow = {
  account_id?: string;
  account_currency?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  date_start?: string;
  date_stop?: string;
  spend?: string | number;
  impressions?: string | number;
  reach?: string | number;
  frequency?: string | number;
  clicks?: string | number;
  inline_link_clicks?: string | number;
  ctr?: string | number;
  cpc?: string | number;
  cpm?: string | number;
  actions?: MetaInsightAction[];
  action_values?: MetaInsightAction[];
};

export function insightActionValue(
  list: MetaInsightAction[] | undefined,
  preferredTypes: string[],
): string | null {
  if (!Array.isArray(list)) return null;
  for (const type of preferredTypes) {
    const found = list.find((entry) => entry && entry.action_type === type);
    if (found && found.value !== undefined && found.value !== null) return String(found.value);
  }
  return null;
}
