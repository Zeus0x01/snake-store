import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOTS = 'tools/shots';
const results: string[] = [];
let failed = 0;

function ok(cond: boolean, label: string, extra = '') {
  if (cond) results.push(`PASS  ${label}`);
  else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' - ' + extra : ''}`);
  }
}

async function overflow(page: import('playwright').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

async function settleImages(page: import('playwright').Page) {
  await page.evaluate(async () => {
    const images = Array.from(document.images);
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) return resolve();
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
            window.setTimeout(resolve, 4000);
          }),
      ),
    );
  });
}

function norm(s: string) {
  return s.replace(/\d+/g, '').replace(/\s+/g, ' ').trim();
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();

  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'no-preference',
  });
  const page = await desktop.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  const errors: string[] = [];
  const bad: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });

  /* ---------------- home desktop ---------------- */
  const homeRes = await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.home-hero-title');
  await page.waitForTimeout(500);
  ok(homeRes?.status() === 200, 'home loads');
  ok(await page.locator('.home-hero-title').isVisible(), 'campaign hero is visible');
  ok(
    /NOT MADE\s*TO FOLLOW/i.test((await page.locator('.home-hero-title').innerText()) || ''),
    'hero carries the campaign statement',
  );
  ok((await page.locator('.home-piece').count()) === 2, 'home features two real products');
  const homeText = (await page.locator('body').innerText()) || '';
  ok(/VIPER/.test(homeText) && /COLD BLOOD/.test(homeText), 'home shows the launch product names');
  ok(/NO LOGOS\./.test(homeText), 'home has a short brand statement');
  ok((await page.locator('.home-final').count()) === 1, 'home ends with a final CTA before the footer');
  ok((await page.locator('.app').count()) === 0, 'old feed shell is gone');
  ok(!/LOOKBOOK|JOURNAL|CAMPAIGNS|DROP 02|NEWSLETTER|STAY IN THE LOOP/i.test(homeText), 'obsolete editorial sections are gone');
  ok((await page.locator('.home .st-nav-desktop > a').count()) === 3, 'desktop nav has exactly three links');
  const navText = (await page.locator('.home .st-nav-desktop > a').allTextContents()).map(norm);
  ok(navText.join('|') === 'SHOP|ABOUT|CART', 'desktop nav is SHOP / ABOUT / CART', navText.join('|'));
  ok((await page.locator('.home .st-mobile-bar').isVisible()) === false, 'mobile bar is hidden on desktop');
  ok(!(await overflow(page)), 'home has no horizontal overflow at 1440px');
  await page.screenshot({ path: `${SHOTS}/home-desktop-hero.png` });
  await page.locator('.home-piece-media img').first().scrollIntoViewIfNeeded();
  await settleImages(page);
  const heroOk = await page.locator('.home-hero-media img').evaluate((img) => {
    const i = img as HTMLImageElement;
    return i.complete && i.naturalWidth > 0;
  });
  ok(heroOk, 'campaign hero image loads from a real asset');
  const broken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((i) => i.getBoundingClientRect().width > 0 && i.complete && i.naturalWidth === 0)
      .map((i) => i.getAttribute('src')),
  );
  ok(broken.length === 0, 'no broken images on home', broken.join(' | '));
  await page.screenshot({ path: `${SHOTS}/home-desktop-full.png`, fullPage: true });

  /* ---------------- shop ---------------- */
  await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  ok((await page.locator('.shop-piece').count()) === 2, 'shop shows the two launch pieces');
  ok((await page.locator('.shop-grid select, .shop-grid button.shop-chip').count()) === 0, 'shop has no fake filters');
  ok((await page.locator('.shop-piece-cta').count()) === 2, 'each shop piece has a clear shop link');
  const shopBg = await page.locator('.st-shop').evaluate((el) => getComputedStyle(el).backgroundColor);
  const shopTitleColor = await page.locator('.shop-intro h1').evaluate((el) => getComputedStyle(el).color);
  ok(shopBg === 'rgb(0, 0, 0)', 'shop uses the dark home background', shopBg);
  ok(shopTitleColor === 'rgb(255, 255, 255)', 'shop headline uses white type', shopTitleColor);
  ok(!(await overflow(page)), 'shop has no horizontal overflow at 1440px');
  await page.screenshot({ path: `${SHOTS}/shop-desktop.png`, fullPage: true });

  /* ---------------- about ---------------- */
  await page.goto(`${BASE}/about`, { waitUntil: 'networkidle' });
  const aboutBg = await page.locator('.st-dark-page').evaluate((el) => getComputedStyle(el).backgroundColor);
  const aboutTitleColor = await page.locator('.lb-title').evaluate((el) => getComputedStyle(el).color);
  ok(aboutBg === 'rgb(0, 0, 0)', 'about uses the dark home background', aboutBg);
  ok(aboutTitleColor === 'rgb(255, 255, 255)', 'about headline uses white type', aboutTitleColor);
  await page.screenshot({ path: `${SHOTS}/about-desktop.png`, fullPage: true });

  /* ---------------- cart + checkout share the dark theme ---------------- */
  await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
  const cartBg = await page.locator('.st-dark-page').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(cartBg === 'rgb(0, 0, 0)', 'cart uses the dark background', cartBg);
  await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  const checkoutBg = await page.locator('.st-dark-page').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(checkoutBg === 'rgb(0, 0, 0)', 'checkout uses the dark background', checkoutBg);

  /* ---------------- PDP desktop ---------------- */
  await page.goto(`${BASE}/product/viper-hoodie`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.pdp-name');
  const pdpBg = await page.locator('.st-pdp-page').evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(pdpBg === 'rgb(0, 0, 0)', 'product page uses the dark background', pdpBg);
  const galleryBox = await page.locator('.pdp-gallery').boundingBox();
  const infoBox = await page.locator('.pdp-info').boundingBox();
  ok(!!galleryBox && !!infoBox && galleryBox.x < infoBox.x, 'gallery is on the left, purchase panel on the right');
  ok((await page.locator('.pdp-thumbs button').count()) === 3, 'gallery shows thumbnails for the real images');
  await page.locator('.pdp-main').click();
  ok(await page.locator('.pdp-main.is-zoomed').isVisible(), 'main product image zooms');
  await page.locator('.pdp-main').click();
  ok((await page.locator('.pdp-accordions details').count()) === 3, 'PDP has details, size guide, shipping accordions');
  ok((await page.locator('.pdp-price').innerText()).includes('EGP'), 'PDP shows the real price');
  ok((await page.locator('.st-size').count()) >= 3, 'PDP exposes size options with stock');
  const lButton = page.locator('.st-size', { hasText: 'L' }).first();
  const lText = (await lButton.innerText()) || '';
  const lStock = Number((lText.match(/(\d+)\s*LEFT/) || [])[1] || 9);
  await lButton.click();
  const maxLabel = (await page.locator('.pdp-qty-group .pdp-label-value').innerText()) || '';
  ok(
    maxLabel.includes(String(Math.min(9, lStock)).padStart(2, '0')),
    'quantity limit follows selected size stock',
    maxLabel,
  );
  const plusQty = page.getByLabel('زود الكمية');
  for (let i = 1; i < Math.min(9, lStock); i++) await plusQty.click();
  ok(
    Math.min(9, lStock) === 1 || (await plusQty.isDisabled()),
    'quantity + disables at the available stock',
  );
  await page.getByRole('button', { name: 'ضيف للسلة' }).click();
  await page.waitForSelector('.st-ok');
  ok(true, 'add-to-cart from the new PDP shows confirmation');
  await page.evaluate(() => localStorage.clear());
  await settleImages(page);
  const pdpBroken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((i) => i.getBoundingClientRect().width > 0 && i.complete && i.naturalWidth === 0)
      .map((i) => i.getAttribute('src')),
  );
  ok(pdpBroken.length === 0, 'no broken images on PDP', pdpBroken.join(' | '));
  await page.screenshot({ path: `${SHOTS}/pdp-desktop.png`, fullPage: true });

  /* ---------------- home mobile ---------------- */
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'no-preference',
  });
  const mob = await mobile.newPage();
  await mob.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  const mobErrors: string[] = [];
  mob.on('console', (m) => {
    if (m.type() === 'error') mobErrors.push(m.text());
  });
  mob.on('pageerror', (e) => mobErrors.push('pageerror: ' + e.message));

  await mob.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await mob.waitForTimeout(300);
  ok((await mob.locator('.home .st-nav-desktop').isVisible()) === false, 'desktop nav is hidden on mobile');
  ok(await mob.locator('.home .st-mobile-bar').isVisible(), 'mobile CART + MENU bar is visible');
  ok(!(await overflow(mob)), 'home has no horizontal overflow at 390px');
  await mob.screenshot({ path: `${SHOTS}/home-mobile-hero.png` });
  await mob.locator('.st-menu-btn').click();
  const menuText = (await mob.locator('.st-menu-panel a').allTextContents()).map(norm);
  ok(
    menuText.join('|') === 'SHOP|ABOUT|CONTACT',
    'mobile menu contains only Shop / About / Contact',
    menuText.join('|'),
  );
  await mob.screenshot({ path: `${SHOTS}/home-mobile-menu.png` });
  await mob.locator('.st-menu-btn').click();
  await mob.screenshot({ path: `${SHOTS}/home-mobile-full.png`, fullPage: true });

  /* ---------------- PDP mobile order ---------------- */
  await mob.goto(`${BASE}/product/viper-hoodie`, { waitUntil: 'networkidle' });
  await mob.waitForSelector('.pdp-name');
  const y = async (selector: string) => {
    const box = await mob.locator(selector).first().boundingBox();
    return box ? box.y + box.height : 0;
  };
  const galleryBottom = await y('.pdp-gallery');
  const headingTop = (await mob.locator('.pdp-heading').boundingBox())?.y ?? 0;
  const priceTop = (await mob.locator('.pdp-price-row').boundingBox())?.y ?? 0;
  const sizeTop = (await mob.locator('.pdp-group').nth(1).boundingBox())?.y ?? 0;
  const addTop = (await mob.locator('.pdp-buy').boundingBox())?.y ?? 0;
  const detailsTop = (await mob.locator('.pdp-accordions').boundingBox())?.y ?? 0;
  ok(galleryBottom <= headingTop, 'mobile PDP: images come before name');
  ok(headingTop < priceTop, 'mobile PDP: name comes before price');
  ok(priceTop < sizeTop, 'mobile PDP: price comes before size/colour');
  ok(sizeTop < addTop, 'mobile PDP: options come before add to cart');
  ok(addTop < detailsTop, 'mobile PDP: add to cart comes before details');
  ok(!(await overflow(mob)), 'PDP has no horizontal overflow at 390px');
  await mob.screenshot({ path: `${SHOTS}/pdp-mobile.png`, fullPage: true });

  /* ---------------- shop mobile ---------------- */
  await mob.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
  ok(!(await overflow(mob)), 'shop has no horizontal overflow at 390px');
  await mob.screenshot({ path: `${SHOTS}/shop-mobile.png`, fullPage: true });

  /* ---------------- reduced motion ---------------- */
  const reduced = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const rm = await reduced.newPage();
  await rm.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const lineAnim = await rm.locator('.home-hero-foot i').evaluate((el) => getComputedStyle(el).animationName);
  ok(lineAnim === 'none', 'reduced motion disables the hero scroll line animation', lineAnim);

  /* ---------------- narrow phone overflow ---------------- */
  const narrow = await browser.newContext({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  const np = await narrow.newPage();
  for (const path of ['/', '/shop', '/product/viper-hoodie']) {
    await np.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    const w = await np.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 321, `${path} has no horizontal overflow at 320px`, String(w));
  }

  ok(errors.length === 0, 'no console/page errors on desktop', errors.slice(0, 4).join(' | '));
  ok(mobErrors.length === 0, 'no console/page errors on mobile', mobErrors.slice(0, 4).join(' | '));
  ok(bad.length === 0, 'no failed HTTP responses', bad.join(' | '));

  await browser.close();
  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
