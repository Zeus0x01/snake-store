import { requireIsolatedTestDatabase } from '../tests/helpers/isolated-db';
import { chromium, type Browser } from 'playwright';
import { PrismaClient } from '@prisma/client';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const prisma = new PrismaClient();
const results: string[] = [];
let failed = 0;

function ok(cond: boolean, label: string, extra = '') {
  if (cond) results.push(`PASS  ${label}`);
  else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' - ' + extra : ''}`);
  }
}

async function go(
  page: import('playwright').Page,
  url: string,
  waitUntil: 'networkidle' | 'domcontentloaded' = 'networkidle',
) {
  const res = await page.goto(url, { waitUntil });
  await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 6000 }).catch(() => undefined);
  return res;
}

async function cleanupOrder(orderId: string | null) {
  if (!orderId) return;
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) return;
  await prisma.$transaction(async (tx) => {
    for (const it of order.items) {
      await tx.sizeStock.updateMany({
        where: { productId: it.productId, size: it.size },
        data: { stock: { increment: it.qty } },
      });
    }
    await tx.order.delete({ where: { id: order.id } });
  });
}

async function main() {
  requireIsolatedTestDatabase();
  let browser: Browser | null = null;
  let createdOrderId: string | null = null;
  let goodEmail = '';

  try {
    const product = await prisma.product.findUnique({
      where: { id: 'shed-zip' },
      include: { sizes: true },
    });
    const stockL = product?.sizes.find((s) => s.size === 'L')?.stock ?? 0;
    if (!product || product.price <= 0 || product.slug !== 'burgundy-double-zip-hoodie' || stockL < 1) {
      throw new Error('SKIPPED: shed-zip must be active, priced, slug burgundy-double-zip-hoodie and have L stock');
    }

    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // retained service routes
    for (const [path, needle] of [
      ['/about', 'المنتج أولًا'],
      ['/size-guide', '66×74'],
      ['/track-order', 'تتبّع الطلب'],
      ['/policies', 'الوضوح أولًا'],
    ] as const) {
      const res = await go(page, `${BASE}${path}`);
      const text = (await page.locator('body').textContent()) || '';
      ok(res?.status() === 200 && text.includes(needle), `${path} loads with expected content`, String(res?.status()));
    }

    // obsolete editorial routes are gone
    for (const path of ['/lookbook', '/campaigns', '/drops', '/journal', '/wishlist']) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      ok(res?.status() === 404, `${path} is retired`, String(res?.status()));
    }

    // native cursor is visible everywhere
    await go(page, `${BASE}/`);
    ok(
      (await page.evaluate(() => getComputedStyle(document.body).cursor)) !== 'none',
      'native cursor remains visible on home',
    );

    // newsletter API survives the visual rebuild
    goodEmail = `test${Date.now()}@example.com`;
    const good = await page.evaluate(async (email) => {
      const r = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return { status: r.status, body: await r.json() };
    }, goodEmail);
    ok(good.body?.ok === true, 'newsletter accepts a valid email', JSON.stringify(good.body));

    const bad = await page.evaluate(async () => {
      const r = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' }),
      });
      return { status: r.status, body: await r.json() };
    });
    ok(bad.status === 400 && bad.body?.ok !== true, 'newsletter rejects an invalid email', String(bad.status));

    // order tracking end-to-end (temporary test order on Burgundy Double-Zip Hoodie, cleaned up below)
    const phone = '01012345678';
    const created = await page.evaluate(async (ph) => {
      const r = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          customerName: 'اختبار متجر',
          phone: ph,
          city: 'القاهرة',
          address: '١٢ شارع التحرير، الدقي، الدور الثالث',
          paymentMethod: 'INSTAPAY',
          items: [{ productId: 'shed-zip', size: 'L', color: '#3B0E19', qty: 1 }],
        }),
      });
      return { status: r.status, body: await r.json() };
    }, phone);
    createdOrderId = created.body?.orderId || null;
    ok(
      created.body?.ok === true && !!created.body?.orderId,
      'test order created for tracking',
      JSON.stringify(created.body).slice(0, 120),
    );

    const tracked = await page.evaluate(
      async ({ id, ph }) => {
        const r = await fetch(`/api/orders/track?id=${encodeURIComponent(id)}&phone=${encodeURIComponent(ph)}`);
        return { status: r.status, body: await r.json() };
      },
      { id: String(created.body?.orderId || ''), ph: phone },
    );
    ok(
      tracked.body?.ok === true &&
        tracked.body?.order?.status === 'AWAITING_PAYMENT' &&
        tracked.body?.order?.paymentStatus === 'UNPAID' &&
        tracked.body?.order?.paymentMethod === 'INSTAPAY' &&
        tracked.body?.order?.items?.[0]?.name === 'Burgundy Double-Zip Hoodie',
      'track returns the pending InstaPay order',
      JSON.stringify(tracked.body).slice(0, 160),
    );

    const wrongPhone = await page.evaluate(async (id) => {
      const r = await fetch(`/api/orders/track?id=${encodeURIComponent(id)}&phone=01099999999`);
      return { status: r.status, body: await r.json() };
    }, String(created.body?.orderId || ''));
    ok(wrongPhone.status === 404, 'track rejects a mismatched phone', String(wrongPhone.status));

    // track page UI
    await go(page, `${BASE}/track-order`);
    await page.fill('#tr-id', String(created.body?.orderId || ''));
    await page.fill('#tr-phone', phone);
    await page.getByRole('button', { name: 'تتبّع الطلب' }).click();
    await page.waitForSelector('[data-testid="track-result"]', { timeout: 5000 }).catch(() => undefined);
    ok(await page.locator('[data-testid="track-result"]').isVisible().catch(() => false), 'track page shows the timeline');

    ok(errors.length === 0, 'no page errors during store test', errors.join(' | '));
  } finally {
    await cleanupOrder(createdOrderId);
    if (goodEmail) await prisma.newsletter.deleteMany({ where: { email: goodEmail } }).catch(() => undefined);
    await browser?.close();
    await prisma.$disconnect();
  }

  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
