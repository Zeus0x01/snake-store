import { chromium } from 'playwright';

const BASE = 'http://localhost:3000';
const results: string[] = [];
let failed = 0;

function ok(cond: boolean, label: string, extra = '') {
  if (cond) results.push(`PASS  ${label}`);
  else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' - ' + extra : ''}`);
  }
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // new editorial routes
  for (const [path, needle] of [
    ['/lookbook', 'اللوكبوك'],
    ['/about', 'مفيش لوجو'],
    ['/campaigns', 'المدينة التقيلة'],
    ['/drops', 'DROP 02'],
    ['/size-guide', '66×74'],
    ['/track-order', 'طلبك فين'],
    ['/journal', 'المجلة.'],
  ] as const) {
    const res = await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    const text = (await page.locator('body').textContent()) || '';
    ok(res?.status() === 200 && text.includes(needle), `${path} loads with expected content`, String(res?.status()));
  }

  // custom cursor must only hide the native cursor on the home page
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  ok(
    (await page.evaluate(() => getComputedStyle(document.body).cursor)) === 'none',
    'custom cursor hides native cursor on home (desktop)',
  );
  await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  ok(
    (await page.evaluate(() => getComputedStyle(document.body).cursor)) !== 'none',
    'native cursor visible on store pages',
  );

  // newsletter API
  const goodEmail = `test${Date.now()}@example.com`;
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

  // order tracking end-to-end (creates a real test order)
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
        paymentMethod: 'COD',
        items: [{ productId: 'viper-hoodie', size: 'L', color: '#8E8B84', qty: 1 }],
      }),
    });
    return { status: r.status, body: await r.json() };
  }, phone);
  ok(created.body?.ok === true && !!created.body?.orderId, 'test order created for tracking', JSON.stringify(created.body).slice(0, 120));

  const tracked = await page.evaluate(
    async ({ id, ph }) => {
      const r = await fetch(`/api/orders/track?id=${encodeURIComponent(id)}&phone=${encodeURIComponent(ph)}`);
      return { status: r.status, body: await r.json() };
    },
    { id: String(created.body?.orderId || ''), ph: phone },
  );
  ok(
    tracked.body?.ok === true && tracked.body?.order?.status === 'PLACED' && tracked.body?.order?.items?.[0]?.color === '#8E8B84',
    'track returns the order with its color',
    JSON.stringify(tracked.body).slice(0, 160),
  );

  const wrongPhone = await page.evaluate(async (id) => {
    const r = await fetch(`/api/orders/track?id=${encodeURIComponent(id)}&phone=01099999999`);
    return { status: r.status, body: await r.json() };
  }, String(created.body?.orderId || ''));
  ok(wrongPhone.status === 404, 'track rejects a mismatched phone', String(wrongPhone.status));

  // track page UI
  await page.goto(`${BASE}/track-order`, { waitUntil: 'networkidle' });
  await page.fill('#tr-id', String(created.body?.orderId || ''));
  await page.fill('#tr-phone', phone);
  await page.getByRole('button', { name: 'تتبّع الطلب' }).click();
  await page.waitForTimeout(1200);
  ok(await page.locator('[data-testid="track-result"]').isVisible().catch(() => false), 'track page shows the timeline');

  ok(errors.length === 0, 'no page errors during store test', errors.join(' | '));

  await browser.close();
  console.log(results.join('\n'));
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
