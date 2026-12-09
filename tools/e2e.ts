import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const prisma = new PrismaClient();
const results: string[] = [];
let failed = 0;

function ok(cond: boolean, label: string, extra = '') {
  if (cond) {
    results.push(`PASS  ${label}`);
  } else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' — ' + extra : ''}`);
  }
}

async function main() {
  const product = await prisma.product.findUnique({
    where: { slug: 'viper-hoodie' },
    include: { sizes: true },
  });
  if (!product) throw new Error('viper product missing');
  const size = 'L';
  const before = product.sizes.find((s) => s.size === size)?.stock ?? 0;

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const bad: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });

  // 1. PDP with preselected size
  await page.goto(`${BASE}/product/viper-hoodie?size=${size}`, { waitUntil: 'networkidle' });
  ok((await page.title()).includes('VIPER'), 'PDP title contains VIPER');
  const pressed = await page.locator('.st-size[aria-pressed="true"]').textContent();
  ok(!!pressed && pressed.trim().startsWith(size), 'size from ?size= is preselected', String(pressed));

  const pdpPrice = (await page.locator('.pdp-price').textContent()) || '';
  ok((pdpPrice.match(/EGP/g) || []).length === 1, 'PDP price shows EGP once', pdpPrice);

  const colorBtns = page.locator('.st-color');
  if ((await colorBtns.count()) > 1) {
    await colorBtns.nth(1).click();
    ok((await page.locator('.st-color[aria-pressed="true"]').count()) === 1, 'color selection works on PDP');
  }

  // 2. add to cart
  await page.getByRole('button', { name: 'ضيف للسلة' }).click();
  await page.waitForSelector('.st-ok');
  ok(true, 'add-to-cart confirmation appears');

  // 3. cart: qty and totals
  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  ok(await page.getByText('VIPER').first().isVisible(), 'cart contains VIPER');
  ok((await page.locator('.cart-color-dot').count()) >= 1, 'cart shows the selected color');
  const qty = page.locator('.st-qty span').first();
  ok((await qty.textContent()) === '1', 'cart qty starts at 1');
  await page.getByLabel('زود الكمية').click();
  ok((await qty.textContent()) === '2', 'qty + increments to 2');
  await page.getByLabel('قلل الكمية').click();
  ok((await qty.textContent()) === '1', 'qty - decrements to 1');
  const cartTotal = (await page.locator('.st-sum-total span').first().textContent()) || '';
  ok(cartTotal.includes('1,450'), 'cart subtotal 1,450', cartTotal);

  // 4. checkout
  await page.getByRole('link', { name: /كمّل الدفع/ }).click();
  await page.waitForURL('**/checkout');
  await page.fill('#co-name', 'أحمد تجريبي');
  await page.fill('#co-phone', '01012345678');
  await page.fill('#co-address', '١٢ شارع التحرير، الدقي، الدور الثالث');
  const payLabel = (await page.locator('.st-pay-opt').first().textContent()) || '';
  ok(payLabel.includes('60'), 'COD shows 60 EGP shipping for Cairo', payLabel.slice(0, 80));
  const submitText = (await page.getByRole('button', { name: /أكد الطلب/ }).textContent()) || '';
  ok(submitText.includes('1,510'), 'checkout total is 1,510 EGP', submitText);

  await page.getByRole('button', { name: /أكد الطلب/ }).click();
  await page.waitForURL('**/order/**', { timeout: 20000 });
  await page.waitForLoadState('networkidle');
  const orderText = (await page.locator('.st-order').innerText()) || '';
  ok(/SNK-\d{4}-/.test(orderText), 'order page shows order number');
  ok(orderText.includes('1,510'), 'order total 1,510 EGP');
  ok(orderText.includes('الدفع عند الاستلام'), 'order payment method COD');
  ok(orderText.includes('أحمد'), 'order shows customer name');

  const cartLeft = await page.evaluate(() => localStorage.getItem('snake_cart_v1'));
  ok(cartLeft === null || cartLeft === '[]', 'cart cleared after order', String(cartLeft));

  // 5. stock decrement
  const after = await prisma.sizeStock.findFirst({
    where: { productId: product.id, size },
  });
  ok((after?.stock ?? -1) === before - 1, `stock ${size} decremented ${before} -> ${after?.stock}`);

  // 6. validation: bad phone blocks submit
  await page.goto(`${BASE}/product/viper-hoodie`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^L / }).click();
  await page.getByRole('button', { name: 'ضيف للسلة' }).click();
  await page.waitForSelector('.st-ok');
  await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  await page.fill('#co-name', 'تست');
  await page.fill('#co-phone', '123');
  await page.fill('#co-address', 'شارع');
  await page.getByRole('button', { name: /أكد الطلب/ }).click();
  const err = await page.locator('.st-error').textContent();
  ok(!!err && err.includes('11'), 'invalid phone shows error', String(err));
  await page.evaluate(() => localStorage.removeItem('snake_cart_v1'));

  // 7. mobile: no horizontal overflow on every store page
  const mob = await context.newPage();
  await mob.setViewportSize({ width: 390, height: 844 });
  const adminPassword = (fs.readFileSync('.env', 'utf8').match(/ADMIN_PASSWORD="([^"]+)"/) || [])[1] || '';
  const latestOrder = await prisma.order.findFirst({ orderBy: { createdAt: 'desc' } });
  const viper = await prisma.product.findUnique({ where: { slug: 'viper-hoodie' } });
  if (!viper) throw new Error('viper missing');

  await mob.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await mob.evaluate((product) => {
    localStorage.setItem(
      'snake_cart_v1',
      JSON.stringify([
        {
          productId: product.id,
          slug: product.slug,
          name: product.name,
          nameAr: product.nameAr,
          size: 'L',
          price: product.price,
          qty: 1,
          image: JSON.parse(product.images)[0],
        },
      ])
    );
  }, viper);

  const pages = [
    ['/', 'home'],
    ['/shop', 'shop'],
    ['/product/viper-hoodie', 'pdp'],
    ['/cart', 'cart'],
    ['/checkout', 'checkout'],
    [`/order/${latestOrder?.id}`, 'order'],
  ] as const;
  for (const [path, label] of pages) {
    await mob.goto(BASE + path, { waitUntil: 'networkidle' });
    const w = await mob.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 390, `${label} has no horizontal overflow on 390px`, String(w));
  }

  // admin panel (after login) overflow
  await mob.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  if (await mob.locator('#admin-pw').count()) {
    await mob.fill('#admin-pw', adminPassword);
    await mob.click('button[type=submit]');
    await mob.waitForSelector('.st-admin', { timeout: 30000 });
  }
  const adminW = await mob.evaluate(() => document.documentElement.scrollWidth);
  ok(adminW <= 390, 'admin has no horizontal overflow on 390px', String(adminW));
  await mob.evaluate(() => localStorage.removeItem('snake_cart_v1'));

  ok(bad.length === 0, 'no HTTP >=400 responses', bad.join(' | '));
  ok(errors.length === 0, 'no console errors', errors.slice(0, 4).join(' | '));

  await browser.close();
  await prisma.$disconnect();

  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('E2E CRASH:', e);
  await prisma.$disconnect();
  process.exit(1);
});
