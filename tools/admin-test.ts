import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const MUTATE = process.env.ADMIN_TEST_MUTATE === '1';
const TARGET_ID = 'single-zip-hoodie';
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

function envValue(key: string): string {
  if (!fs.existsSync('.env')) return '';
  const raw = fs.readFileSync('.env', 'utf8');
  const m = raw.match(new RegExp(`^${key}=(?:"([^"]*)"|'([^']*)'|([^\\r\\n]*))`, 'm'));
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

function money(n: number) {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(n))} EGP`;
}

async function main() {
  const adminPassword = envValue('ADMIN_PASSWORD');
  if (!adminPassword) throw new Error('ADMIN_PASSWORD missing in .env');
  const target = await prisma.product.findUnique({
    where: { id: TARGET_ID },
    include: { sizes: true },
  });
  if (!target) throw new Error(`${TARGET_ID} missing`);
  const originalPrice = target.price;
  const originalSizes = target.sizes.map((s) => `${s.size}:${s.stock}`).sort().join(',');
  const originalSnapshot = {
    name: target.name,
    nameAr: target.nameAr,
    type: target.type,
    code: target.code,
    sizeLabel: target.sizeLabel,
    sub: target.sub,
    blurb: target.blurb,
    price: target.price,
    color: target.color,
    accent: target.accent,
    badge: target.badge,
    hot: target.hot,
    active: target.active,
    care: target.care,
    images: target.images,
    frames: target.frames,
    variants: target.variants,
  };
  const originalVariants = JSON.parse(target.variants) as string[];
  const originalImages = JSON.parse(target.images) as string[];

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    if (await page.locator('#admin-pw').count()) {
      await page.fill('#admin-pw', adminPassword);
      await page.click('button[type=submit]');
      await page.waitForSelector('.st-admin', { timeout: 30000 });
    }
    ok((await page.locator('.ap-card').count()) === 4, 'admin dashboard lists four catalog products');
    const card = page.locator(`.ap-card[data-product-id="${TARGET_ID}"]`);
    ok((await card.count()) === 1, `product editor card exists for ${TARGET_ID}`);
    ok((await card.locator(`input[id="price-${TARGET_ID}"]`).count()) === 1, 'quick price input exists');

    await card.locator('details.ap-details summary').click();
    const variantsInput = card.locator(`input[id="variants-${TARGET_ID}"]`);
    ok((await variantsInput.count()) === 1, 'multi-colour variants input exists in admin editor');
    if ((await variantsInput.count()) === 1) {
      const rawVariants = await variantsInput.inputValue();
      const listed = rawVariants
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean);
      ok(
        listed.join('|') === originalVariants.map((v) => v.toLowerCase()).join('|'),
        'admin editor lists all single-zip colour hexes',
        rawVariants,
      );
    }

    await page.getByRole('tab', { name: /الطلبات/ }).click();
    ok((await page.locator('table tbody tr').count()) > 0, 'orders tab shows existing orders');
    await page.getByRole('tab', { name: /المنتجات/ }).click();
    await page.screenshot({ path: 'tools/shots/admin-desktop.png', fullPage: false });

    if (MUTATE) {
      const testPrice = originalPrice === 1234 ? 1235 : 1234;
      const priceInput = card.locator(`input[id="price-${TARGET_ID}"]`);
      await priceInput.fill(String(testPrice));
      const responsePromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'PATCH',
      );
      await card.getByRole('button', { name: 'حفظ السعر' }).click();
      const response = await responsePromise;
      ok(response.ok(), 'quick price PATCH succeeds');
      await page.waitForTimeout(250);

      await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
      const shopText = (await page.locator('body').innerText()) || '';
      ok(shopText.includes(money(testPrice)), 'new price appears on shop immediately', money(testPrice));
      await page.goto(`${BASE}/product/${target.slug}`, { waitUntil: 'networkidle' });
      const pdpText = (await page.locator('.pdp-price').innerText()) || '';
      ok(pdpText.includes(money(testPrice)), 'new price appears on PDP immediately', pdpText);

      await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
      const card2 = page.locator(`.ap-card[data-product-id="${TARGET_ID}"]`);
      await card2.locator(`input[id="price-${TARGET_ID}"]`).fill(String(originalPrice));
      const restorePromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'PATCH',
      );
      await card2.getByRole('button', { name: 'حفظ السعر' }).click();
      const restoreRes = await restorePromise;
      ok(restoreRes.ok(), 'restoring original price succeeds');
      await page.waitForTimeout(250);

      await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
      const restoredShop = (await page.locator('body').innerText()) || '';
      ok(
        originalPrice > 0
          ? restoredShop.includes(money(originalPrice))
          : restoredShop.includes('السعر قريبًا'),
        'restored price state appears on shop immediately',
      );

      // Saving the full editor with unchanged values must keep multi-colour
      // variants and all colour gallery photos intact.
      await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
      const card3 = page.locator(`.ap-card[data-product-id="${TARGET_ID}"]`);
      await card3.locator('details.ap-details summary').click();
      const fullSavePromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'PATCH',
      );
      await card3.getByRole('button', { name: 'حفظ كل التعديلات' }).click();
      const fullSaveRes = await fullSavePromise;
      const fullSaveBody = await fullSaveRes.json().catch(() => ({}));
      ok(
        fullSaveRes.ok() &&
          Array.isArray(fullSaveBody.product?.variants) &&
          fullSaveBody.product.variants.length === 3,
        'saving full editor preserves three colour variants',
        JSON.stringify(fullSaveBody.product?.variants),
      );
      const afterSave = await prisma.product.findUnique({ where: { id: TARGET_ID } });
      const afterImages = afterSave ? (JSON.parse(afterSave.images) as string[]) : [];
      const afterVariants = afterSave ? (JSON.parse(afterSave.variants) as string[]) : [];
      ok(
        afterImages.length === 3 && afterImages.join('|') === originalImages.join('|'),
        'saving full editor preserves all three colour photos',
        afterImages.join('|'),
      );
      ok(
        afterVariants.length === 3 &&
          afterVariants.map((v) => v.toLowerCase()).join('|') ===
            originalVariants.map((v) => v.toLowerCase()).join('|'),
        'saving full editor preserves the colour list',
        afterVariants.join('|'),
      );
    }

    ok(errors.length === 0, 'no console/page errors in admin flow', errors.slice(0, 4).join(' | '));
  } finally {
    if (MUTATE) {
      const current = await prisma.product.findUnique({
        where: { id: TARGET_ID },
        include: { sizes: true },
      });
      if (current) {
        const restore: Record<string, string | number | boolean | null> = {};
        for (const [key, value] of Object.entries(originalSnapshot)) {
          if (current[key as keyof typeof current] !== value) {
            restore[key] = value;
          }
        }
        if (Object.keys(restore).length > 0) {
          await prisma.product.update({ where: { id: TARGET_ID }, data: restore });
        }
        const nowSizes = current.sizes.map((s) => `${s.size}:${s.stock}`).sort().join(',');
        if (nowSizes !== originalSizes) {
          console.error('WARNING: sizes changed during admin test:', originalSizes, '->', nowSizes);
        }
      }
    }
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
