import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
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

const NAMES = [
  'Burgundy Double-Zip Hoodie',
  'Single-Zip Hoodie',
  'Burgundy Two-Piece Zip Set',
  'Brown Two-Piece Crop Set',
];

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await go(page, `${BASE}/`);
  const home = (await page.locator('body').innerText()) || '';
  ok(
    /SNAKE/.test(home) && NAMES.every((name) => home.includes(name)),
    'home renders all four catalog products',
  );
  ok((await page.locator('.home-piece').count()) === 4, 'home has exactly four product features');
  ok(
    !/Black Zip Hoodie|Grey Zip Hoodie|Navy Zip Hoodie/.test(home),
    'separate colour hoodie products are removed from home',
  );

  await go(page, `${BASE}/shop`);
  const shopText = (await page.locator('body').innerText()) || '';
  ok((await page.locator('.shop-piece').count()) === 4, 'shop has four product cards');
  ok(
    !/Black Zip Hoodie|Grey Zip Hoodie|Navy Zip Hoodie/.test(shopText),
    'shop groups single-zip hoodie colours under one product',
  );
  const singleZipCard = page.locator('.shop-piece').filter({ hasText: 'Single-Zip Hoodie' });
  ok(
    (await singleZipCard.count()) === 1 && (await singleZipCard.locator('.shop-piece-colors i').count()) === 3,
    'single-zip hoodie card shows three colour swatches',
  );

  const singleRes = await go(page, `${BASE}/product/single-zip-hoodie`);
  ok(singleRes?.status() === 200, 'single-zip hoodie PDP loads', String(singleRes?.status()));
  if (singleRes?.status() === 200) {
    ok((await page.locator('.pdp-name').innerText()) === 'Single-Zip Hoodie', 'single-zip PDP carries its name');
    ok((await page.locator('.st-color').count()) === 3, 'single-zip hoodie has three colour options');
    ok((await page.locator('.pdp-thumbs button').count()) === 3, 'single-zip gallery shows three colour photos');
    await page.locator('.st-color[aria-label="رمادي فاتح"]').click();
    const mainSrc = (await page.locator('.pdp-main').getAttribute('src')) || '';
    ok(mainSrc.includes('/img/shed/gray'), 'selecting grey shows the grey photo', mainSrc);
  }

  const retired = await browser.newPage();
  const oldRes = await retired.goto(`${BASE}/product/black-zip-hoodie`, { waitUntil: 'domcontentloaded' });
  ok(oldRes?.status() === 404, 'old separate colour product URL is retired', String(oldRes?.status()));
  await retired.close();

  await go(page, `${BASE}/product/burgundy-double-zip-hoodie`);
  await page.locator('.st-size').filter({ hasText: /^L/ }).first().click();
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await page.waitForSelector('.st-ok');
  ok(true, 'PDP add-to-cart executes');

  await go(page, `${BASE}/cart`);
  ok(
    await page.getByText('Burgundy Double-Zip Hoodie').first().isVisible(),
    'cart survives navigation',
  );
  ok((await page.getByRole('link', { name: 'اطلب بواتساب' }).count()) === 0, 'whatsapp order CTA is removed');

  await go(page, `${BASE}/checkout`);
  ok((await page.locator('.st-pay-opt').count()) === 1, 'checkout has one payment option');
  ok(((await page.locator('.st-pay-opt').innerText()) || '').includes('InstaPay'), 'checkout is InstaPay-only');

  await go(page, `${BASE}/admin`);
  const adminText = (await page.locator('body').textContent()) || '';
  ok(/SNAKE|دخول|لوحة التحكم/.test(adminText), 'admin page loads');

  ok(errors.length === 0, 'no page errors during smoke', errors.join(' | '));

  await browser.close();
  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
