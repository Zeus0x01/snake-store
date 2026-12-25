import { requireIsolatedTestDatabase } from '../tests/helpers/isolated-db';
import crypto from 'crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, devices, type Browser, type BrowserContext, type Page } from 'playwright';
import { Prisma, PrismaClient } from '@prisma/client';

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

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function cookieHeader(cookies: { name: string; value: string }[]) {
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

function sha256(buffer: Buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function pngSize(buffer: Buffer) {
  if (buffer.length < 24) return null;
  const sig = buffer.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function poll<T>(fn: () => Promise<T | null | undefined | false>, timeout = 15000, interval = 250): Promise<T | null> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = await fn();
      if (value) return value as T;
    } catch {
      // keep polling
    }
    await sleep(interval);
  }
  return null;
}

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${BASE}/admin/login`, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch {
      // server still starting
    }
    await sleep(500);
  }
  throw new Error(`Server not ready at ${BASE}`);
}

async function jsonFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = null;
  }
  return { status: res.status, text, data };
}

type CapturedPush = { at: number; raw: string; payload: Record<string, any> };

async function resetPushProbe(sw: any) {
  if (!sw) return;
  await sw.evaluate(() => {
    const g = globalThis as any;
    g.__snakePushProbe = [];
  });
}

async function installPushProbe(sw: any) {
  await sw.evaluate(() => {
    const g = globalThis as any;
    g.__snakePushProbe = [];
    if (!g.__snakePushProbeInstalled) {
      g.__snakePushProbeInstalled = true;
      self.addEventListener('push', (event: any) => {
        let text = null;
        try {
          text = event.data ? event.data.text() : null;
        } catch (e) {
          text = `ERR:${String((e as Error)?.message || e)}`;
        }
        g.__snakePushProbe.push({ at: Date.now(), text });
      });
    }
  });
}

async function getPushProbe(sw: any): Promise<{ at: number; text: string | null }[]> {
  if (!sw) return [];
  try {
    const entries = await sw.evaluate(() => {
      const g = globalThis as any;
      return Array.isArray(g.__snakePushProbe) ? g.__snakePushProbe : [];
    });
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

async function waitForPush(
  sw: any,
  predicate: (payload: Record<string, any>, raw: string) => boolean,
  timeout = 25000,
): Promise<CapturedPush | null> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const entries = await getPushProbe(sw);
    for (const entry of entries) {
      if (!entry.text) continue;
      try {
        const payload = JSON.parse(entry.text) as Record<string, any>;
        if (predicate(payload, entry.text)) return { at: entry.at, raw: entry.text, payload };
      } catch {
        // ignore malformed payloads in probe
      }
    }
    await sleep(300);
  }
  return null;
}

async function getPageServiceWorker(context: BrowserContext, page: Page): Promise<any> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const find = () => context.serviceWorkers().filter((w) => w.url().endsWith('/sw.js'));
  let workers = find();
  if (!workers.length) {
    await context.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => null);
    workers = find();
  }
  return workers.length ? workers[workers.length - 1] : null;
}

async function main() {
  requireIsolatedTestDatabase();
  const startedAt = new Date();
  const stamp = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  const ownerEmail = `smoke-mobile-owner-${stamp}@snake.local`;
  const ownerPassword = `SmokeOwner-${stamp}-Pass!`;
  const staffEmail = `smoke-mobile-staff-${stamp}@snake.local`;
  const staffPassword = `SmokeStaff-${stamp}-Pass!`;
  const productId = `smoke-product-${stamp}`;
  const productSlug = `smoke-product-${stamp}`;
  const productSku = `SMOKE-${stamp}`;
  const customerName = `Smoke Customer ${stamp}`;
  const customerEmail = `smoke.customer.${stamp}@example.test`;
  const customerAddress = `Smoke Street 123, Building 4, Smoke City`;
  const phone = `010${String(parseInt(stamp.slice(-7), 36) % 100000000).padStart(8, '0')}`;

  let profileDir = '';
  let mobileContext: BrowserContext | null = null;
  let browser: Browser | null = null;
  let desktopContext: BrowserContext | null = null;
  let publicContext: BrowserContext | null = null;
  let staffContext: BrowserContext | null = null;

  let ownerId = '';
  let staffId = '';
  let heroBaseline: Awaited<ReturnType<typeof prisma.homepageSection.findUnique>> = null;
  let websiteBaseline: Awaited<ReturnType<typeof prisma.storeSetting.findUnique>> = null;
  let notificationsBaseline: Awaited<ReturnType<typeof prisma.storeSetting.findUnique>> = null;

  const cleanupOrderIds: string[] = [];
  const cleanupNotificationIds: string[] = [];
  const cleanupAdminIds: string[] = [];

  async function restoreSettingRow(key: string, row: Awaited<ReturnType<typeof prisma.storeSetting.findUnique>>) {
    if (row) {
      const value = row.value === null ? Prisma.JsonNull : (row.value as Prisma.InputJsonValue);
      await prisma.storeSetting.upsert({
        where: { key },
        create: { key, group: row.group, value, updatedBy: row.updatedBy },
        update: { group: row.group, value, updatedBy: row.updatedBy },
      });
    } else {
      await prisma.storeSetting.deleteMany({ where: { key } });
    }
  }

  async function cleanup() {
    try {
      if (heroBaseline) {
        await prisma.homepageSection.update({
          where: { id: heroBaseline.id },
          data: {
            key: heroBaseline.key,
            type: heroBaseline.type,
            name: heroBaseline.name,
            position: heroBaseline.position,
            visible: heroBaseline.visible,
            draftContent: heroBaseline.draftContent as Prisma.InputJsonValue,
            publishedContent:
              heroBaseline.publishedContent === null
                ? Prisma.DbNull
                : (heroBaseline.publishedContent as Prisma.InputJsonValue),
            publishedAt: heroBaseline.publishedAt,
            updatedBy: heroBaseline.updatedBy,
          },
        });
      }
    } catch (e) {
      console.error('cleanup hero failed', e);
    }
    try {
      await restoreSettingRow('group:website', websiteBaseline);
    } catch (e) {
      console.error('cleanup website setting failed', e);
    }
    try {
      await restoreSettingRow('group:notifications', notificationsBaseline);
    } catch (e) {
      console.error('cleanup notifications setting failed', e);
    }
    try {
      const adminIds = [ownerId, staffId, ...cleanupAdminIds].filter(Boolean);
      if (adminIds.length) {
        await prisma.contentRevision.deleteMany({ where: { createdBy: { in: adminIds } } });
        await prisma.activityLog.deleteMany({ where: { adminId: { in: adminIds } } });
        await prisma.notificationRead.deleteMany({ where: { adminId: { in: adminIds } } });
        await prisma.notificationPreference.deleteMany({ where: { adminId: { in: adminIds } } });
        await prisma.pushSubscription.deleteMany({ where: { adminId: { in: adminIds } } });
        await prisma.rateLimitBucket.deleteMany({
          where: {
            OR: adminIds.flatMap((id) => [{ key: { contains: id } }]),
          },
        });
      }
    } catch (e) {
      console.error('cleanup admin child rows failed', e);
    }
    try {
      const orderIds = cleanupOrderIds.filter(Boolean);
      const notifOr: Prisma.NotificationWhereInput[] = [
        { type: 'TEST_NOTIFICATION', createdAt: { gte: startedAt } },
      ];
      if (cleanupNotificationIds.length) notifOr.push({ id: { in: cleanupNotificationIds } });
      if (orderIds.length) notifOr.push({ relatedOrderId: { in: orderIds } });
      notifOr.push({ relatedProductId: productId });
      await prisma.notification.deleteMany({ where: { OR: notifOr } });
    } catch (e) {
      console.error('cleanup notifications failed', e);
    }
    try {
      const orderIds = cleanupOrderIds.filter(Boolean);
      if (orderIds.length) {
        await prisma.metaConversionEvent.deleteMany({
          where: { eventId: { in: orderIds.map((id) => `purchase_${id}`) } },
        });
        await prisma.refund.deleteMany({ where: { orderId: { in: orderIds } } });
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      }
      const customer = await prisma.customer.findUnique({ where: { phone } });
      if (customer) {
        const remaining = await prisma.order.count({ where: { customerId: customer.id } });
        if (remaining === 0) await prisma.customer.delete({ where: { id: customer.id } });
      }
    } catch (e) {
      console.error('cleanup orders/customer failed', e);
    }
    try {
      await prisma.product.deleteMany({ where: { id: productId } });
    } catch (e) {
      console.error('cleanup product failed', e);
    }
    try {
      const adminIds = [ownerId, staffId, ...cleanupAdminIds].filter(Boolean);
      if (adminIds.length) {
        await prisma.adminUser.deleteMany({ where: { id: { in: adminIds } } });
      }
    } catch (e) {
      console.error('cleanup users failed', e);
    }
    for (const ctx of [mobileContext, desktopContext, publicContext, staffContext]) {
      if (ctx) await ctx.close().catch(() => undefined);
    }
    if (browser) await browser.close().catch(() => undefined);
    if (profileDir) {
      try {
        fs.rmSync(profileDir, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
    await prisma.$disconnect().catch(() => undefined);
  }

  try {
    await waitForServer();

    heroBaseline = await prisma.homepageSection.findUnique({ where: { key: 'hero' } });
    websiteBaseline = await prisma.storeSetting.findUnique({ where: { key: 'group:website' } });
    notificationsBaseline = await prisma.storeSetting.findUnique({ where: { key: 'group:notifications' } });
    ok(Boolean(heroBaseline), 'Hero baseline section exists for CMS smoke');

    const existingCustomer = await prisma.customer.findUnique({ where: { phone } });
    if (existingCustomer) throw new Error('Generated smoke phone collided with an existing customer');

    const product = await prisma.product.create({
      data: {
        id: productId,
        slug: productSlug,
        name: `SMOKE TEE ${stamp}`,
        nameAr: 'منتج اختبار',
        type: 'APPAREL',
        code: `SMK-${stamp}`,
        sizeLabel: 'M',
        sub: 'MOBILE SMOKE',
        blurb: 'Temporary product created by mobile smoke test.',
        price: 750,
        cost: new Prisma.Decimal('100.00'),
        sku: productSku,
        color: '#111111',
        accent: '#eeeeee',
        care: 'Temporary test product',
        images: '[]',
        frames: '[]',
        variants: '[]',
        active: true,
        status: 'ACTIVE',
        publishedAt: new Date(),
        lowStockLimit: 0,
        sizes: {
          create: [{ size: 'M', stock: 5, sku: `${productSku}-M`, active: true }],
        },
      },
    });
    ok(Boolean(product.id), 'Temporary in-stock product created');

    const owner = await prisma.adminUser.create({
      data: { email: ownerEmail, name: 'Smoke Mobile Owner', passwordHash: hashPassword(ownerPassword), role: 'OWNER', active: true },
    });
    ownerId = owner.id;
    cleanupAdminIds.push(ownerId);
    const staff = await prisma.adminUser.create({
      data: { email: staffEmail, name: 'Smoke Mobile Staff', passwordHash: hashPassword(staffPassword), role: 'ORDER_STAFF', active: true },
    });
    staffId = staff.id;
    cleanupAdminIds.push(staffId);
    ok(Boolean(ownerId && staffId), 'Temporary owner and staff admins created');

    // ----- Mobile persistent browser + login -----
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snake-mobile-smoke-'));
    const { defaultBrowserType: _defaultBrowserType, ...pixel } = devices['Pixel 7'];
    void _defaultBrowserType;
    mobileContext = await chromium.launchPersistentContext(profileDir, {
      ...pixel,
      headless: true,
      channel: 'chrome',
      args: ['--enable-features=PushMessaging', '--no-sandbox'],
    });
    await mobileContext.grantPermissions(['notifications'], { origin: BASE });
    const page = mobileContext.pages()[0] || (await mobileContext.newPage());
    page.setDefaultTimeout(15000);

    await page.goto(`${BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('.ad-login-foot button').click();
    await page.locator('input[type=email]').fill(ownerEmail);
    await page.locator('input[type=password]').fill(ownerPassword);
    await page.locator('button[type=submit]').click();
    let loggedIn = true;
    try {
      await page.waitForURL((u) => u.pathname === '/admin', { timeout: 30000 });
    } catch {
      loggedIn = false;
    }
    if (!loggedIn || new URL(page.url()).pathname === '/admin/login') {
      await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' }).catch(() => undefined);
    }
    await page.locator('.ad-side, .ad-mobile-nav').first().waitFor({ state: 'visible', timeout: 20000 });
    ok(new URL(page.url()).pathname === '/admin', 'Mobile login reaches admin dashboard', page.url());

    const ownerCookies = await mobileContext.cookies(BASE);
    const ownerCookieHeader = cookieHeader(ownerCookies);
    ok(ownerCookies.some((c) => c.name === 'snake_admin' && c.httpOnly), 'Admin session cookie is HttpOnly');
    ok(ownerCookies.some((c) => c.name === 'snake_admin' && c.sameSite === 'Lax'), 'Admin session cookie is SameSite=Lax');

    const viewportInfo = await page.evaluate(() => {
      const side = document.querySelector('.ad-side') as Element | null;
      const rect = side?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        mobileNav: Boolean(document.querySelector('.ad-mobile-nav')),
        sidebarLeft: rect ? Math.round(rect.left) : 0,
        sidebarRight: rect ? Math.round(rect.right) : 0,
      };
    });
    ok(viewportInfo.innerWidth <= 430 && viewportInfo.mobileNav, 'Mobile viewport shows mobile navigation', JSON.stringify(viewportInfo));
    ok(viewportInfo.sidebarLeft >= viewportInfo.innerWidth - 1 || viewportInfo.sidebarRight <= 1, 'Desktop sidebar is off-canvas on mobile', JSON.stringify(viewportInfo));
    ok(viewportInfo.scrollWidth <= viewportInfo.innerWidth + 1, 'Mobile dashboard does not overflow horizontally', JSON.stringify(viewportInfo));

    // ----- Admin mobile route audit: no page overflow, 5-tab nav, touch targets, no runtime errors -----
    const mobileAdminRoutes = [
      '/admin',
      '/admin/analytics',
      '/admin/orders',
      '/admin/products',
      '/admin/collections',
      '/admin/inventory',
      '/admin/customers',
      '/admin/abandoned-carts',
      '/admin/discounts',
      '/admin/newsletter',
      '/admin/drops',
      '/admin/scheduler',
      '/admin/content',
      '/admin/media',
      '/admin/lookbooks',
      '/admin/finance',
      '/admin/finance?tab=reports',
      '/admin/marketing',
      '/admin/automations',
      '/admin/store-control',
      '/admin/notifications',
      '/admin/integrations',
      '/admin/settings',
      '/admin/activity',
    ];
    const routePageErrors: string[] = [];
    const onRoutePageError = (err: Error) => routePageErrors.push(err.message);
    page.on('pageerror', onRoutePageError);
    for (const route of mobileAdminRoutes) {
      routePageErrors.length = 0;
      await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => undefined);
      await page.locator('.ad-top').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
      const expected = new URL(`${BASE}${route}`);
      const audit = await page.evaluate(() => {
        const nav = document.querySelector('.ad-mobile-nav') as HTMLElement | null;
        const navVisible = Boolean(nav && getComputedStyle(nav).display !== 'none');
        const navLinks = Array.from(document.querySelectorAll('.ad-mobile-nav .ad-mobile-link')) as HTMLElement[];
        const minNavHeight = navLinks.length ? Math.min(...navLinks.map((el) => el.getBoundingClientRect().height)) : 0;
        const topButtons = Array.from(document.querySelectorAll('.ad-top-btn, .ad-menu-btn, .ad-top-back')) as HTMLElement[];
        const minTopHeight = topButtons.length ? Math.min(...topButtons.map((el) => el.getBoundingClientRect().height)) : 44;
        const overflowingTables = Array.from(document.querySelectorAll('.ad-table-wrap')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.right > window.innerWidth + 1 || r.left < -1;
        }).length;
        return {
          pathname: window.location.pathname,
          search: window.location.search,
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          navVisible,
          navCount: navLinks.length,
          minNavHeight,
          minTopHeight,
          overflowingTables,
          hasTop: Boolean(document.querySelector('.ad-top')),
        };
      });
      const label = `Mobile route ${route}`;
      ok(
        audit.pathname === expected.pathname && (expected.search ? audit.search.includes(expected.search.slice(1)) : true),
        `${label} loads`,
        `${audit.pathname}${audit.search}`,
      );
      ok(audit.hasTop && audit.scrollWidth <= audit.innerWidth + 1, `${label} has no horizontal page overflow`, JSON.stringify(audit));
      ok(audit.navVisible && audit.navCount === 5, `${label} shows 5-tab mobile nav`, JSON.stringify(audit));
      ok(audit.minNavHeight >= 44 && audit.minTopHeight >= 44, `${label} has 44px touch targets`, JSON.stringify(audit));
      ok(audit.overflowingTables === 0, `${label} keeps tables within the viewport`, `overflowing=${audit.overflowingTables}`);
      ok(routePageErrors.length === 0, `${label} has no page errors`, routePageErrors.join(' | '));
    }
    page.off('pageerror', onRoutePageError);
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' }).catch(() => undefined);

    // ----- PWA manifest / icons / service worker / installability / offline fallback -----
    const manifestRes = await fetch(`${BASE}/admin.webmanifest`);
    const manifestText = await manifestRes.text();
    let manifest: Record<string, any> = {};
    try {
      manifest = JSON.parse(manifestText);
    } catch {
      manifest = {};
    }
    ok(manifestRes.status === 200, 'PWA manifest is served');
    ok((manifestRes.headers.get('cache-control') || '').includes('no-cache'), 'PWA manifest is no-cache', manifestRes.headers.get('cache-control') || '');
    ok(manifest.id === '/admin' && manifest.start_url === '/admin' && manifest.scope === '/admin', 'Manifest id/start_url/scope are /admin');
    ok(manifest.display === 'standalone' && Array.isArray(manifest.display_override), 'Manifest is standalone with display_override');
    ok(manifest.description && Array.isArray(manifest.categories) && manifest.categories.includes('business'), 'Manifest includes description/categories');
    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    const has192 = icons.some((i: any) => i.src === '/icons/admin-192.png' && i.sizes === '192x192' && i.type === 'image/png');
    const has512 = icons.some((i: any) => i.src === '/icons/admin-512.png' && i.sizes === '512x512' && i.type === 'image/png');
    const hasMaskable = icons.some((i: any) => i.src === '/icons/admin-maskable-512.png' && i.sizes === '512x512' && i.purpose === 'maskable');
    ok(has192 && has512 && hasMaskable, 'Manifest includes 192/512/maskable SNAKE Admin icons');
    ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3, 'Manifest includes admin shortcuts');

    const icon192 = Buffer.from(await (await fetch(`${BASE}/icons/admin-192.png`)).arrayBuffer());
    const icon512 = Buffer.from(await (await fetch(`${BASE}/icons/admin-512.png`)).arrayBuffer());
    const maskable512 = Buffer.from(await (await fetch(`${BASE}/icons/admin-maskable-512.png`)).arrayBuffer());
    ok(pngSize(icon192)?.width === 192 && pngSize(icon192)?.height === 192, '192px admin icon is valid PNG 192x192');
    ok(pngSize(icon512)?.width === 512 && pngSize(icon512)?.height === 512, '512px admin icon is valid PNG 512x512');
    ok(pngSize(maskable512)?.width === 512 && pngSize(maskable512)?.height === 512, 'Maskable admin icon is valid PNG 512x512');
    ok(sha256(icon512) !== sha256(maskable512), 'Maskable icon is distinct from standard icon');

    const swRes = await fetch(`${BASE}/sw.js`);
    const swText = await swRes.text();
    ok(swRes.status === 200 && swRes.headers.get('service-worker-allowed') === '/', '/sw.js allows root scope', swRes.headers.get('service-worker-allowed') || '');
    ok((swRes.headers.get('cache-control') || '').includes('no-store') || (swRes.headers.get('cache-control') || '').includes('no-cache'), '/sw.js is not cached', swRes.headers.get('cache-control') || '');
    ok(swText.includes('snake-admin-v2') && swText.includes('resolveNotificationUrl') && swText.includes('notificationclick'), 'Service worker v2 includes notification URL/click handling');

    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    const swInfo = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      for (let i = 0; i < 40 && reg.active?.state !== 'activated'; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return {
        scope: reg.scope,
        scriptURL: reg.active?.scriptURL || '',
        state: reg.active?.state || '',
        manifestHref: document.querySelector('link[rel="manifest"]')?.getAttribute('href') || '',
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '',
      };
    });
    ok(swInfo.state === 'activated' && swInfo.scriptURL.endsWith('/sw.js'), 'Admin service worker is registered and activated', JSON.stringify(swInfo));
    ok(swInfo.scope === `${BASE}/`, 'Service worker controls / scope', swInfo.scope);
    ok(swInfo.manifestHref === '/admin.webmanifest' && swInfo.themeColor === '#151714', 'Admin page links manifest and theme color');

    const sw = await getPageServiceWorker(mobileContext, page);
    ok(Boolean(sw), 'Playwright can access the active service worker');
    if (sw) await installPushProbe(sw);

    let installabilityErrors: any[] | null = null;
    try {
      const cdp = await mobileContext.newCDPSession(page);
      await cdp.send('Page.enable');
      const result = (await (cdp.send as unknown as (method: string) => Promise<{ installabilityErrors?: any[] }>)(
        'Page.getInstallabilityErrors',
      )) || { installabilityErrors: [] };
      installabilityErrors = result.installabilityErrors || [];
    } catch (e) {
      installabilityErrors = [{ errorId: `cdp-error:${String((e as Error)?.message || e)}` }];
    }
    ok(installabilityErrors.length === 0, 'Chrome installability criteria report no errors', JSON.stringify(installabilityErrors));

    // Offline fallback while service worker controls the page.
    let offlineTitle = '';
    try {
      await mobileContext.setOffline(true);
      await page.goto(`${BASE}/admin/orders`, { waitUntil: 'domcontentloaded', timeout: 12000 }).catch(() => undefined);
      offlineTitle = await page.title().catch(() => '');
    } finally {
      await mobileContext.setOffline(false).catch(() => undefined);
    }
    ok(offlineTitle.includes('غير متصل'), 'Offline admin navigation falls back to cached offline page', offlineTitle);
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });

    // ----- Push enable + caller-scoped test push -----
    await page.goto(`${BASE}/admin/notifications`, { waitUntil: 'networkidle' });
    await page.locator('[data-pref]').first().waitFor({ state: 'visible' });
    const prefCount = await page.locator('[data-pref]').count();
    ok(prefCount >= 7, 'Mobile notifications screen lists event preferences', `count=${prefCount}`);
    await page.locator('[data-push-action="enable"]').click();
    const subscription = await poll(async () => {
      const endpoint = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        return sub?.endpoint || null;
      });
      if (!endpoint) return null;
      const row = await prisma.pushSubscription.findFirst({ where: { adminId: ownerId, revokedAt: null } });
      return row ? row.id : null;
    }, 25000, 400);
    ok(Boolean(subscription), 'Enable push creates an active browser subscription stored server-side');
    const pushSub = subscription
      ? await prisma.pushSubscription.findUnique({ where: { id: subscription } })
      : null;
    ok(Boolean(pushSub && pushSub.adminId === ownerId && !pushSub.revokedAt), 'Push subscription belongs to the logged-in admin');
    if (pushSub) {
      const endpointHost = (() => {
        try {
          return new URL(pushSub.endpoint).host;
        } catch {
          return '';
        }
      })();
      ok(endpointHost.endsWith('fcm.googleapis.com') || endpointHost.endsWith('push.services.mozilla.com') || endpointHost.includes('.push.apple.com') || endpointHost.endsWith('.notify.windows.com'), 'Push subscription uses an allowed push service endpoint');
    }
    await page.locator('[data-push-action="test"]').waitFor({ state: 'visible' });
    await poll(async () => ((await page.locator('[data-push-action="test"]').isEnabled()) ? true : null), 8000, 250);
    await resetPushProbe(sw);
    await page.locator('[data-push-action="test"]').click();
    const testPush = await waitForPush(sw, () => true, 25000);
    ok(Boolean(testPush), 'Test push reaches the browser service worker');
    if (testPush) {
      const notificationId = String(testPush.payload.notificationId || '');
      if (notificationId) cleanupNotificationIds.push(notificationId);
      const testNotif = notificationId ? await prisma.notification.findUnique({ where: { id: notificationId } }) : null;
      ok(Boolean(testNotif && testNotif.type === 'TEST_NOTIFICATION'), 'Test push maps to a TEST_NOTIFICATION row');
      const testDelivery = notificationId
        ? await prisma.notificationDelivery.findFirst({ where: { notificationId, channel: 'PUSH', status: 'SENT' } })
        : null;
      ok(Boolean(testDelivery), 'Test push records NotificationDelivery PUSH SENT');
      ok(testPush.payload.url === '/admin/notifications', 'Test push click URL targets admin notifications');
      ok(testPush.payload.data && testPush.payload.data.sound === true, 'Test push includes sound preference in payload');
    }

    // ----- Helper functions for orders -----
    async function createTestOrder(label: string) {
      const res = await jsonFetch(`${BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE },
        body: JSON.stringify({
          customerName,
          phone,
          email: customerEmail,
          city: 'Cairo',
          address: customerAddress,
          notes: `Smoke order ${label}`,
          paymentMethod: 'INSTAPAY',
          items: [{ productId, size: 'M', qty: 1 }],
        }),
      });
      if (res.status !== 200 || !res.data?.ok) {
        throw new Error(`Order create failed (${res.status}): ${res.text.slice(0, 400)}`);
      }
      const orderId = String(res.data.orderId || '');
      const number = String(res.data.number || '');
      if (!orderId || !number) throw new Error('Order create response missing id/number');
      cleanupOrderIds.push(orderId);
      return { orderId, number, total: Number(res.data.total || 0) };
    }

    async function waitOrder(orderId: string, predicate: (order: Awaited<ReturnType<typeof prisma.order.findUnique>>) => boolean, timeout = 20000) {
      return poll(async () => {
        const row = await prisma.order.findUnique({ where: { id: orderId } });
        return row && predicate(row) ? row : null;
      }, timeout, 250);
    }

    async function trackOrder(number: string) {
      const res = await jsonFetch(`${BASE}/api/orders/track?id=${encodeURIComponent(number)}&phone=${encodeURIComponent(phone)}`);
      const order = (res.data?.order || null) as Record<string, any> | null;
      return { status: res.status, order, text: res.text };
    }

    function containsPii(text: string) {
      const compactPhone = phone.replace(/\D/g, '');
      return [customerName, customerEmail, customerAddress, phone, compactPhone, 'Smoke Street'].some((v) => v && text.includes(v));
    }

    // ----- Acceptance 2/3: real order creation push, safety, click URL -----
    await resetPushProbe(sw);
    const order1 = await createTestOrder('one');
    ok(Boolean(order1.orderId && order1.number), 'Real public order created for mobile push test');
    const newOrderPush = await waitForPush(sw, (p) => p.url === `/admin/orders/${order1.orderId}`, 30000);
    ok(Boolean(newOrderPush), 'Order creation delivers a real push to the service worker');
    if (newOrderPush) {
      const notificationId = String(newOrderPush.payload.notificationId || '');
      if (notificationId) cleanupNotificationIds.push(notificationId);
      ok(newOrderPush.payload.title.includes(order1.number), 'Order push title includes the order number');
      ok(newOrderPush.raw.includes(String(order1.total)), 'Order push body includes the order total');
      ok(!containsPii(newOrderPush.raw), 'Order push payload contains no customer PII', newOrderPush.raw.slice(0, 300));
      ok(newOrderPush.payload.url === `/admin/orders/${order1.orderId}`, 'Order push click URL is the exact admin order path');
      ok(newOrderPush.payload.data?.orderId === order1.orderId, 'Order push data identifies the order for click routing');
      const dbNotif = notificationId ? await prisma.notification.findUnique({ where: { id: notificationId } }) : null;
      ok(Boolean(dbNotif && dbNotif.type === 'NEW_ORDER' && dbNotif.relatedOrderId === order1.orderId), 'Order push maps to NEW_ORDER notification');
      const delivery = notificationId
        ? await prisma.notificationDelivery.findFirst({ where: { notificationId, channel: 'PUSH', status: 'SENT' } })
        : null;
      ok(Boolean(delivery && delivery.targetKey), 'Order push records a SENT NotificationDelivery');
    } else {
      ok(false, 'Order push title includes the order number');
      ok(false, 'Order push payload contains no customer PII');
      ok(false, 'Order push click URL is the exact admin order path');
      ok(false, 'Order push maps to NEW_ORDER notification');
      ok(false, 'Order push records a SENT NotificationDelivery');
    }

    const resolvedOrderUrl = newOrderPush
      ? await sw.evaluate((url: string) => (globalThis as any).resolveNotificationUrl(url), newOrderPush.payload.url)
      : '';
    const evilResolved = await sw.evaluate(() => (globalThis as any).resolveNotificationUrl('https://evil.example/admin/orders/abc'));
    const shopResolved = await sw.evaluate(() => (globalThis as any).resolveNotificationUrl('/shop'));
    ok(resolvedOrderUrl === `/admin/orders/${order1.orderId}`, 'Notification click resolver keeps same-origin admin order URL');
    ok(evilResolved === '/admin/notifications' && shopResolved === '/admin/notifications', 'Notification click resolver rejects external/non-admin URLs');

    // ----- Mobile order detail, quick confirm, fulfillment, tracking, ship, deliver -----
    await page.goto(`${BASE}${resolvedOrderUrl || `/admin/orders/${order1.orderId}`}`, { waitUntil: 'networkidle' });
    await page.locator('[data-order-detail]').waitFor({ state: 'visible' });
    ok((await page.locator('[data-order-detail]').getAttribute('data-order-number')) === order1.number, 'Push click target opens the correct order detail');
    ok(await page.locator('[data-quick-bar]').isVisible(), 'Mobile order detail shows sticky quick-action bar');

    const noteText = `Smoke internal note ${stamp}`;
    await page.locator('[data-note-input]').fill(noteText);
    await page.locator('[data-action="add-note"]').click();
    const noteSaved = await poll(async () => prisma.orderNote.findFirst({ where: { orderId: order1.orderId, body: noteText } }), 15000);
    ok(Boolean(noteSaved), 'Add Internal Notes saves an internal note from mobile');

    await resetPushProbe(sw);
    await page.locator('[data-action="start-payment-review"]').click();
    const payReviewOrder = await waitOrder(order1.orderId, (o) => Boolean(o && o.paymentStatus === 'UNDER_VERIFICATION'));
    ok(Boolean(payReviewOrder), 'Mobile order detail starts payment verification review');
    const payReviewPush = await waitForPush(sw, (p) => p.url === `/admin/orders/${order1.orderId}`, 20000);
    ok(Boolean(payReviewPush), 'Payment verification review triggers a push');
    if (payReviewPush) {
      const nid = String(payReviewPush.payload.notificationId || '');
      if (nid) cleanupNotificationIds.push(nid);
      const notif = nid ? await prisma.notification.findUnique({ where: { id: nid } }) : null;
      ok(Boolean(notif && notif.type === 'PAYMENT_VERIFICATION_REQUIRED'), 'Payment review push maps to PAYMENT_VERIFICATION_REQUIRED');
      ok(!containsPii(payReviewPush.raw), 'Payment verification push contains no customer PII');
    } else {
      ok(false, 'Payment review push maps to PAYMENT_VERIFICATION_REQUIRED');
      ok(false, 'Payment verification push contains no customer PII');
    }

    await page.goto(`${BASE}/admin/orders?paymentReview=1`, { waitUntil: 'networkidle' });
    const reviewCard = page.locator(`[data-order-card][data-order-number="${order1.number}"]`);
    await reviewCard.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
    ok(await reviewCard.first().isVisible().catch(() => false), 'Payment review filter lists the order on mobile');

    await page.goto(`${BASE}/admin/orders/${order1.orderId}`, { waitUntil: 'networkidle' });
    await page.locator('[data-order-detail]').waitFor({ state: 'visible' });
    const confirmBtn = page.locator('[data-quick-action="confirm"], [data-action="confirm-order"]').first();
    await confirmBtn.click();
    const confirmedOrder = await waitOrder(order1.orderId, (o) => Boolean(o && o.status === 'CONFIRMED'));
    ok(Boolean(confirmedOrder), 'Confirm Order works from mobile quick actions');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-order-detail]').waitFor({ state: 'visible' });
    ok((await page.locator('[data-order-detail]').getAttribute('data-order-status')) === 'CONFIRMED', 'Mobile detail reflects CONFIRMED status');

    // Desktop admin context shares the owner cookie and sees the mobile change.
    browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--no-sandbox'] });
    desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const state = await mobileContext.storageState();
    await desktopContext.addCookies(state.cookies);
    const desktopPage = await desktopContext.newPage();
    desktopPage.setDefaultTimeout(15000);
    await desktopPage.goto(`${BASE}/admin/orders?q=${encodeURIComponent(order1.number)}`, { waitUntil: 'networkidle' });
    const desktopRow = desktopPage.locator(`[data-order-row][data-order-number="${order1.number}"]`);
    await desktopRow.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
    const desktopStatus = await desktopRow.first().getAttribute('data-order-status').catch(() => null);
    ok(desktopStatus === 'CONFIRMED', 'Updated status appears in desktop admin orders', String(desktopStatus));
    await desktopPage.goto(`${BASE}/admin/orders/${order1.orderId}`, { waitUntil: 'networkidle' });
    await desktopPage.locator('[data-order-detail]').waitFor({ state: 'visible' });
    ok((await desktopPage.locator('[data-order-detail]').getAttribute('data-order-status')) === 'CONFIRMED', 'Desktop admin detail shows CONFIRMED status');

    const tracking1 = await trackOrder(order1.number);
    ok(tracking1.status === 200 && tracking1.order?.status === 'CONFIRMED', 'Customer tracking API reflects CONFIRMED status');

    // Confirm payment from mobile (dialog confirm), then fulfillment and shipping.
    page.once('dialog', (dialog) => {
      void dialog.accept();
    });
    await page.locator('[data-action="confirm-payment"]').click();
    const paidOrder = await waitOrder(order1.orderId, (o) => Boolean(o && o.paymentStatus === 'PAID'));
    ok(Boolean(paidOrder && paidOrder.collectedAt), 'Payment verification confirmation marks order PAID and records collection time');

    await page.locator('[data-fulfillment-select]').selectOption('PROCESSING');
    await page.locator('[data-action="save-fulfillment"]').click();
    const processingOrder = await waitOrder(order1.orderId, (o) => Boolean(o && o.fulfillmentStatus === 'PROCESSING'));
    ok(Boolean(processingOrder), 'Update Fulfillment Status saves PROCESSING from mobile');

    const trackingNumber = `SMK-TRK-${stamp}`.toUpperCase();
    await page.locator('[data-shipping-field="provider"]').fill('SmokeExpress');
    await page.locator('[data-shipping-field="tracking"]').fill(trackingNumber);
    await page.locator('[data-action="save-shipping"]').click();
    const trackingSaved = await waitOrder(
      order1.orderId,
      (o) => Boolean(o && o.shippingProvider === 'SmokeExpress' && o.trackingNumber === trackingNumber),
    );
    ok(Boolean(trackingSaved), 'Add Tracking Number saves provider and tracking number from mobile');

    await page.locator('[data-quick-action="ship"]').waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('[data-quick-action="ship"]').click();
    const shippedOrder = await waitOrder(order1.orderId, (o) => Boolean(o && o.status === 'SHIPPED'));
    ok(Boolean(shippedOrder), 'Mark as Shipped works from mobile quick bar');
    const trackingShipped = await trackOrder(order1.number);
    ok(
      trackingShipped.status === 200 &&
        trackingShipped.order?.status === 'SHIPPED' &&
        trackingShipped.order?.trackingNumber === trackingNumber,
      'Customer tracking API reflects SHIPPED status and tracking number',
    );

    // Customer tracking page UI check.
    publicContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const customerPage = await publicContext.newPage();
    await customerPage.goto(`${BASE}/track-order`, { waitUntil: 'networkidle' });
    await customerPage.locator('#tr-id').fill(order1.number);
    await customerPage.locator('#tr-phone').fill(phone);
    await customerPage.locator('form.st-form button[type="submit"]').click();
    const trackResult = customerPage.locator('[data-testid="track-result"]');
    await trackResult.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
    const trackText = (await trackResult.innerText().catch(() => '')) || '';
    ok(trackText.includes(order1.number) && trackText.includes(trackingNumber), 'Customer tracking page shows order and tracking number');

    await page.locator('[data-quick-action="deliver"]').waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('[data-quick-action="deliver"]').click();
    const deliveredOrder = await waitOrder(order1.orderId, (o) => Boolean(o && o.status === 'DELIVERED'));
    ok(Boolean(deliveredOrder), 'Mark as Delivered works from mobile quick bar');
    const trackingDelivered = await trackOrder(order1.number);
    ok(trackingDelivered.status === 200 && trackingDelivered.order?.status === 'DELIVERED', 'Customer tracking API reflects DELIVERED status');

    await page.reload({ waitUntil: 'networkidle' });
    const timelineItems = await page.locator('.ad-timeline-item').count();
    const events = await prisma.orderEvent.findMany({ where: { orderId: order1.orderId }, select: { type: true } });
    const eventTypes = new Set(events.map((e) => e.type));
    ok(timelineItems >= 4, 'Mobile order timeline renders order history', `items=${timelineItems}`);
    ok(
      eventTypes.has('STATUS_CHANGED') &&
        eventTypes.has('FULFILLMENT_CHANGED') &&
        eventTypes.has('SHIPPING_UPDATED') &&
        eventTypes.has('INTERNAL_NOTE'),
      'Order timeline records status, fulfillment, shipping, and internal note events',
      JSON.stringify([...eventTypes]),
    );

    // ----- Preferences suppress push for order 2, then cancel order 2 with reason -----
    await page.goto(`${BASE}/admin/notifications`, { waitUntil: 'networkidle' });
    const newOrderPref = page.locator('[data-pref="NEW_ORDER"]');
    await newOrderPref.waitFor({ state: 'visible' });
    if (await newOrderPref.isChecked()) await newOrderPref.uncheck();
    const prefOff = await poll(async () => {
      const row = await prisma.notificationPreference.findUnique({
        where: { adminId_eventType_channel: { adminId: ownerId, eventType: 'NEW_ORDER', channel: 'PUSH' } },
      });
      return row && row.enabled === false ? row : null;
    }, 15000);
    ok(Boolean(prefOff), 'NEW_ORDER push preference can be disabled on mobile');

    await resetPushProbe(sw);
    const order2 = await createTestOrder('two');
    ok(Boolean(order2.orderId), 'Second temporary order created for preference/cancel test');
    await sleep(3500);
    const probeAfterOrder2 = await getPushProbe(sw);
    const order2Pushes = probeAfterOrder2
      .map((e) => {
        try {
          return JSON.parse(e.text || '{}') as Record<string, any>;
        } catch {
          return null;
        }
      })
      .filter((p): p is Record<string, any> => Boolean(p && p.url === `/admin/orders/${order2.orderId}`));
    ok(order2Pushes.length === 0, 'Disabled NEW_ORDER preference suppresses push delivery');
    const order2NewNotif = await prisma.notification.findUnique({
      where: { dedupeKey: `new-order:${order2.orderId}` },
      include: { deliveries: true },
    });
    if (order2NewNotif) cleanupNotificationIds.push(order2NewNotif.id);
    ok(Boolean(order2NewNotif), 'Suppressed order still creates its in-app notification');
    ok(
      !order2NewNotif?.deliveries.some((d) => d.channel === 'PUSH' && d.status === 'SENT'),
      'Suppressed order has no PUSH SENT delivery',
    );

    await page.goto(`${BASE}/admin/notifications`, { waitUntil: 'networkidle' });
    const newOrderPref2 = page.locator('[data-pref="NEW_ORDER"]');
    await newOrderPref2.waitFor({ state: 'visible' });
    if (!(await newOrderPref2.isChecked())) await newOrderPref2.check();
    const prefOn = await poll(async () => {
      const row = await prisma.notificationPreference.findUnique({
        where: { adminId_eventType_channel: { adminId: ownerId, eventType: 'NEW_ORDER', channel: 'PUSH' } },
      });
      return row && row.enabled === true ? row : null;
    }, 15000);
    ok(Boolean(prefOn), 'NEW_ORDER push preference can be re-enabled on mobile');

    await page.goto(`${BASE}/admin/orders/${order2.orderId}`, { waitUntil: 'networkidle' });
    await page.locator('[data-order-detail]').waitFor({ state: 'visible' });
    await resetPushProbe(sw);
    await page.locator('[data-quick-action="cancel"]').click();
    await page.locator('[data-cancel-reason]').waitFor({ state: 'visible' });
    const confirmCancelBtn = page.locator('[data-confirm-cancel]');
    ok(await confirmCancelBtn.isDisabled(), 'Cancel modal requires a reason before enabling confirmation');
    const cancelReason = `Smoke cancellation ${stamp}`;
    await page.locator('[data-cancel-reason]').fill(cancelReason);
    ok(await confirmCancelBtn.isEnabled(), 'Cancel modal enables confirmation after reason is entered');
    await confirmCancelBtn.click();
    const cancelledOrder = await waitOrder(order2.orderId, (o) => Boolean(o && o.status === 'CANCELLED'));
    ok(Boolean(cancelledOrder && cancelledOrder.cancelReason === cancelReason), 'Cancel Order works from mobile with a reason');
    const cancelPush = await waitForPush(sw, (p) => p.url === `/admin/orders/${order2.orderId}`, 20000);
    ok(Boolean(cancelPush), 'Order cancellation triggers a real push');
    if (cancelPush) {
      const nid = String(cancelPush.payload.notificationId || '');
      if (nid) cleanupNotificationIds.push(nid);
      const notif = nid ? await prisma.notification.findUnique({ where: { id: nid } }) : null;
      ok(Boolean(notif && notif.type === 'ORDER_CANCELLED'), 'Cancellation push maps to ORDER_CANCELLED');
      ok(!containsPii(cancelPush.raw), 'Cancellation push contains no customer PII');
      ok(cancelPush.payload.url === `/admin/orders/${order2.orderId}`, 'Cancellation push click URL points to the cancelled order');
    } else {
      ok(false, 'Cancellation push maps to ORDER_CANCELLED');
      ok(false, 'Cancellation push contains no customer PII');
    }
    const variantAfterCancel = await prisma.sizeStock.findUnique({ where: { productId_size: { productId, size: 'M' } } });
    ok(variantAfterCancel?.stock === 4, 'Cancelling order restores its stock', `stock=${variantAfterCancel?.stock}`);
    const trackingCancelled = await trackOrder(order2.number);
    ok(trackingCancelled.status === 200 && trackingCancelled.order?.status === 'CANCELLED', 'Customer tracking API reflects CANCELLED status');

    // ----- Security: unauth, forbidden role, cross-origin mutation, revoked sessions -----
    const anonOrders = await jsonFetch(`${BASE}/api/admin/orders`);
    const anonContent = await jsonFetch(`${BASE}/api/admin/content`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'publishSection', id: heroBaseline?.id || '' }),
    });
    const anonPush = await jsonFetch(`${BASE}/api/admin/push`);
    const anonFinance = await jsonFetch(`${BASE}/api/admin/finance`);
    ok(anonOrders.status === 401 && anonPush.status === 401 && anonFinance.status === 401, 'Unauthenticated admin GET APIs return 401', `${anonOrders.status}/${anonPush.status}/${anonFinance.status}`);
    ok(anonContent.status === 401, 'Unauthenticated admin content mutation returns 401', String(anonContent.status));

    const crossOriginOrder = await jsonFetch(`${BASE}/api/admin/orders`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: ownerCookieHeader,
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify({ id: order1.orderId, status: 'CANCELLED' }),
    });
    const crossOriginContent = await jsonFetch(`${BASE}/api/admin/content`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: ownerCookieHeader,
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify({ action: 'publishSection', id: heroBaseline?.id || '' }),
    });
    ok(crossOriginOrder.status === 403 && crossOriginContent.status === 403, 'Cross-origin admin mutations are rejected with 403', `${crossOriginOrder.status}/${crossOriginContent.status}`);
    const orderStillDelivered = await prisma.order.findUnique({ where: { id: order1.orderId }, select: { status: true } });
    ok(orderStillDelivered?.status === 'DELIVERED', 'Cross-origin order mutation did not change the order');

    const pushPublicRes = await jsonFetch(`${BASE}/api/admin/push`, { headers: { Cookie: ownerCookieHeader } });
    const settingsRes = await jsonFetch(`${BASE}/api/admin/settings`, { headers: { Cookie: ownerCookieHeader } });
    ok(pushPublicRes.status === 200 && typeof (pushPublicRes.data as any)?.publicKey === 'string' && !pushPublicRes.text.includes('privateKey'), 'Push API exposes only public key, never private VAPID key');
    ok(!settingsRes.text.includes('secrets:vapid') && !settingsRes.text.includes('VAPID_PRIVATE_KEY'), 'Settings API does not expose stored secrets');

    staffContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const staffLogin = await staffContext.request.post(`${BASE}/api/admin/login`, {
      headers: { Origin: BASE },
      data: { email: staffEmail, password: staffPassword },
    });
    ok(staffLogin.status() === 200, 'Temporary ORDER_STAFF can log in');
    const staffOrders = await staffContext.request.get(`${BASE}/api/admin/orders`);
    const staffFinance = await staffContext.request.get(`${BASE}/api/admin/finance`);
    const staffContent = await staffContext.request.get(`${BASE}/api/admin/content`);
    const staffUsers = await staffContext.request.get(`${BASE}/api/admin/users`);
    ok(staffOrders.status() === 200, 'ORDER_STAFF can access permitted orders API');
    ok(staffFinance.status() === 403 && staffContent.status() === 403 && staffUsers.status() === 403, 'ORDER_STAFF is forbidden from finance/content/users admin APIs', `${staffFinance.status()}/${staffContent.status()}/${staffUsers.status()}`);

    const oldStaffCookie = cookieHeader(await staffContext.cookies(BASE));
    await staffContext.request.delete(`${BASE}/api/admin/login`, { headers: { Origin: BASE } });
    const afterLogout = await jsonFetch(`${BASE}/api/admin/orders`, { headers: { Cookie: oldStaffCookie } });
    ok(afterLogout.status === 401, 'Session cookie is rejected after logout', String(afterLogout.status));

    await staffContext.request.post(`${BASE}/api/admin/login`, {
      headers: { Origin: BASE },
      data: { email: staffEmail, password: staffPassword },
    });
    const activeStaffCookie = cookieHeader(await staffContext.cookies(BASE));
    const dummyP256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url');
    const dummyAuth = Buffer.alloc(16, 9).toString('base64url');
    const dummySub = await prisma.pushSubscription.create({
      data: {
        adminId: staffId,
        endpoint: `https://fcm.googleapis.com/fcm/send/smoke-revoke-${stamp}`,
        p256dh: dummyP256dh,
        auth: dummyAuth,
        userAgent: 'snake-mobile-smoke',
      },
    });
    const deactivate = await jsonFetch(`${BASE}/api/admin/users`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookieHeader, Origin: BASE, 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ id: staffId, active: false }),
    });
    ok(deactivate.status === 200, 'Owner can deactivate a staff admin', String(deactivate.status));
    const afterDeactivate = await jsonFetch(`${BASE}/api/admin/orders`, { headers: { Cookie: activeStaffCookie } });
    ok(afterDeactivate.status === 401, 'Deactivated admin session is revoked immediately', String(afterDeactivate.status));
    const revokedSub = await prisma.pushSubscription.findUnique({ where: { id: dummySub.id } });
    ok(Boolean(revokedSub?.revokedAt), 'Deactivation revokes push subscriptions');
    const revokedSessions = await prisma.adminSession.findMany({ where: { userId: staffId } });
    ok(revokedSessions.length > 0 && revokedSessions.every((s) => Boolean(s.revokedAt)), 'Deactivation revokes all admin sessions');

    const reactivate = await jsonFetch(`${BASE}/api/admin/users`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookieHeader, Origin: BASE, 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ id: staffId, active: true }),
    });
    ok(reactivate.status === 200, 'Owner can reactivate staff for role-change test');
    await staffContext.request.post(`${BASE}/api/admin/login`, {
      headers: { Origin: BASE },
      data: { email: staffEmail, password: staffPassword },
    });
    const roleChangeCookie = cookieHeader(await staffContext.cookies(BASE));
    const roleChange = await jsonFetch(`${BASE}/api/admin/users`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookieHeader, Origin: BASE, 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ id: staffId, role: 'CONTENT_EDITOR' }),
    });
    ok(roleChange.status === 200, 'Owner can change a staff role', String(roleChange.status));
    const afterRoleChange = await jsonFetch(`${BASE}/api/admin/orders`, { headers: { Cookie: roleChangeCookie } });
    ok(afterRoleChange.status === 401, 'Role change revokes existing admin sessions', String(afterRoleChange.status));
    const selfDeactivate = await jsonFetch(`${BASE}/api/admin/users`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookieHeader, Origin: BASE, 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ id: ownerId, active: false }),
    });
    ok(selfDeactivate.status === 400, 'Admin cannot deactivate their own account from this endpoint', String(selfDeactivate.status));

    // ----- CMS: mobile edit draft, gated preview, confirmed publish, public site -----
    publicContext = publicContext || (await browser.newContext({ viewport: { width: 390, height: 844 } }));
    const publicPage = await publicContext.newPage();
    publicPage.setDefaultTimeout(15000);
    const uniqueHeading = `SNAKE ${stamp.toUpperCase()}`;
    const uniqueDescription = `Mobile hero description ${stamp}`;
    const mobileHeroImage = '/img/shed/burgundy.webp';
    const announcementText = `Smoke homepage announcement ${stamp}`;

    async function publicHomeText(path = '/') {
      await publicPage.goto(`${BASE}${path}${path.includes('?') ? '&' : '?'}smoke=${Date.now()}`, { waitUntil: 'networkidle' });
      return publicPage.locator('body').innerText();
    }

    await page.goto(`${BASE}/admin/content?section=hero`, { waitUntil: 'networkidle' });
    await page.locator('[data-field="hero-title"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('[data-field="hero-title"]').fill(`${uniqueHeading}\nFORM AND\nFUNCTION.`);
    await page.locator('[data-field="hero-description"]').fill(uniqueDescription);
    await page.locator('[data-field="mobile-hero-image"]').fill(mobileHeroImage);
    await page.locator('[data-action="save-section-draft"]').click();
    const heroDraftSaved = await poll(async () => {
      const row = await prisma.homepageSection.findUnique({ where: { key: 'hero' } });
      const draft = row?.draftContent as Record<string, unknown> | undefined;
      return draft && draft.description === uniqueDescription && Array.isArray(draft.titleLines) && String(draft.titleLines[0]) === uniqueHeading
        ? row
        : null;
    }, 20000);
    ok(Boolean(heroDraftSaved), 'Mobile CMS saves hero heading/description/mobile image as draft');
    const publicBeforePublish = await publicHomeText('/');
    ok(!publicBeforePublish.includes(uniqueDescription) && !publicBeforePublish.includes(uniqueHeading), 'Unpublished hero draft is not visible on public site');

    const previewPage = await mobileContext.newPage();
    await previewPage.goto(`${BASE}/?preview=1`, { waitUntil: 'networkidle' });
    const previewBannerVisible = await previewPage.locator('[data-preview-banner]').isVisible().catch(() => false);
    const previewText = await previewPage.locator('body').innerText();
    ok(previewBannerVisible, 'Authenticated draft preview shows a preview banner');
    ok(previewText.includes(uniqueDescription) && previewText.includes(uniqueHeading), 'Authenticated preview shows draft hero content');
    await previewPage.close();

    const anonPreviewText = await publicHomeText('/?preview=1');
    const anonPreviewBanner = await publicPage.locator('[data-preview-banner]').count();
    ok(!anonPreviewText.includes(uniqueDescription) && anonPreviewBanner === 0, 'Anonymous preview request cannot see draft content');

    await page.locator('[data-section-key="hero"] [data-action="publish-section-draft"]').click();
    await page.locator('[data-confirm-action]').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('[data-confirm-action]').click();
    const heroPublished = await poll(async () => {
      const row = await prisma.homepageSection.findUnique({ where: { key: 'hero' } });
      const published = row?.publishedContent as Record<string, unknown> | undefined;
      return published && published.description === uniqueDescription && Array.isArray(published.titleLines) && String(published.titleLines[0]) === uniqueHeading
        ? row
        : null;
    }, 20000);
    ok(Boolean(heroPublished), 'Publishing hero draft requires confirmation and updates publishedContent');
    const publicAfterPublish = await publicHomeText('/');
    ok(publicAfterPublish.includes(uniqueDescription) && publicAfterPublish.includes(uniqueHeading), 'Published homepage changes appear on public site');
    const pictureSource = await publicPage.evaluate(() =>
      document.querySelector('.home-hero-media picture source[media*="760px"]')?.getAttribute('srcset') || '',
    );
    ok(pictureSource.includes('burgundy'), 'Public hero picture includes mobile hero source for <=760px', pictureSource);

    // Section visibility toggle publishes immediately and affects public site.
    await page.goto(`${BASE}/admin/content`, { waitUntil: 'networkidle' });
    await page.locator('[data-section-key="hero"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('[data-section-key="hero"] [data-action="toggle-section-visibility"]').click();
    await page.locator('[data-confirm-action]').click();
    const hiddenRow = await poll(async () => {
      const row = await prisma.homepageSection.findUnique({ where: { key: 'hero' } });
      return row && row.visible === false ? row : null;
    }, 20000);
    ok(Boolean(hiddenRow), 'Homepage section visibility can be toggled off after confirmation');
    const publicHidden = await publicHomeText('/');
    ok(!publicHidden.includes(uniqueHeading), 'Hidden homepage section disappears from public site');
    await page.locator('[data-section-key="hero"] [data-action="toggle-section-visibility"]').click();
    await page.locator('[data-confirm-action]').click();
    const shownRow = await poll(async () => {
      const row = await prisma.homepageSection.findUnique({ where: { key: 'hero' } });
      return row && row.visible === true ? row : null;
    }, 20000);
    ok(Boolean(shownRow), 'Homepage section visibility can be toggled back on');
    const publicShown = await publicHomeText('/');
    ok(publicShown.includes(uniqueHeading), 'Re-shown homepage section returns to public site');

    // Announcement draft -> gated preview -> confirmed publish.
    await page.goto(`${BASE}/admin/content`, { waitUntil: 'networkidle' });
    await page.locator('[data-announcement-editor]').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('[data-announcement-enabled]').check();
    await page.locator('[data-announcement-text]').fill(announcementText);
    await page.locator('[data-action="save-announcement"]').click();
    const annDraft = await poll(async () => {
      const row = await prisma.storeSetting.findUnique({ where: { key: 'group:website' } });
      const value = row?.value as Record<string, unknown> | undefined;
      return value && value.announcementDraftText === announcementText && value.announcementDraftEnabled === true ? row : null;
    }, 20000);
    ok(Boolean(annDraft), 'Mobile CMS saves announcement draft');
    const publicAnnBefore = await publicHomeText('/');
    ok(!publicAnnBefore.includes(announcementText), 'Announcement draft is not visible on public site');
    const previewAnnPage = await mobileContext.newPage();
    await previewAnnPage.goto(`${BASE}/?preview=1`, { waitUntil: 'networkidle' });
    const previewAnnText = await previewAnnPage.locator('body').innerText();
    ok(previewAnnText.includes(announcementText), 'Authenticated preview shows announcement draft');
    await previewAnnPage.close();

    await page.locator('[data-action="publish-announcement"]').click();
    await page.locator('[data-confirm-action]').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('[data-confirm-action]').click();
    const annPublished = await poll(async () => {
      const row = await prisma.storeSetting.findUnique({ where: { key: 'group:website' } });
      const value = row?.value as Record<string, unknown> | undefined;
      return value &&
        value.announcementText === announcementText &&
        value.announcementEnabled === true &&
        value.announcementDraftText === announcementText &&
        value.announcementDraftEnabled === true
        ? row
        : null;
    }, 20000);
    ok(Boolean(annPublished), 'Publishing announcement requires confirmation and updates published keys');
    const publicAnnAfter = await publicHomeText('/');
    ok(publicAnnAfter.includes(announcementText), 'Published announcement appears on public site');
    const revCount = await prisma.contentRevision.count({ where: { createdBy: ownerId } });
    ok(revCount >= 1, 'CMS draft/publish operations create content revisions', `count=${revCount}`);
    const logs = await prisma.activityLog.findMany({ where: { adminId: ownerId }, select: { action: true } });
    const actions = new Set(logs.map((l) => l.action));
    ok(
      actions.has('CONTENT_ANNOUNCEMENT_SAVED') && actions.has('CONTENT_ANNOUNCEMENT_PUBLISHED'),
      'CMS announcement operations are audit logged',
      JSON.stringify([...actions]),
    );
    ok(actions.has('CONTENT_SECTION_DRAFT_SAVED') || actions.has('CONTENT_SECTION_PUBLISHED'), 'CMS section draft/publish operations are audit logged', JSON.stringify([...actions]));
    ok(actions.has('ORDER_UPDATED') || actions.has('ORDER_STATUS_UPDATED') || actions.has('ADMIN_USER_UPDATED'), 'Admin actions are audit logged', JSON.stringify([...actions]));
  } catch (e) {
    failed += 1;
    results.push(`FAIL  Mobile smoke aborted - ${String((e as Error)?.stack || e).slice(0, 1200)}`);
    console.error(e);
  } finally {
    await cleanup();
    console.log(results.join('\n'));
    console.log(`\nMobile smoke completed: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
    if (failed > 0) process.exitCode = 1;
  }
}

void main();
