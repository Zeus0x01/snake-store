import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  MetaApiError,
  buildMetaOAuthUrl,
  exchangeMetaOAuthCode,
  fetchMetaAdAccounts,
  graphUrl,
  insightActionValue,
  isRateLimitError,
  metaEnv,
  metaErrorSummary,
  metaGraphFetch,
  metaGraphPaged,
  metaOAuthConfigured,
  type FetchLike,
} from '../src/server/meta-api';
import {
  buildPurchaseEventPayload,
  hashCity,
  hashCountry,
  hashEmail,
  hashNamePart,
  hashPhone,
  normalizeCity,
  normalizeCountry,
  normalizeEmail,
  normalizeNamePart,
  normalizePhone,
  purchaseEventDedupeDecision,
  sha256Hex,
  splitCustomerName,
} from '../src/server/meta-capi';
import { isMetaTokenExpired, parseInsightRow, parseMetaBudgetMajor } from '../src/server/meta';
import { decryptSecret, encryptSecret, secretStorageConfigured } from '../src/lib/secrets';

const envBackup: Record<string, string | undefined> = {};
function setEnv(key: string, value: string) {
  if (!(key in envBackup)) envBackup[key] = process.env[key];
  process.env[key] = value;
}
function restoreEnv() {
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

async function main() {
  requireIsolatedTestDatabase();
  setEnv('META_APP_ID', '123456789');
  setEnv('META_APP_SECRET', 'app-secret-value');
  setEnv('META_REDIRECT_URI', 'https://snake.test/api/admin/meta/oauth/callback');
  setEnv('META_GRAPH_VERSION', 'v23.0');
  setEnv('NEXT_PUBLIC_SITE_URL', 'https://snake.test');
  setEnv('META_CAPI_ACCESS_TOKEN', 'env-capi-token');

  try {
    // ---------- OAuth configuration and scope ----------
    assert.equal(metaOAuthConfigured(), true);
    const oauthUrl = new URL(buildMetaOAuthUrl('state-123'));
    assert.equal(oauthUrl.origin, 'https://www.facebook.com');
    assert.equal(oauthUrl.pathname, '/v23.0/dialog/oauth');
    assert.equal(oauthUrl.searchParams.get('client_id'), '123456789');
    assert.equal(oauthUrl.searchParams.get('state'), 'state-123');
    assert.equal(oauthUrl.searchParams.get('response_type'), 'code');
    assert.equal(oauthUrl.searchParams.get('scope'), 'ads_read');
    assert.ok(!oauthUrl.searchParams.get('scope')?.includes('ads_management'));
    assert.equal(oauthUrl.searchParams.get('redirect_uri'), 'https://snake.test/api/admin/meta/oauth/callback');
    assert.equal(graphUrl('/act_123/insights'), 'https://graph.facebook.com/v23.0/act_123/insights');
    assert.equal(metaEnv().capiEnvToken, 'env-capi-token');

    setEnv('META_APP_ID', '');
    assert.equal(metaOAuthConfigured(), false);
    assert.throws(() => buildMetaOAuthUrl('x'), (error: unknown) => error instanceof MetaApiError && error.httpStatus === 503);
    setEnv('META_APP_ID', '123456789');

    // ---------- OAuth exchange: short-lived then long-lived ----------
    let exchangeCalls = 0;
    const exchangeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      exchangeCalls += 1;
      const body = new URLSearchParams(String(init?.body || ''));
      assert.equal(body.get('client_id'), '123456789');
      assert.equal(body.get('client_secret'), 'app-secret-value');
      if (body.get('grant_type') === 'fb_exchange_token') {
        assert.equal(body.get('fb_exchange_token'), 'short-token');
        return jsonResponse({ access_token: 'long-token', expires_in: 5184000 });
      }
      assert.equal(body.get('code'), 'oauth-code');
      return jsonResponse({ access_token: 'short-token', expires_in: 3600 });
    }) as FetchLike;
    const exchanged = await exchangeMetaOAuthCode('oauth-code', exchangeFetch);
    assert.equal(exchanged.accessToken, 'long-token');
    assert.equal(exchanged.expiresIn, 5184000);
    assert.equal(exchanged.scopes, 'ads_read');
    assert.equal(exchangeCalls, 2);

    // ---------- Graph retries, pagination, errors ----------
    let rateLimitCalls = 0;
    const retryFetch = (async () => {
      rateLimitCalls += 1;
      if (rateLimitCalls === 1) {
        return jsonResponse({ error: { message: 'rate limited', code: 4 } }, 429, { 'retry-after': '0' });
      }
      return jsonResponse({ data: [{ id: '1' }] });
    }) as FetchLike;
    const retried = await metaGraphFetch<{ data: Array<{ id: string }> }>('https://graph.facebook.com/v23.0/me', {
      fetchImpl: retryFetch,
      retryDelayMs: 1,
    });
    assert.equal(rateLimitCalls, 2);
    assert.equal(retried.data[0].id, '1');

    let pageCalls = 0;
    const pagedFetch = (async (input: RequestInfo | URL) => {
      pageCalls += 1;
      const url = new URL(String(input));
      assert.equal(url.searchParams.get('access_token'), 'test-token');
      assert.equal(url.searchParams.get('fields'), 'spend,purchases');
      assert.equal(url.searchParams.get('limit'), '2');
      if (pageCalls === 1) {
        assert.equal(url.searchParams.get('after'), null);
        return jsonResponse({
          data: [{ id: 'a' }],
          paging: { next: 'https://graph.facebook.com/next', cursors: { after: 'cursor-1' } },
        });
      }
      assert.equal(url.searchParams.get('after'), 'cursor-1');
      return jsonResponse({ data: [{ id: 'b' }], paging: { cursors: { after: 'cursor-2' } } });
    }) as FetchLike;
    const paged = await metaGraphPaged<{ id: string }>(
      'act_123/insights',
      { fields: 'spend,purchases', limit: '2' },
      'test-token',
      { fetchImpl: pagedFetch, maxPages: 5 },
    );
    assert.equal(paged.pages, 2);
    assert.deepEqual(paged.rows.map((row) => row.id), ['a', 'b']);
    assert.equal(pageCalls, 2);

    const redactedFetch = (async () =>
      jsonResponse(
        { error: { message: 'Invalid OAuth access_token=SECRET123 token', code: 190, error_subcode: 463 } },
        400,
      )) as FetchLike;
    await assert.rejects(
      () => metaGraphFetch('https://graph.facebook.com/v23.0/me', { fetchImpl: redactedFetch, maxRetries: 0 }),
      (error: unknown) => {
        assert.ok(error instanceof MetaApiError);
        assert.equal(error.code, 190);
        assert.equal(error.subcode, 463);
        assert.equal(error.httpStatus, 400);
        assert.ok(!error.message.includes('SECRET123'));
        assert.ok(error.message.includes('[redacted]'));
        return true;
      },
    );
    const summary = metaErrorSummary(new Error('failed client_secret=hidden&x=1'));
    assert.ok(!summary.message.includes('hidden'));
    assert.ok(summary.message.includes('client_secret=[redacted]'));
    assert.equal(isRateLimitError(new MetaApiError('x', { httpStatus: 429 })), true);
    assert.equal(isRateLimitError(new MetaApiError('x', { code: 17, httpStatus: 400 })), true);
    assert.equal(isRateLimitError(new MetaApiError('x', { code: 190, httpStatus: 400 })), false);

    // ---------- Ad account discovery ----------
    const accountFetch = (async () =>
      jsonResponse({
        data: [
          {
            id: 'act_111',
            account_id: '111',
            name: 'Snake Ads',
            currency: 'EGP',
            timezone_name: 'Africa/Cairo',
            account_status: 1,
          },
          { id: '222', name: 'Other', currency: 'USD' },
        ],
      })) as FetchLike;
    const accounts = await fetchMetaAdAccounts('token', accountFetch);
    assert.equal(accounts.length, 2);
    assert.equal(accounts[0].id, 'act_111');
    assert.equal(accounts[0].accountId, '111');
    assert.equal(accounts[0].currency, 'EGP');
    assert.equal(accounts[0].timezoneName, 'Africa/Cairo');
    assert.equal(accounts[1].id, 'act_222');
    assert.equal(accounts[1].accountId, '222');

    // ---------- Insight parsing and budgets ----------
    assert.equal(insightActionValue([{ action_type: 'purchase', value: '2' }], ['omni_purchase', 'purchase']), '2');
    assert.equal(insightActionValue([{ action_type: 'omni_purchase', value: 5 }], ['omni_purchase', 'purchase']), '5');
    assert.equal(insightActionValue(undefined, ['purchase']), null);
    const parsed = parseInsightRow(
      {
        account_id: 'act_999',
        account_currency: 'egp',
        campaign_id: 'cmp-1',
        campaign_name: 'Campaign One',
        date_start: '2026-01-15',
        spend: '100.50',
        impressions: '1000',
        reach: '800',
        clicks: '50',
        inline_link_clicks: '40',
        actions: [
          { action_type: 'purchase', value: '3' },
          { action_type: 'omni_purchase', value: '3.4' },
        ],
        action_values: [{ action_type: 'omni_purchase', value: '250.755' }],
      },
      'CAMPAIGN',
      'USD',
    );
    assert.ok(parsed);
    assert.equal(parsed?.currency, 'EGP');
    assert.equal(parsed?.spend.toFixed(2), '100.50');
    assert.equal(parsed?.purchaseValue.toFixed(2), '250.76');
    assert.equal(parsed?.purchases, 3);
    assert.equal(parsed?.metaRoas?.toFixed(4), '2.4951');
    assert.equal(parsed?.accountId, 'act_999');
    const malformed = parseInsightRow(
      {
        account_id: 'act_999',
        campaign_id: 'cmp-1',
        date_start: '2026-01-15',
        spend: 'not-a-number',
        actions: [{ action_type: 'purchase', value: 'not-a-number' }],
        action_values: [{ action_type: 'purchase', value: 'NaN' }],
      },
      'CAMPAIGN',
      'EGP',
    );
    assert.ok(malformed);
    assert.equal(malformed?.spend.toFixed(2), '0.00');
    assert.equal(malformed?.purchaseValue.toFixed(2), '0.00');
    assert.equal(malformed?.purchases, 0);
    assert.equal(parseInsightRow({ campaign_id: 'x', date_start: 'bad' }, 'CAMPAIGN', 'EGP'), null);
    assert.equal(parseInsightRow({ date_start: '2026-01-15' }, 'CAMPAIGN', 'EGP'), null);
    assert.equal(parseMetaBudgetMajor('12345')?.toFixed(2), '123.45');
    assert.equal(parseMetaBudgetMajor(''), null);
    assert.equal(parseMetaBudgetMajor('bad'), null);

    // ---------- Token expiry ----------
    assert.equal(isMetaTokenExpired({ status: 'CONNECTED', tokenExpiresAt: new Date(Date.now() + 60_000) }), false);
    assert.equal(isMetaTokenExpired({ status: 'CONNECTED', tokenExpiresAt: new Date(Date.now() - 60_000) }), true);
    assert.equal(isMetaTokenExpired({ status: 'EXPIRED', tokenExpiresAt: null }), true);
    assert.equal(isMetaTokenExpired({ status: 'DISCONNECTED', tokenExpiresAt: null }), false);

    // ---------- CAPI normalization and hashing ----------
    assert.equal(normalizeEmail('  Test@Example.COM '), 'test@example.com');
    assert.equal(normalizePhone('+20 (101) 234-5678'), '201012345678');
    assert.equal(normalizePhone('01012345678'), '201012345678');
    assert.equal(normalizePhone('00201012345678'), '201012345678');
    assert.equal(normalizePhone('1012345678'), '201012345678');
    assert.equal(normalizePhone(''), null);
    assert.equal(normalizeNamePart('  Ahmed   Mohamed '), 'ahmed mohamed');
    assert.equal(normalizeCity(' Cairo '), 'cairo');
    assert.equal(normalizeCountry(''), 'eg');
    assert.equal(normalizeCountry(' EG '), 'eg');
    assert.equal(splitCustomerName('Ahmed Mohamed Ali').firstName, 'Ahmed');
    assert.equal(splitCustomerName('Ahmed Mohamed Ali').lastName, 'Ali');
    assert.equal(splitCustomerName('Ahmed').lastName, null);
    assert.equal(sha256Hex('abc'), crypto.createHash('sha256').update('abc').digest('hex'));
    assert.equal(hashEmail('Test@Example.com'), sha256Hex('test@example.com'));
    assert.equal(hashPhone('01012345678'), sha256Hex('201012345678'));
    assert.equal(hashNamePart(' Ahmed '), sha256Hex('ahmed'));
    assert.equal(hashCity(' Cairo '), sha256Hex('cairo'));
    assert.equal(hashCountry(''), sha256Hex('eg'));
    assert.equal(hashEmail(null), null);

    const order = {
      id: 'order-123',
      number: 'SNK-123',
      createdAt: new Date('2026-01-15T10:00:00.000Z'),
      total: 650,
      subtotal: 600,
      shipping: 50,
      discountAmount: 0,
      customerName: 'Test Customer',
      phone: '01012345678',
      email: 'test@example.com',
      city: 'Cairo',
      fbp: 'fb.1.1.1',
      fbc: 'fb.1.1.fbclid',
      items: [
        { productId: 'p1', size: 'M', qty: 2, price: 300 },
        { productId: 'p1', size: 'M', qty: 1, price: 250 },
        { productId: 'p2', size: 'L', qty: 1, price: 100 },
      ],
    };
    const payload = buildPurchaseEventPayload(order, {
      eventSourceUrl: 'https://snake.test/checkout',
      clientIpAddress: '203.0.113.10',
      clientUserAgent: 'Test Agent',
    });
    assert.equal(payload.event_name, 'Purchase');
    assert.equal(payload.event_id, 'purchase_order-123');
    assert.equal(payload.event_time, Math.floor(order.createdAt.getTime() / 1000));
    assert.equal(payload.action_source, 'website');
    assert.equal(payload.event_source_url, 'https://snake.test/checkout');
    assert.equal(payload.custom_data.currency, 'EGP');
    assert.equal(payload.custom_data.value, '650.00');
    assert.equal(payload.custom_data.num_items, 4);
    assert.deepEqual(payload.custom_data.content_ids, ['p1', 'p2']);
    assert.deepEqual(payload.custom_data.contents, [
      { id: 'p1', quantity: 3, item_price: '300.00' },
      { id: 'p2', quantity: 1, item_price: '100.00' },
    ]);
    assert.equal(payload.custom_data.order_id, 'SNK-123');
    assert.deepEqual(payload.user_data.em, [hashEmail('test@example.com')]);
    assert.deepEqual(payload.user_data.ph, [hashPhone('01012345678')]);
    assert.deepEqual(payload.user_data.fn, [hashNamePart('Test')]);
    assert.deepEqual(payload.user_data.ln, [hashNamePart('Customer')]);
    assert.deepEqual(payload.user_data.ct, [hashCity('Cairo')]);
    assert.deepEqual(payload.user_data.country, [hashCountry('eg')]);
    assert.equal(payload.user_data.fbp, 'fb.1.1.1');
    assert.equal(payload.user_data.fbc, 'fb.1.1.fbclid');
    assert.equal(payload.user_data.client_ip_address, '203.0.113.10');
    assert.equal(payload.user_data.client_user_agent, 'Test Agent');
    assert.equal((payload.user_data.em as string[])[0].length, 64);
    const serialized = JSON.stringify(payload);
    assert.ok(!serialized.includes('test@example.com'));
    assert.ok(!serialized.includes('01012345678'));
    assert.ok(!serialized.includes('Test Customer'));
    assert.ok(!serialized.includes('Cairo'));
    assert.ok(serialized.includes('203.0.113.10')); // IP is sent unhashed for CAPI matching
    const payloadAgain = buildPurchaseEventPayload(order);
    assert.equal(payloadAgain.event_id, payload.event_id);
    assert.equal(payloadAgain.event_source_url, 'https://snake.test/checkout');
    const noEmailPayload = buildPurchaseEventPayload({ ...order, email: null });
    assert.equal('em' in noEmailPayload.user_data, false);

    assert.equal(purchaseEventDedupeDecision(null), 'SEND');
    assert.equal(purchaseEventDedupeDecision({ status: 'FAILED', attempts: 1 }), 'SEND');
    assert.equal(purchaseEventDedupeDecision({ status: 'SENT', attempts: 1 }), 'ALREADY_SENT');
    assert.equal(purchaseEventDedupeDecision({ status: 'FAILED', attempts: 5 }), 'RETRY_LIMIT');
    assert.equal(purchaseEventDedupeDecision({ status: 'SENT', attempts: 5 }), 'ALREADY_SENT');

    // ---------- Secret encryption ----------
    setEnv('META_ENCRYPTION_KEY', 'a'.repeat(64));
    assert.equal(secretStorageConfigured(), true);
    const encrypted1 = encryptSecret('EAAG-secret-token');
    const encrypted2 = encryptSecret('EAAG-secret-token');
    assert.notEqual(encrypted1, encrypted2);
    assert.ok(!encrypted1.includes('EAAG-secret-token'));
    assert.equal(decryptSecret(encrypted1), 'EAAG-secret-token');
    assert.equal(decryptSecret(encrypted2), 'EAAG-secret-token');
    assert.throws(() => decryptSecret('v1:bad'));
    const tampered = encrypted1.slice(0, -2) + (encrypted1.endsWith('AA') ? 'BB' : 'AA');
    assert.throws(() => decryptSecret(tampered));
  } finally {
    restoreEnv();
  }
}

main()
  .then(() => {
    console.log('meta.test.ts: all checks passed');
  })
  .catch((error) => {
    console.error('meta.test.ts failed:', error);
    process.exit(1);
  });
