import crypto from 'crypto';
import fs from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { PrismaClient } from '@prisma/client';

const BASE = (process.env.E2E_BASE || 'http://localhost:3000').replace(/\/+$/, '');
const prisma = new PrismaClient();
const results: string[] = [];
let failed = 0;

function ok(condition: boolean, label: string, extra = '') {
  if (condition) results.push(`PASS  ${label}`);
  else {
    failed += 1;
    results.push(`FAIL  ${label}${extra ? ` - ${extra}` : ''}`);
  }
}

function envValue(key: string): string {
  for (const file of ['.env.local', '.env']) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    const match = raw.match(new RegExp(`^${key}=(?:"([^"]*)"|'([^']*)'|([^\\r\\n]*))`, 'm'));
    const value = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
    if (value) return value;
  }
  return '';
}

function tempPasswordHash(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

async function waitForServer() {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/admin/login`, { redirect: 'manual' });
      if (response.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw lastError instanceof Error ? lastError : new Error('Server did not become ready');
}

async function loginWithPassword(page: Page, password: string) {
  await page.goto(`${BASE}/admin/login`, { waitUntil: 'networkidle' });
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === '/admin', { timeout: 30_000 });
  await page.waitForLoadState('networkidle');
}

async function loginWithEmail(page: Page, email: string, password: string) {
  await page.goto(`${BASE}/admin/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'لدي حساب ببريد إلكتروني' }).click();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === '/admin', { timeout: 30_000 });
  await page.waitForLoadState('networkidle');
}

async function apiJson(page: Page, path: string, init?: { method?: string; body?: unknown }) {
  return page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, {
        method: init?.method || 'GET',
        credentials: 'same-origin',
        headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        // Keep raw text for diagnostics.
      }
      return { status: res.status, text, json };
    },
    { path, init },
  );
}

function expect(condition: boolean, label: string, extra = '') {
  ok(condition, label, extra);
}

