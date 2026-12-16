import { chromium, type Browser } from 'playwright';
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

async function go(
  page: import('playwright').Page,
  url: string,
  waitUntil: 'networkidle' | 'domcontentloaded' = 'networkidle',
) {
  const res = await page.goto(url, { waitUntil });
  await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 6000 }).catch(() => undefined);
  return res;
}

function money(n: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(n));
}

function envValue(key: string): string {
  if (!fs.existsSync('.env')) return '';
  const raw = fs.readFileSync('.env', 'utf8');
  const m = raw.match(new RegExp(`^${key}=(?:"([^"]*)"|'([^']*)'|([^\\r\\n]*))`, 'm'));
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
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
  const product = await prisma.product.findUnique({
    where: { id: 'shed-zip' },
    include: { sizes: true },
  });
  if (!product) throw new Error('shed-zip product missing');
  if (product.slug !== 'burgundy-double-zip-hoodie') throw new Error('shed-zip slug drift');
  if (product.price <= 0) throw new Error('SKIPPED: shed-zip has no price (set it in admin before running checkout e2e)');
  const size = 'L';
  const before = product.sizes.find((s) => s.size === size)?.stock ?? 0;
  if (before < 1) throw new Error(`SKIPPED: shed-zip ${size} stock is ${before} (needs at least 1)`);

  const price = product.price;
  const total = price + 60;
  let browser: Browser | null = null;
  let createdOrderId: string | null = null;

  try {
    browser = await chromium.launch();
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
    await go(page, `${BASE}/product/${product.slug}?size=${size}`);
    ok((await page.title()).includes('Burgundy Double-Zip Hoodie'), 'PDP title contains the real product name');
    const pressed = await page.locator('.st-size[aria-pressed="true"]').textContent();
    ok(!!pressed && pressed.trim().startsWith(size), 'size from ?size= is preselected', String(pressed));

    const pdpPrice = (await page.locator('.pdp-price').textContent()) || '';
    ok((pdpPrice.match(/EGP/g) || []).length === 1, 'PDP price shows EGP once', pdpPrice);

    ok((await page.locator('.st-color').count()) === 0, 'single-colour product has no colour variants');

    // 2. add to cart
    await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
    await page.waitForSelector('.st-ok');
    ok(true, 'add-to-cart confirmation appears');

    // 3. cart: qty and totals
    await go(page, `${BASE}/cart`);
    ok(await page.getByText('Burgundy Double-Zip Hoodie').first().isVisible(), 'cart contains the product');
    const qty = page.locator('.st-qty span').first();
    ok((await qty.textContent()) === '1', 'cart qty starts at 1');
    await page.getByLabel('زيادة الكمية').click();
    ok((await qty.textContent()) === String(Math.min(2, before)), 'qty + increments', String(await qty.textContent()));
    await page.getByLabel('تقليل الكمية').click();
    ok((await qty.textContent()) === '1', 'qty - decrements to 1');
    const cartTotal = (await page.locator('.st-sum-total span').first().textContent()) || '';
    ok(cartTotal.includes(money(price)), `cart subtotal ${money(price)}`, cartTotal);

    // 4. checkout (InstaPay only, pending payment)
    await page.getByRole('link', { name: /متابعة الدفع/ }).click();
    await page.waitForURL('**/checkout');
    await page.fill('#co-name', 'أحمد تجريبي');
    await page.fill('#co-phone', '01012345678');
    await page.fill('#co-address', '١٢ شارع التحرير، الدقي، الدور الثالث');
    const payLabel = (await page.locator('.st-pay-opt').first().textContent()) || '';
    ok(payLabel.includes('InstaPay'), 'checkout offers InstaPay', payLabel.slice(0, 80));
    ok((await page.locator('.st-pay-opt').count()) === 1, 'checkout has exactly one payment option');
    const summary = (await page.locator('.st-summary').innerText()) || '';
    ok(summary.includes('60 EGP'), 'checkout shows 60 EGP Cairo shipping', summary.slice(0, 120));
    const submitButton = page.locator('form button[type="submit"]');
    const submitText = (await submitButton.textContent()) || '';
    ok(submitText.includes(money(total)), `checkout total is ${money(total)} EGP`, submitText);

    await submitButton.click();
    await page.waitForURL('**/order/**', { timeout: 20000 });
    await page.waitForLoadState('networkidle');
    createdOrderId = page.url().split('/').pop() || null;
    const orderText = (await page.locator('.st-order').innerText()) || '';
    ok(/SNK-\d{4}-/.test(orderText), 'order page shows order number');
    ok(orderText.includes(money(total)), `order total ${money(total)} EGP`);
    ok(orderText.includes('InstaPay'), 'order payment method is InstaPay');
    ok(orderText.includes('بانتظار الدفع'), 'order page shows pending payment status');
    ok(orderText.includes('أحمد'), 'order shows customer name');
    const payBox = (await page.locator('.st-pay-instapay').innerText().catch(() => '')) || '';
    ok(/InstaPay/i.test(payBox), 'order page shows InstaPay payment panel');
    const payAddress = (await page.locator('.st-pay-address code').textContent().catch(() => '')) || '';
    ok(payAddress.includes('@instapay'), 'order page shows copyable InstaPay address', payAddress);

    const cartLeft = await page.evaluate(() => localStorage.getItem('snake_cart_v1'));
    ok(cartLeft === null || cartLeft === '[]', 'cart cleared after order', String(cartLeft));

    // 5. stock decrement
    const after = await prisma.sizeStock.findUnique({
      where: { productId_size: { productId: product.id, size } },
    });
    ok((after?.stock ?? -1) === before - 1, `stock ${size} decremented ${before} -> ${after?.stock}`);

    // 6. validation: bad phone blocks submit
    await go(page, `${BASE}/product/${product.slug}`);
    await page.locator('.st-size').filter({ hasText: new RegExp(`^${size}`) }).first().click();
    await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
    await page.waitForSelector('.st-ok');
    await go(page, `${BASE}/checkout`);
    await page.fill('#co-name', 'اختبار');
    await page.fill('#co-phone', '123');
    await page.fill('#co-address', 'شارع الاختبار');
    await page.locator('form button[type="submit"]').click();
    const err = await page.locator('.st-error').textContent();
    ok(!!err && err.includes('11'), 'invalid phone shows error', String(err));
    await page.evaluate(() => localStorage.removeItem('snake_cart_v1'));

    // 7. mobile: no horizontal overflow on every store page
    const mob = await context.newPage();
    await mob.setViewportSize({ width: 390, height: 844 });
    const adminPassword = envValue('ADMIN_PASSWORD');
    const latestOrder = await prisma.order.findFirst({ orderBy: { createdAt: 'desc' } });
    const hoodie = await prisma.product.findUnique({ where: { id: 'shed-zip' } });
    if (!hoodie) throw new Error('shed-zip missing');

    await go(mob, `${BASE}/shop`);
    await mob.evaluate((p) => {
      localStorage.setItem(
        'snake_cart_v1',
        JSON.stringify([
          {
            productId: p.id,
            slug: p.slug,
            name: p.name,
            nameAr: p.nameAr,
            size: 'L',
            price: p.price,
            qty: 1,
            image: JSON.parse(p.images)[0],
          },
        ]),
      );
    }, hoodie);

    const pages = [
      ['/', 'home'],
      ['/shop', 'shop'],
      [`/product/${product.slug}`, 'pdp'],
      ['/cart', 'cart'],
      ['/checkout', 'checkout'],
      ...(latestOrder ? [[`/order/${latestOrder.id}`, 'order'] as const] : []),
    ] as const;
    for (const [path, label] of pages) {
      await go(mob, BASE + path);
      const w = await mob.evaluate(() => document.documentElement.scrollWidth);
      ok(w <= 390, `${label} has no horizontal overflow on 390px`, String(w));
    }

    // admin panel (after login) overflow + catalog editor cards
    await go(mob, `${BASE}/admin`);
    if (await mob.locator('#admin-pw').count()) {
      if (!adminPassword) throw new Error('ADMIN_PASSWORD missing in .env');
      await mob.fill('#admin-pw', adminPassword);
      await mob.click('button[type=submit]');
      await mob.waitForSelector('.st-admin', { timeout: 30000 });
    }
    ok((await mob.locator('.ap-overview').count()) === 1, 'admin lands on the overview dashboard');
    const adminOverviewW = await mob.evaluate(() => document.documentElement.scrollWidth);
    ok(adminOverviewW <= 390, 'admin overview has no horizontal overflow on 390px', String(adminOverviewW));
    await mob.getByRole('tab', { name: /الطلبات/ }).click();
    await mob.waitForSelector('.ap-orders');
    const adminOrdersW = await mob.evaluate(() => document.documentElement.scrollWidth);
    ok(adminOrdersW <= 390, 'admin orders CRM has no horizontal overflow on 390px', String(adminOrdersW));
    await mob.getByRole('tab', { name: /المنتجات/ }).click();
    await mob.waitForSelector('.ap-card');
    ok((await mob.locator('.ap-card').count()) === 4, 'admin shows four editable product cards');
    const adminW = await mob.evaluate(() => document.documentElement.scrollWidth);
    ok(adminW <= 390, 'admin products tab has no horizontal overflow on 390px', String(adminW));
    await mob.getByRole('tab', { name: /العملاء/ }).click();
    await mob.waitForSelector('.ap-customers');
    const adminCustomersW = await mob.evaluate(() => document.documentElement.scrollWidth);
    ok(adminCustomersW <= 390, 'admin customers tab has no horizontal overflow on 390px', String(adminCustomersW));
    await mob.evaluate(() => localStorage.removeItem('snake_cart_v1'));

    ok(bad.length === 0, 'no HTTP >=400 responses', bad.join(' | '));
    ok(errors.length === 0, 'no console errors', errors.slice(0, 4).join(' | '));
  } finally {
    await cleanupOrder(createdOrderId);
    await browser?.close();
    await prisma.$disconnect();
  }

  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('E2E CRASH:', e);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
