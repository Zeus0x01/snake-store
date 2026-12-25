import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOTS = 'tools/shots';
const prisma = new PrismaClient();
const results: string[] = [];
let failed = 0;

const CATALOG_IDS = [
  'shed-zip',
  'single-zip-hoodie',
  'burgundy-two-piece-zip-set',
  'brown-two-piece-crop-set',
];

function ok(cond: boolean, label: string, extra = '') {
  if (cond) results.push(`PASS  ${label}`);
  else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' - ' + extra : ''}`);
  }
}

function money(n: number) {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(n))} EGP`;
}

async function overflow(page: import('playwright').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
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

function parseList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const products = await prisma.product.findMany({
    where: { id: { in: CATALOG_IDS }, active: true },
    include: { sizes: true },
    orderBy: [{ hot: 'desc' }, { createdAt: 'asc' }],
  });
  const pricedProduct = products.find((p) => p.price > 0 && p.sizes.some((s) => s.stock > 0));
  const multiColorProduct = products.find((p) => parseList(p.variants).length > 1);
  const soonProduct = products.find((p) => p.price === 0 && parseList(p.variants).length <= 1);
  const brownSet = products.find((p) => p.id === 'brown-two-piece-crop-set');
  const heroProduct = products[0];
  if (!heroProduct) throw new Error('no active catalog products');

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
  const homeRes = await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.snake-loader');
  ok((await page.locator('.snake-loader').count()) === 1, 'brand loader appears on first load');
  const loaderLogo = page.locator('.snake-loader-mark');
  ok(
    (await loaderLogo.getAttribute('src')) === '/img/brand/snake-logo-white-mark.png',
    'loader shows the SNAKE logo',
  );
  const loaderAnim = await loaderLogo.evaluate((el) => getComputedStyle(el).animationName);
  ok(loaderAnim.includes('snake-loader-slither'), 'loader logo has the slither animation', loaderAnim);
  const loaderBg = await page.locator('.snake-loader').evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(loaderBg === 'rgb(5, 5, 5)', 'loader uses the dark brand background', loaderBg);
  await page.waitForTimeout(460);
  await page.screenshot({ path: `${SHOTS}/loader-desktop.png` });
  await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 6000 });
  ok((await page.locator('.snake-loader').count()) === 0, 'loader exits after the intro animation');
  await page.waitForLoadState('networkidle');
  await page.waitForSelector('.home-hero-title');
  await page.waitForTimeout(300);
  ok(homeRes?.status() === 200, 'home loads');
  ok(await page.locator('.home-hero-title').isVisible(), 'hero is visible');
  const heroMediaSrc = (await page.locator('.home-hero-media img').getAttribute('src')) || '';
  ok(
    heroMediaSrc.includes('/img/shed/burgundy-single'),
    'hero uses the dark burgundy single-zip photo',
    heroMediaSrc,
  );
  ok(
    /FORM AND\s+FUNCTION/i.test((await page.locator('.home-hero-title').innerText()) || ''),
    'hero carries the current statement',
  );
  ok((await page.locator('.home-piece').count()) === 4, 'home features all four catalog products');
  const homeText = (await page.locator('body').innerText()) || '';
  ok((await page.locator('.home-hero-note').count()) === 0, 'hero Arabic note is removed');
  ok(
    !homeText.includes('قطع أساسية بقصّات مدروسة وتفاصيل عملية'),
    'removed hero Arabic copy is not rendered',
  );
  const homeHints = page.locator('.home-piece-color-hint');
  ok((await homeHints.count()) === 4, 'every home product card has a colour hint link');
  if (multiColorProduct) {
    const multiCard = page.locator('.home-piece').filter({ hasText: multiColorProduct.name });
    const multiHint = multiCard.locator('.home-piece-color-hint');
    ok(
      (await multiHint.innerText()).includes('فيه ألوان تانية — دوس هنا'),
      'multi-colour home card invites visitors to see other colours',
    );
    ok(
      (await multiHint.getAttribute('href')) === `/product/${multiColorProduct.slug}`,
      'home colour hint opens the product page',
    );
  }
  const singleHomeCard = page.locator('.home-piece').filter({ hasText: heroProduct.name }).first();
  ok(
    (await singleHomeCard.locator('.home-piece-color-hint').innerText()).includes(
      'شوف التفاصيل والألوان — دوس هنا',
    ),
    'single-colour home card links to details and colours',
  );
  ok(
    products.every((p) => homeText.includes(p.name)),
    'home shows each real product name',
    products.map((p) => p.name).join(' | '),
  );
  ok(
    !/Black Zip Hoodie|Grey Zip Hoodie|Navy Zip Hoodie/.test(homeText),
    'separate colour hoodie products are not shown',
  );
  ok(
    homeText.includes('السعر قريبًا') || !soonProduct,
    'unpriced products show price soon on home',
  );
  ok(/LESS NOISE\./.test(homeText), 'home has the brand statement');
  ok((await page.locator('.home-final').count()) === 1, 'home ends with a final CTA before the footer');
  const finalMedia = page.locator('.home-final-media img');
  ok((await finalMedia.count()) === 1, 'final CTA includes a product photo like the hero');
  if ((await finalMedia.count()) === 1) {
    const finalSrc = (await finalMedia.getAttribute('src')) || '';
    ok(finalSrc.includes('/img/shed/burgundy.webp'), 'final CTA uses the burgundy hoodie photo', finalSrc);
    await page.locator('.home-final').scrollIntoViewIfNeeded();
    await settleImages(page);
    const finalLoaded = await finalMedia.evaluate((img) => {
      const i = img as HTMLImageElement;
      return i.complete && i.naturalWidth > 0;
    });
    ok(finalLoaded, 'final CTA burgundy photo loads');
    const finalFilter = await finalMedia.evaluate((el) => getComputedStyle(el).filter);
    ok(!/grayscale/.test(finalFilter), 'final CTA burgundy photo is not grayscaled', finalFilter);
    await page.screenshot({ path: `${SHOTS}/home-final-desktop.png` });
  }
  ok((await page.locator('.app').count()) === 0, 'old feed shell is gone');
  ok(!/VIPER|COLD BLOOD|SHED|LOOKBOOK|JOURNAL/i.test(homeText), 'obsolete product names and sections are gone');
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
  ok(heroOk, 'hero image loads from a supplied asset');
  const broken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((i) => i.getBoundingClientRect().width > 0 && i.complete && i.naturalWidth === 0)
      .map((i) => i.getAttribute('src')),
  );
  ok(broken.length === 0, 'no broken images on home', broken.join(' | '));
  const homeFilters = await page.locator('.home-piece-media img').evaluateAll((els) =>
    els.map((el) => getComputedStyle(el).filter),
  );
  ok(!homeFilters.some((f) => /grayscale/.test(f)), 'product images are not grayscaled', homeFilters.join(' | '));
  await page.screenshot({ path: `${SHOTS}/home-desktop-full.png`, fullPage: true });

  /* ---------------- shop ---------------- */
  await go(page, `${BASE}/shop`);
  await page.waitForTimeout(400);
  ok((await page.locator('.shop-piece').count()) === 4, 'shop shows the four catalog pieces');
  const shopText = (await page.locator('body').innerText()) || '';
  ok(
    shopText.includes('أربع قطع') && shopText.includes('بسوستة واحدة') && shopText.includes('بسوستتين'),
    'shop intro describes the grouped four-piece collection',
  );
  const singleZipCard = page.locator('.shop-piece').filter({ hasText: 'Single-Zip Hoodie' });
  ok(
    (await singleZipCard.count()) === 1 && (await singleZipCard.locator('.shop-piece-colors i').count()) === 3,
    'single-zip hoodie card carries three colour swatches',
  );
  ok((await page.locator('.shop-grid select, .shop-grid button.shop-chip').count()) === 0, 'shop has no fake filters');
  ok((await page.locator('.shop-piece-cta').count()) === 4, 'each shop piece has a clear shop link');
  const shopHints = page.locator('.shop-piece-color-hint');
  ok((await shopHints.count()) === 4, 'every shop product card has a colour hint link');
  if (multiColorProduct) {
    const shopMulti = page.locator('.shop-piece').filter({ hasText: multiColorProduct.name });
    const shopHint = shopMulti.locator('.shop-piece-color-hint');
    ok(
      (await shopHint.innerText()).includes('فيه ألوان تانية — دوس هنا'),
      'multi-colour shop card invites visitors to see other colours',
    );
    ok(
      (await shopHint.getAttribute('href')) === `/product/${multiColorProduct.slug}`,
      'shop colour hint opens the product page',
    );
  }
  const singleShopCard = page.locator('.shop-piece').filter({ hasText: heroProduct.name }).first();
  ok(
    (await singleShopCard.locator('.shop-piece-color-hint').innerText()).includes(
      'شوف التفاصيل والألوان — دوس هنا',
    ),
    'single-colour shop card links to details and colours',
  );
  const shopBg = await page.locator('.st-shop').evaluate((el) => getComputedStyle(el).backgroundColor);
  const shopTitleColor = await page.locator('.shop-intro h1').evaluate((el) => getComputedStyle(el).color);
  ok(shopBg === 'rgb(243, 241, 236)', 'shop uses the light background', shopBg);
  ok(shopTitleColor === 'rgb(18, 17, 15)', 'shop headline uses ink type', shopTitleColor);
  const shopFilters = await page.locator('.shop-piece-media img').evaluateAll((els) =>
    els.map((el) => getComputedStyle(el).filter),
  );
  ok(!shopFilters.some((f) => /grayscale/.test(f)), 'shop product images are not grayscaled', shopFilters.join(' | '));
  ok(!(await overflow(page)), 'shop has no horizontal overflow at 1440px');
  const shopTitleFit = await page.locator('.shop-intro h1').evaluate((el) => ({
    scroll: el.scrollWidth,
    client: el.clientWidth,
  }));
  ok(
    shopTitleFit.scroll <= shopTitleFit.client + 1,
    'shop title fits inside its container at 1440px',
    JSON.stringify(shopTitleFit),
  );
  await settleImages(page);
  await page.screenshot({ path: `${SHOTS}/shop-desktop.png`, fullPage: true });

  /* ---------------- about ---------------- */
  await go(page, `${BASE}/about`);
  const aboutBg = await page.locator('.st-dark-page').evaluate((el) => getComputedStyle(el).backgroundColor);
  const aboutTitleColor = await page.locator('.lb-title').evaluate((el) => getComputedStyle(el).color);
  const aboutText = (await page.locator('body').innerText()) || '';
  ok(aboutBg === 'rgb(243, 241, 236)', 'about uses the light background', aboutBg);
  ok(aboutTitleColor === 'rgb(18, 17, 15)', 'about headline uses ink type', aboutTitleColor);
  ok(
    aboutText.includes('أربع قطع') && aboutText.includes('بسوستة واحدة') && aboutText.includes('بسوستتين'),
    'about copy describes the grouped four-piece collection',
  );
  await page.screenshot({ path: `${SHOTS}/about-desktop.png`, fullPage: true });

  /* ---------------- cart + checkout share the dark theme ---------------- */
  await go(page, `${BASE}/cart`);
  const cartBg = await page.locator('.st-dark-page').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(cartBg === 'rgb(243, 241, 236)', 'cart uses the light background', cartBg);
  await go(page, `${BASE}/checkout`);
  const checkoutBg = await page.locator('.st-dark-page').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(checkoutBg === 'rgb(243, 241, 236)', 'checkout uses the light background', checkoutBg);

  /* ---------------- PDP desktop ---------------- */
  const pdpProduct = pricedProduct || heroProduct;
  await go(page, `${BASE}/product/${pdpProduct.slug}`);
  await page.waitForSelector('.pdp-name');
  const pdpBg = await page.locator('.st-pdp-page').evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(pdpBg === 'rgb(243, 241, 236)', 'product page uses the light background', pdpBg);
  const galleryBox = await page.locator('.pdp-gallery').boundingBox();
  const infoBox = await page.locator('.pdp-info').boundingBox();
  ok(!!galleryBox && !!infoBox && galleryBox.x < infoBox.x, 'gallery is on the left, purchase panel on the right');
  ok((await page.locator('.pdp-thumbs button').count()) === 0, 'single supplied photo shows without duplicate thumbnails');
  await page.locator('.pdp-main').click();
  ok(await page.locator('.pdp-main.is-zoomed').isVisible(), 'main product image zooms');
  await page.locator('.pdp-main').click();
  ok((await page.locator('.pdp-accordions details').count()) === 3, 'PDP has details, size guide, shipping accordions');
  const pdpFilter = await page.locator('.pdp-main').evaluate((el) => getComputedStyle(el).filter);
  ok(!/grayscale/.test(pdpFilter), 'PDP image is not grayscaled', pdpFilter);

  if (pricedProduct && pricedProduct.price > 0) {
    ok((await page.locator('.pdp-price').innerText()).includes(money(pricedProduct.price)), 'PDP shows the current price');
    ok((await page.locator('.st-size').count()) === pricedProduct.sizes.length, 'PDP exposes size options');
    const inStock = pricedProduct.sizes.find((s) => s.stock > 0);
    if (inStock) {
      const sizeButton = page.locator('.st-size').filter({ hasText: new RegExp(`^${inStock.size}`) }).first();
      await sizeButton.click();
      const maxLabel = (await page.locator('.pdp-qty-group .pdp-label-value').innerText()) || '';
      ok(
        maxLabel.includes(String(Math.min(9, inStock.stock)).padStart(2, '0')),
        'quantity limit follows selected size stock',
        maxLabel,
      );
      const plusQty = page.getByLabel('زيادة الكمية');
      for (let i = 1; i < Math.min(9, inStock.stock); i++) await plusQty.click();
      ok(
        Math.min(9, inStock.stock) === 1 || (await plusQty.isDisabled()),
        'quantity + disables at the available stock',
      );
      await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
      await page.waitForSelector('.st-ok');
      ok(true, 'add-to-cart from the new PDP shows confirmation');
      await page.evaluate(() => localStorage.clear());
    }
  }

  await settleImages(page);
  const pdpBroken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((i) => i.getBoundingClientRect().width > 0 && i.complete && i.naturalWidth === 0)
      .map((i) => i.getAttribute('src')),
  );
  ok(pdpBroken.length === 0, 'no broken images on PDP', pdpBroken.join(' | '));
  await page.screenshot({ path: `${SHOTS}/pdp-desktop.png`, fullPage: true });

  ok(!!multiColorProduct, 'catalog includes one multi-colour single-zip hoodie');
  if (multiColorProduct) {
    await go(page, `${BASE}/product/${multiColorProduct.slug}`);
    await page.waitForSelector('.pdp-name');
    ok(
      (await page.locator('.pdp-name').innerText()) === 'Single-Zip Hoodie',
      'multi-colour hoodie is the single-zip product',
      await page.locator('.pdp-name').innerText(),
    );
    const colorButtons = page.locator('.st-color');
    ok((await colorButtons.count()) === 3, 'single-zip hoodie exposes three colour options');
    const colorLabels = await colorButtons.evaluateAll((els) =>
      els.map((el) => el.getAttribute('aria-label') || ''),
    );
    ok(
      colorLabels.join('|') === 'أسود|رمادي فاتح|برجندي',
      'single-zip colour options are black / grey / burgundy',
      colorLabels.join('|'),
    );
    const burgundySwatch = await page
      .locator('.st-color[aria-label="برجندي"]')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    ok(
      burgundySwatch === 'rgb(59, 14, 25)',
      'burgundy swatch matches the deep sweatshirt shade, not light burgundy',
      burgundySwatch,
    );
    ok(
      (await page.locator('.pdp-thumbs button').count()) === 3,
      'single-zip gallery contains a photo for each colour',
    );
    const initialMain = (await page.locator('.pdp-main').getAttribute('src')) || '';
    ok(initialMain.includes('/img/shed/black'), 'single-zip starts on the black photo', initialMain);
    await page.locator('.st-color[aria-label="رمادي فاتح"]').click();
    const greyMain = (await page.locator('.pdp-main').getAttribute('src')) || '';
    ok(greyMain.includes('/img/shed/gray'), 'choosing grey switches to the grey photo', greyMain);
    ok(
      (await page.locator('.pdp-label-value').first().innerText()) === 'رمادي فاتح',
      'chosen colour name updates to grey',
    );
    await page.locator('.st-color[aria-label="برجندي"]').click();
    const burgundyMain = (await page.locator('.pdp-main').getAttribute('src')) || '';
    ok(
      burgundyMain.includes('/img/shed/burgundy-single'),
      'choosing burgundy switches to the dark burgundy photo',
      burgundyMain,
    );
    ok(
      (await page.locator('.pdp-label-value').first().innerText()) === 'برجندي',
      'chosen colour name updates to burgundy',
    );
    if (multiColorProduct.price > 0) {
      const pdpPrice = (await page.locator('.pdp-price').innerText()) || '';
      ok(
        pdpPrice.includes(money(multiColorProduct.price)),
        'single-zip hoodie shows its current price',
        pdpPrice,
      );
    } else {
      ok(
        (await page.locator('.pdp-price-soon').count()) === 1,
        'single-zip hoodie still shows price soon until priced',
      );
    }
    await settleImages(page);
    await page.screenshot({ path: `${SHOTS}/pdp-single-zip.png`, fullPage: true });
  }

  ok(
    !!brownSet && brownSet.name === 'Brown Two-Piece Crop Set' && parseList(brownSet.images).length === 4,
    'brown crop set has its new name and four supplied photos',
  );
  if (brownSet) {
    await go(page, `${BASE}/product/${brownSet.slug}`);
    await page.waitForSelector('.pdp-name');
    ok(
      (await page.locator('.pdp-thumbs button').count()) === 4,
      'brown crop set gallery shows all four photos',
    );
    const brownMain = (await page.locator('.pdp-main').getAttribute('src')) || '';
    ok(
      brownMain.includes('/img/sets/brown-crop-set'),
      'brown crop set primary photo is the new brown front shot',
      brownMain,
    );
    await page.locator('.pdp-thumbs button').nth(3).click();
    const fourthMain = (await page.locator('.pdp-main').getAttribute('src')) || '';
    ok(
      fourthMain.includes('/img/sets/brown-crop-set-4'),
      'brown crop set opens the fourth gallery photo',
      fourthMain,
    );
    ok(
      !/Black Two-Piece Crop Set|طقم كروب أسود/.test(await page.locator('body').innerText()),
      'old black crop set naming is gone',
    );
    await settleImages(page);
    await page.screenshot({ path: `${SHOTS}/pdp-brown-crop-set.png`, fullPage: true });
  }

  if (soonProduct) {
    await go(page, `${BASE}/product/${soonProduct.slug}`);
    await page.waitForSelector('.pdp-name');
    ok(
      ((await page.locator('.pdp-price').innerText()) || '').includes('السعر قريبًا'),
      'unpriced product shows price soon on PDP',
    );
    ok(
      (await page.locator('.st-color').count()) === 0,
      'unpriced single-colour product has no colour selector',
    );
    const disabledBuy = await page.locator('.pdp-panel .st-btn--block').isDisabled().catch(() => false);
    ok(disabledBuy, 'purchase is disabled while price is unset');
    ok(!/VIPER|COLD BLOOD|SHED/i.test((await page.locator('body').innerText()) || ''), 'no legacy names on PDP');
  }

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

  await mob.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await mob.waitForSelector('.snake-loader');
  await mob.waitForTimeout(460);
  await mob.screenshot({ path: `${SHOTS}/loader-mobile.png` });
  await mob.waitForSelector('.snake-loader', { state: 'detached', timeout: 6000 });
  await mob.waitForLoadState('networkidle');
  await mob.waitForTimeout(300);
  ok((await mob.locator('.home .st-nav-desktop').isVisible()) === false, 'desktop nav is hidden on mobile');
  ok(await mob.locator('.home .st-mobile-bar').isVisible(), 'mobile CART + MENU bar is visible');
  ok(!(await overflow(mob)), 'home has no horizontal overflow at 390px');
  await mob.screenshot({ path: `${SHOTS}/home-mobile-hero.png` });
  await mob.screenshot({ path: `${SHOTS}/home-mobile-full.png`, fullPage: true });

  const heroYBefore = (await mob.locator('.home-hero-title').boundingBox())?.y ?? 0;
  await mob.locator('.st-menu-btn').click();
  await mob.waitForSelector('.st-menu-panel');
  ok(
    (await mob.locator('.st-menu-btn').getAttribute('aria-expanded')) === 'true',
    'menu button reports expanded state',
  );
  const menuBox = await mob.locator('.st-menu-panel').boundingBox();
  ok(
    !!menuBox && menuBox.x === 0 && menuBox.y === 0 && Math.round(menuBox.width) === 390 && Math.round(menuBox.height) === 844,
    'mobile menu fills the viewport as an overlay',
    JSON.stringify(menuBox),
  );
  const heroYAfter = (await mob.locator('.home-hero-title').boundingBox())?.y ?? 0;
  ok(Math.abs(heroYAfter - heroYBefore) < 1, 'opening the menu does not push page content down');
  ok((await mob.evaluate(() => document.body.style.overflow)) === 'hidden', 'body scroll locks while menu is open');
  const menuLabels = (await mob.locator('.st-menu-label').allTextContents()).map(norm);
  ok(
    menuLabels.join('|') === 'SHOP|ABOUT|CART',
    'mobile menu primary links are Shop / About / Cart',
    menuLabels.join('|'),
  );
  const secondaryText = (await mob.locator('.st-menu-secondary').innerText()) || '';
  ok(
    secondaryText.includes('TRACK ORDER') && secondaryText.includes('SIZE GUIDE') && secondaryText.includes('POLICIES'),
    'mobile menu exposes support links',
    secondaryText,
  );
  ok(!/CONTACT/.test(secondaryText), 'placeholder WhatsApp contact link is hidden', secondaryText);
  ok(
    (await mob.locator('.st-menu-panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)) === true,
    'mobile menu has no horizontal overflow',
  );
  await mob.screenshot({ path: `${SHOTS}/home-mobile-menu.png` });
  await mob.locator('.st-menu-btn').click();
  ok((await mob.locator('.st-menu-panel').count()) === 0, 'menu closes with the header button');
  ok((await mob.evaluate(() => document.body.style.overflow)) !== 'hidden', 'body scroll unlocks after closing');
  await mob.locator('.st-menu-btn').click();
  await mob.waitForSelector('.st-menu-panel');
  await mob.keyboard.press('Escape');
  ok((await mob.locator('.st-menu-panel').count()) === 0, 'Escape closes the mobile menu');
  await mob.locator('.st-menu-btn').click();
  await mob.waitForSelector('.st-menu-panel');
  await Promise.all([mob.waitForURL('**/shop'), mob.locator('.st-menu-link[href="/shop"]').click()]);
  ok(
    new URL(mob.url()).pathname === '/shop' && (await mob.locator('.st-menu-panel').count()) === 0,
    'menu link navigates and closes the drawer',
  );
  ok((await mob.evaluate(() => document.body.style.overflow)) !== 'hidden', 'body scroll unlocks after navigation');

  /* ---------------- PDP mobile order ---------------- */
  await go(mob, `${BASE}/product/${pdpProduct.slug}`);
  await mob.waitForSelector('.pdp-name');
  const y = async (selector: string) => {
    const box = await mob.locator(selector).first().boundingBox();
    return box ? box.y + box.height : 0;
  };
  const galleryBottom = await y('.pdp-gallery');
  const headingTop = (await mob.locator('.pdp-heading').boundingBox())?.y ?? 0;
  const priceTop = (await mob.locator('.pdp-price-row').boundingBox())?.y ?? 0;
  const sizeTop = (await mob.locator('.pdp-group').first().boundingBox())?.y ?? 0;
  const buySelector = (await mob.locator('.pdp-buy').count()) > 0 ? '.pdp-buy' : '.pdp-panel > .st-btn--block';
  const addTop = (await mob.locator(buySelector).boundingBox())?.y ?? 0;
  const detailsTop = (await mob.locator('.pdp-accordions').boundingBox())?.y ?? 0;
  ok(galleryBottom <= headingTop, 'mobile PDP: images come before name');
  ok(headingTop < priceTop, 'mobile PDP: name comes before price');
  ok(priceTop < sizeTop, 'mobile PDP: price comes before size');
  ok(sizeTop < addTop, 'mobile PDP: options come before purchase action');
  ok(addTop < detailsTop, 'mobile PDP: purchase action comes before details');
  ok(!(await overflow(mob)), 'PDP has no horizontal overflow at 390px');
  await mob.screenshot({ path: `${SHOTS}/pdp-mobile.png`, fullPage: true });

  /* ---------------- shop mobile ---------------- */
  await go(mob, `${BASE}/shop`);
  ok(!(await overflow(mob)), 'shop has no horizontal overflow at 390px');
  const mobileTitleFit = await mob.locator('.shop-intro h1').evaluate((el) => ({
    scroll: el.scrollWidth,
    client: el.clientWidth,
  }));
  ok(
    mobileTitleFit.scroll <= mobileTitleFit.client + 1,
    'shop title fits inside its container at 390px',
    JSON.stringify(mobileTitleFit),
  );
  await mob.screenshot({ path: `${SHOTS}/shop-mobile.png`, fullPage: true });

  /* ---------------- reduced motion ---------------- */
  const reduced = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const rm = await reduced.newPage();
  await go(rm, `${BASE}/`);
  const lineAnim = await rm.locator('.home-hero-foot i').evaluate((el) => getComputedStyle(el).animationName);
  ok(lineAnim === 'none', 'reduced motion disables the hero scroll line animation', lineAnim);

  /* ---------------- narrow phone overflow ---------------- */
  const narrow = await browser.newContext({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  const np = await narrow.newPage();
  for (const path of ['/', '/shop', `/product/${pdpProduct.slug}`]) {
    await go(np, `${BASE}${path}`);
    const w = await np.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 321, `${path} has no horizontal overflow at 320px`, String(w));
  }

  ok(errors.length === 0, 'no console/page errors on desktop', errors.slice(0, 4).join(' | '));
  ok(mobErrors.length === 0, 'no console/page errors on mobile', mobErrors.slice(0, 4).join(' | '));
  ok(bad.length === 0, 'no failed HTTP responses', bad.join(' | '));

  await browser.close();
  await prisma.$disconnect();
  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