async function main() {
  await waitForServer();
  const adminPassword = envValue('ADMIN_PASSWORD');
  if (!adminPassword) throw new Error('ADMIN_PASSWORD missing from local env files');
  const order = await prisma.order.findFirst({
    orderBy: { createdAt: 'desc' },
    select: { id: true, number: true, paymentStatus: true },
  });
  if (!order) throw new Error('An existing order is required for order-detail smoke checks');

  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const tempAdminId = `act_test_fin_smoke_${stamp}`;
  const tempEmail = `test-fin-smoke-${stamp}@snake.local`;
  const tempPassword = crypto.randomBytes(18).toString('base64url');
  const tempHash = tempPasswordHash(tempPassword);
  await prisma.adminUser.create({
    data: {
      id: tempAdminId,
      email: tempEmail,
      name: 'Finance Smoke Staff',
      passwordHash: tempHash,
      role: 'ORDER_STAFF',
      active: true,
    },
  });

  let browser: Browser | null = null;
  let ownerContext: BrowserContext | null = null;
  let staffContext: BrowserContext | null = null;
  try {
    browser = await chromium.launch();
    ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ownerContext.newPage();
    const ownerErrors: string[] = [];
    const ownerBadApi: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') ownerErrors.push(message.text());
    });
    page.on('pageerror', (error) => ownerErrors.push(`pageerror: ${error.message}`));
    page.on('response', (response) => {
      const url = response.url();
      if (response.status() >= 400 && /\/(api\/admin\/(finance|meta)|admin\/(finance|marketing))/.test(url)) {
        ownerBadApi.push(`${response.status()} ${url}`);
      }
    });

    await loginWithPassword(page, adminPassword);
    expect(page.url().endsWith('/admin'), 'Owner login reaches admin panel', page.url());

    // ---------- Finance page and all tabs ----------
    await page.goto(`${BASE}/admin/finance`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'المالية والربحية' }).waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => !document.body.innerText.includes('جاري تحميل البيانات المالية'), null, { timeout: 20_000 });
    const tabs = page.getByRole('tab');
    const tabCount = await tabs.count();
    expect(tabCount === 8, 'Finance page exposes all 8 tabs', `count=${tabCount}`);
    for (let index = 0; index < tabCount; index += 1) {
      const tab = tabs.nth(index);
      const label = ((await tab.textContent()) || '').trim();
      await tab.click();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(150);
      const selected = await tab.getAttribute('aria-selected');
      expect(selected === 'true', `Finance tab "${label}" activates`, `aria-selected=${selected}`);
    }
    expect(ownerErrors.length === 0, 'Finance page has no browser console errors', ownerErrors.join(' | '));
    expect(ownerBadApi.length === 0, 'Finance page has no failed finance/meta API responses', ownerBadApi.join(' | '));

    // ---------- Finance APIs and exports ----------
    const finance = await apiJson(page, '/api/admin/finance?period=30d');
    const financeJson = finance.json as {
      ok?: boolean;
      finance?: {
        currency?: string;
        range?: { period?: string; from?: string; to?: string };
        overview?: { netRevenue?: string; netProfit?: string; availableCash?: string };
        pnl?: Record<string, string | number | null>;
        capital?: Record<string, string | number>;
        cashFlow?: Record<string, unknown>;
        inventory?: Record<string, unknown>;
        auditFlags?: Record<string, unknown>;
      };
    };
    expect(finance.status === 200 && financeJson.ok === true, 'Finance dashboard API succeeds', `status=${finance.status}`);
    expect(financeJson.finance?.currency === 'EGP', 'Finance dashboard currency is EGP');
    expect(financeJson.finance?.range?.period === '30d', 'Finance dashboard honours period filter');
    expect(typeof financeJson.finance?.overview?.netRevenue === 'string', 'Finance dashboard serializes decimal strings');
    expect(!/accessTokenEnc|capiTokenEnc|ADMIN_PASSWORD|DATABASE_URL/.test(finance.text), 'Finance dashboard leaks no secrets');

    for (const path of [
      '/api/admin/finance/expenses',
      '/api/admin/finance/capital',
      '/api/admin/finance/ads',
      '/api/admin/finance/settings',
    ]) {
      const result = await apiJson(page, path);
      const parsed = result.json as { ok?: boolean } | null;
      expect(result.status === 200 && parsed?.ok === true, `Finance API ${path} succeeds`, `status=${result.status}`);
    }

    const revenueCsv = await page.evaluate(async () => {
      const res = await fetch('/api/admin/finance/reports?type=revenue&format=csv&period=30d', { credentials: 'same-origin' });
      return { status: res.status, contentType: res.headers.get('content-type') || '', text: await res.text() };
    });
    expect(revenueCsv.status === 200 && revenueCsv.contentType.includes('text/csv'), 'Revenue CSV report downloads', `status=${revenueCsv.status}`);
    expect(revenueCsv.text.includes('التقرير') && revenueCsv.text.includes('صافي الإيرادات'), 'Revenue CSV report has expected sections');
    if (financeJson.finance?.overview?.netRevenue) {
      expect(revenueCsv.text.includes(financeJson.finance.overview.netRevenue), 'Revenue CSV report matches dashboard net revenue');
    }
    const revenueXls = await page.evaluate(async () => {
      const res = await fetch('/api/admin/finance/reports?type=revenue&format=xls&period=30d', { credentials: 'same-origin' });
      return { status: res.status, contentType: res.headers.get('content-type') || '', text: await res.text() };
    });
    expect(revenueXls.status === 200 && revenueXls.contentType.includes('application/vnd.ms-excel'), 'Revenue XLS report downloads', `status=${revenueXls.status}`);
    expect(revenueXls.text.includes('<table') && revenueXls.text.includes('صافي الإيرادات'), 'Revenue XLS report has table rows');

    // ---------- Meta page and APIs ----------
    await page.goto(`${BASE}/admin/marketing`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'إعلانات Meta وPixel وCAPI' }).waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => !document.body.innerText.includes('جاري تحميل حالة التكامل'), null, { timeout: 20_000 });
    const metaPageText = await page.locator('body').innerText();
    expect(metaPageText.includes('حالة الربط والإعدادات'), 'Marketing page renders Meta controls');
    expect(metaPageText.includes('Meta Pixel ID'), 'Marketing page renders Pixel/CAPI settings form');
    expect(metaPageText.includes('المقارنة') || metaPageText.includes('مقارنة'), 'Marketing page renders Meta vs SNAKE comparison');

    const meta = await apiJson(page, '/api/admin/meta?period=30d');
    const metaJson = meta.json as {
      ok?: boolean;
      meta?: {
        connection?: { status?: string; hasAccessToken?: boolean; hasCapiToken?: boolean };
        config?: { oauthConfigured?: boolean; missing?: string[]; redirectUri?: string };
        pixelId?: string;
      };
      finance?: { range?: { period?: string } };
    };
    expect(meta.status === 200 && metaJson.ok === true, 'Meta dashboard API succeeds', `status=${meta.status}`);
    expect(metaJson.meta?.connection?.hasAccessToken === false, 'Meta status never exposes a stored OAuth token');
    const secretValues = ['META_APP_SECRET', 'META_CAPI_ACCESS_TOKEN', 'ADMIN_PASSWORD', 'DATABASE_URL']
      .map(envValue)
      .filter((value) => value.length >= 4);
    expect(
      !/accessTokenEnc|capiTokenEnc|"accessToken"\s*:|"capiAccessToken"\s*:|"appSecret"\s*:/.test(meta.text) &&
        !secretValues.some((value) => meta.text.includes(value)),
      'Meta API leaks no secrets',
    );
    expect(metaJson.finance?.range?.period === '30d', 'Meta API returns matching finance period slice');
    if ((metaJson.meta?.config?.missing?.length || 0) > 0) {
      expect(metaPageText.includes('إعدادات ناقصة على الخادم'), 'Marketing page shows missing server configuration');
    }

    const oauthStart = await ownerContext.request.get(`${BASE}/api/admin/meta/oauth/start`, { maxRedirects: 0 });
    const oauthLocation = oauthStart.headers()['location'] || '';
    if (oauthStart.status() >= 300 && oauthStart.status() < 400) {
      expect(
        oauthLocation.includes('/admin/marketing?meta=config_missing') || oauthLocation.includes('facebook.com'),
        'Meta OAuth start either reports missing config or navigates to Facebook',
        `status=${oauthStart.status()} location=${oauthLocation.slice(0, 120)}`,
      );
      if (oauthLocation.includes('facebook.com')) {
        const locationUrl = new URL(oauthLocation);
        expect(locationUrl.searchParams.get('scope') === 'ads_read', 'Meta OAuth requests ads_read only');
        expect(!/ads_management/.test(oauthLocation), 'Meta OAuth never requests ads_management');
      }
    } else {
      ok(false, 'Meta OAuth start redirects', `status=${oauthStart.status()}`);
    }

    const cronUnauth = await ownerContext.request.get(`${BASE}/api/cron/meta-sync`, { maxRedirects: 0 });
    expect([401, 503].includes(cronUnauth.status()), 'Meta cron rejects unauthenticated request or missing secret', `status=${cronUnauth.status()}`);

    // ---------- Order detail refund UI (read-only) ----------
    await page.goto(`${BASE}/admin/orders/${order.id}`, { waitUntil: 'networkidle' });
    const orderText = await page.locator('body').innerText();
    expect(orderText.includes(order.number), 'Order detail page loads for refund workflow', `order=${order.number}`);
    expect(orderText.includes('الاسترداد المالي'), 'Order detail shows refund section for permitted admin');
    if (order.paymentStatus === 'PAID' || order.paymentStatus === 'REFUNDED') {
      expect(orderText.includes('مبلغ الاسترداد') || orderText.includes('تم استرداد كامل قيمة الطلب'), 'Refund form state matches payment status');
    } else {
      expect(orderText.includes('لا يمكن تسجيل استرداد إلا بعد تأكيد تحصيل'), 'Unpaid order blocks refund recording in UI');
    }

    // ---------- RBAC denial for ORDER_STAFF ----------
    staffContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const staffPage = await staffContext.newPage();
    await loginWithEmail(staffPage, tempEmail, tempPassword);
    await staffPage.goto(`${BASE}/admin/finance`, { waitUntil: 'networkidle' });
    expect((await staffPage.locator('body').innerText()).includes('غير مصرح'), 'Finance page denies ORDER_STAFF in UI');
    await staffPage.goto(`${BASE}/admin/marketing`, { waitUntil: 'networkidle' });
    expect((await staffPage.locator('body').innerText()).includes('غير مصرح'), 'Marketing page denies ORDER_STAFF in UI');

    const staffFinanceApi = await apiJson(staffPage, '/api/admin/finance?period=30d');
    expect(staffFinanceApi.status === 403, 'Finance API returns 403 for ORDER_STAFF', `status=${staffFinanceApi.status}`);
    const staffReportApi = await apiJson(staffPage, '/api/admin/finance/reports?type=revenue&format=csv&period=30d');
    expect(staffReportApi.status === 403, 'Finance reports API returns 403 for ORDER_STAFF', `status=${staffReportApi.status}`);
    const staffMetaApi = await apiJson(staffPage, '/api/admin/meta?period=30d');
    expect(staffMetaApi.status === 403, 'Meta API returns 403 for ORDER_STAFF', `status=${staffMetaApi.status}`);
    const staffExpenseApi = await apiJson(staffPage, '/api/admin/finance/expenses', {
      method: 'POST',
      body: { category: 'OTHER', date: '2026-12-20', amount: '1', description: 'should be denied' },
    });
    expect(staffExpenseApi.status === 403, 'Finance expense mutation returns 403 for ORDER_STAFF', `status=${staffExpenseApi.status}`);
    const staffCapitalApi = await apiJson(staffPage, '/api/admin/finance/capital', {
      method: 'POST',
      body: { type: 'INITIAL_CAPITAL', date: '2026-12-20', amount: '1', description: 'should be denied' },
    });
    expect(staffCapitalApi.status === 403, 'Finance capital mutation returns 403 for ORDER_STAFF', `status=${staffCapitalApi.status}`);
    const staffRefundApi = await apiJson(staffPage, `/api/admin/orders/${order.id}/refund`, {
      method: 'POST',
      body: { amount: 1, reason: 'should be denied', idempotencyKey: `smoke-denied-${stamp}` },
    });
    expect(staffRefundApi.status === 403, 'Refund endpoint returns 403 for ORDER_STAFF', `status=${staffRefundApi.status}`);

    console.log(results.join('\n'));
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    await prisma.adminSession.deleteMany({ where: { userId: tempAdminId } }).catch(() => undefined);
    await prisma.activityLog.deleteMany({ where: { OR: [{ adminId: tempAdminId }, { resourceId: tempAdminId }] } }).catch(() => undefined);
    await prisma.adminUser.deleteMany({ where: { id: tempAdminId } }).catch(() => undefined);
    await prisma.$disconnect();
  }
  if (failed > 0) {
    console.error(`\n${failed} smoke check(s) failed.`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
