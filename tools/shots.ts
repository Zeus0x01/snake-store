import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const BASE = 'http://localhost:3000';
const OUT = '.superpowers/brainstorm/snake-colors/content';
const prisma = new PrismaClient();

async function main() {
  const adminPassword = (fs.readFileSync('.env', 'utf8').match(/ADMIN_PASSWORD="([^"]+)"/) || [])[1] || 'snake-admin';
  const order = await prisma.order.findFirst({ orderBy: { createdAt: 'desc' } });
  const products = await prisma.product.findMany({ include: { sizes: true } });
  const viper = products.find((p) => p.slug === 'viper-hoodie')!;
  const tee = products.find((p) => p.slug === 'night-shift-tee')!;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  // PDP
  await page.goto(`${BASE}/product/viper-hoodie?size=L`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/mob-pdp.png`, fullPage: true });

  // seed cart then cart page
  await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await page.evaluate(
    ([a, b]) => {
      const lines = [
        {
          productId: a.id,
          slug: a.slug,
          name: a.name,
          nameAr: a.nameAr,
          size: 'L',
          price: a.price,
          qty: 1,
          image: JSON.parse(a.images)[0],
        },
        {
          productId: b.id,
          slug: b.slug,
          name: b.name,
          nameAr: b.nameAr,
          size: 'M',
          price: b.price,
          qty: 2,
          image: JSON.parse(b.frames)[0] || JSON.parse(b.images)[0],
        },
      ];
      localStorage.setItem('snake_cart_v1', JSON.stringify(lines));
    },
    [viper, tee]
  );
  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/mob-cart.png`, fullPage: true });

  await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/mob-checkout.png`, fullPage: true });

  // order page
  if (order) {
    await page.goto(`${BASE}/order/${order.id}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/mob-order.png`, fullPage: true });
  }

  // admin (desktop + mobile)
  const desk = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await desk.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  if (await desk.locator('#admin-pw').count()) {
    await desk.fill('#admin-pw', adminPassword);
    await desk.click('button[type=submit]');
    await desk.waitForLoadState('networkidle');
    await desk.waitForTimeout(900);
  }
  await desk.screenshot({ path: `${OUT}/store-admin2.png`, fullPage: true });
  console.log('admin heading:', await desk.locator('h1').first().textContent());

  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/mob-admin.png`, fullPage: true });

  // shop full page desktop
  await desk.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await desk.waitForTimeout(900);
  await desk.screenshot({ path: `${OUT}/shop-cat-full.png`, fullPage: true });

  console.log('order:', order?.number, order?.status, order?.total);
  console.log('console errors:', errors.length ? errors.join(' | ') : 'none');
  await browser.close();
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
