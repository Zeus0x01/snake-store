import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const BASE = 'http://localhost:3000';
const OUT = '.superpowers/brainstorm/snake-colors/content';
const prisma = new PrismaClient();

async function main() {
  const adminPassword = (fs.readFileSync('.env', 'utf8').match(/ADMIN_PASSWORD="([^"]+)"/) || [])[1] || 'snake-admin';
  const latest = await prisma.order.findFirst({ orderBy: { createdAt: 'desc' } });
  const viper = await prisma.product.findUnique({ where: { slug: 'viper-hoodie' }, include: { sizes: true } });
  const lBefore = viper!.sizes.find((s) => s.size === 'L')!.stock;

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', async (r) => {
    if (r.url().includes('/api/admin')) {
      console.log('API', r.request().method(), r.url(), r.status(), (await r.text().catch(() => '')).slice(0, 120));
    }
  });

  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.fill('#admin-pw', adminPassword);
  await page.click('button[type=submit]');
  await page.waitForSelector('.st-admin', { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/admin-panel.png`, fullPage: true });

  const row = page.locator('.st-table tbody tr', { hasText: latest!.number });
  console.log('row count:', await row.count());
  await row.locator('select').selectOption('CONFIRMED');
  await page.waitForTimeout(1500);
  const dbAfter = await prisma.order.findUnique({ where: { id: latest!.id } });
  console.log('status:', dbAfter?.status, dbAfter?.status === 'CONFIRMED' ? 'OK' : 'FAIL', 'toast:', await page.locator('.st-toast').count());

  const stockInput = page
    .locator('.st-stock', { hasText: 'VIPER' })
    .getByRole('spinbutton', { name: 'L', exact: true });
  console.log('spin count:', await stockInput.count());
  await stockInput.fill(String(lBefore + 1));
  await stockInput.blur();
  let dbStock = null;
  for (let i = 0; i < 25; i++) {
    await page.waitForTimeout(200);
    dbStock = await prisma.sizeStock.findFirst({ where: { productId: viper!.id, size: 'L' } });
    if (dbStock?.stock === lBefore + 1) break;
  }
  console.log('stock:', dbStock?.stock, dbStock?.stock === lBefore + 1 ? 'OK' : 'FAIL');

  await stockInput.fill(String(lBefore));
  await stockInput.blur();
  await page.waitForTimeout(600);
  await row.locator('select').selectOption('PLACED');
  await page.waitForTimeout(600);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/mob-admin2.png`, fullPage: true });

  console.log('errors:', errors.length ? errors.join(' | ') : 'none');
  await browser.close();
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
