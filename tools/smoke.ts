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
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const home = (await page.locator('body').innerText()) || '';
  ok(/SNAKE/.test(home) && /VIPER/.test(home) && /COLD BLOOD/.test(home), 'home renders the launch pieces');
  ok((await page.locator('.home-piece').count()) === 2, 'home has exactly two product features');

  await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  ok((await page.locator('.shop-piece').count()) === 2, 'shop has two product cards');

  await page.goto(`${BASE}/product/viper-hoodie`, { waitUntil: 'networkidle' });
  await page.locator('.st-size', { hasText: 'L' }).first().click();
  await page.getByRole('button', { name: 'ضيف للسلة' }).click();
  await page.waitForSelector('.st-ok');
  ok(true, 'PDP add-to-cart executes');

  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  ok(await page.getByText('VIPER').first().isVisible(), 'cart survives navigation');
  const wa = page.getByRole('link', { name: 'اطلب بواتساب' });
  const waHref = await wa.getAttribute('href');
  ok(!!waHref && waHref.startsWith('https://wa.me/'), 'whatsapp order link is present', String(waHref).slice(0, 50));

  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  const adminText = (await page.locator('body').textContent()) || '';
  ok(/SNAKE|دخول|تسجيل|الأوردرات|الطلبات/.test(adminText), 'admin page loads');

  ok(errors.length === 0, 'no page errors during smoke', errors.join(' | '));

  await browser.close();
  console.log(results.join('\n'));
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
