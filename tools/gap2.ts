import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOTS = 'tools/shots';

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();

  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors: string[] = [];
  desktop.on('pageerror', (e) => errors.push(e.message));
  desktop.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await desktop.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(2600);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-hero.png` });

  await desktop.locator('.slide').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await desktop.waitForTimeout(1300);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-slide1.png` });

  await desktop.locator('.ed-campaign').scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(1300);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-campaign.png` });

  await desktop.locator('.ed-newsletter').scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(1100);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-newsletter.png` });

  await desktop.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(1200);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-shop.png` });

  await desktop.goto(`${BASE}/product/viper-hoodie`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(1200);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-pdp.png` });

  await desktop.evaluate(() => {
    localStorage.setItem(
      'snake_cart_v1',
      JSON.stringify([
        { productId: 'viper-hoodie', slug: 'viper-hoodie', name: 'VIPER', nameAr: 'هودي', size: 'L', color: '#242424', price: 1450, qty: 1, image: '/img/viper-hero.webp' },
      ]),
    );
  });
  await desktop.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(1000);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-cart.png` });

  await desktop.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(1000);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-checkout.png` });

  await desktop.goto(`${BASE}/lookbook`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(1200);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-lookbook.png` });

  await desktop.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(1200);
  await desktop.screenshot({ path: `${SHOTS}/g2-d-admin.png` });

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await mobile.waitForTimeout(2400);
  await mobile.screenshot({ path: `${SHOTS}/g2-m-hero.png` });

  await mobile.locator('.slide').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await mobile.waitForTimeout(1300);
  await mobile.screenshot({ path: `${SHOTS}/g2-m-slide1.png` });

  await mobile.goto(`${BASE}/product/viper-hoodie`, { waitUntil: 'networkidle' });
  await mobile.waitForTimeout(1200);
  await mobile.screenshot({ path: `${SHOTS}/g2-m-pdp.png` });

  await mobile.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await mobile.waitForTimeout(1200);
  await mobile.screenshot({ path: `${SHOTS}/g2-m-shop.png` });

  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
