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
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // shop sort + filter
  await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.locator('select[aria-label="ترتيب القطع"]').selectOption('price-asc');
  await page.waitForTimeout(400);
  const firstName = await page.locator('.cat-item').first().locator('.cat-info h2 a').textContent();
  ok(/COLD BLOOD/.test(firstName || ''), 'shop sorts by price ascending', String(firstName));
  await page.getByRole('button', { name: 'تيشيرت' }).click();
  await page.waitForTimeout(400);
  ok((await page.locator('.cat-item').count()) === 2, 'shop filters tees only', String(await page.locator('.cat-item').count()));
  await page.getByRole('button', { name: 'الكل' }).click();
  await page.waitForTimeout(300);
  ok((await page.locator('.cat-item').count()) === 6, 'shop filter reset shows all');

  // home: size guide modal, color swatch into cart
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('ready'), undefined, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-feed-3d') === 'on', undefined, { timeout: 25000 });
  await page.evaluate(() => {
    const slide = document.querySelector('.slide') as HTMLElement;
    slide.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(1200);
  await page.locator('#sizeGuideBtn').click();
  await page.waitForTimeout(500);
  ok(await page.locator('#sizeGuide.show').isVisible().catch(() => false), 'size guide modal opens');
  await page.locator('#sizeGuideClose').click();
  await page.waitForTimeout(300);

  await page.locator('.slide.active [data-color]').nth(1).click();
  await page.locator('#sizes .size[data-size="L"]').click().catch(async () => {
    await page.locator('#sizes .size').first().click();
  });
  await page.locator('#cta').click();
  await page.waitForTimeout(350);
  const stored = await page.evaluate(() => localStorage.getItem('snake_cart_v1'));
  const lines = JSON.parse(stored || '[]') as { color?: string }[];
  ok(lines.length === 1 && lines[0].color === '#8E8B84', 'home order carries selected color', JSON.stringify(lines[0]?.color));

  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  ok((await page.locator('.cart-color-dot').count()) >= 1, 'cart shows home-selected color');
  const wa = page.getByRole('link', { name: 'اطلب بواتساب' });
  const waHref = await wa.getAttribute('href');
  ok(!!waHref && waHref.startsWith('https://wa.me/'), 'whatsapp order link present', String(waHref).slice(0, 50));

  // wishlist flow
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('ready'), undefined, { timeout: 15000 });
  await page.evaluate(() => localStorage.setItem('snake:wishlist', JSON.stringify(['molt-hoodie'])));
  await page.goto(`${BASE}/wishlist`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  ok(/MOLT/.test((await page.locator('.more-list').textContent()) || ''), 'wishlist page lists wished product');
  await page.getByRole('button', { name: /إزالة/ }).click();
  await page.waitForTimeout(400);
  ok(/المفضلة فاضية/.test((await page.locator('.st-empty').textContent().catch(() => '')) || ''), 'wishlist removal empties list');

  // admin shell loads
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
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
