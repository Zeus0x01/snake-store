// Read-only typography / cramped-layout audit for storefront routes.
// Usage: node tools/ui-font-audit.mjs [baseUrl]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { getAccessCookie } from './ui-access.mjs';

const BASE = process.argv[2] || 'http://localhost:3100';
const OUT = path.join('tools', 'shots', 'font-audit');
fs.mkdirSync(OUT, { recursive: true });

const ROUTES = ['/', '/shop', '/product/single-zip-hoodie', '/cart', '/checkout', '/about'];
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
];

function inspect() {
  const arabic = /[\u0600-\u06FF]/;
  const label = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    if (cls) s += '.' + cls;
    return s;
  };
  const textOwners = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (el.closest('.sr-only')) continue;
    const own = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent || '')
      .join(' ')
      .trim();
    if (!own) continue;
    const fontSize = parseFloat(cs.fontSize);
    const lineHeight = cs.lineHeight === 'normal' ? null : parseFloat(cs.lineHeight);
    const clippedX = el.scrollWidth > el.clientWidth + 1;
    const clippedY = el.scrollHeight > el.clientHeight + 1;
    const hiddenOverflow = cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
    textOwners.push({
      sel: label(el),
      text: own.replace(/\s+/g, ' ').slice(0, 80),
      arabic: arabic.test(own),
      fontFamily: cs.fontFamily,
      fontSize,
      fontWeight: cs.fontWeight,
      lineHeight,
      lineRatio: lineHeight ? +(lineHeight / fontSize).toFixed(2) : null,
      letterSpacing: cs.letterSpacing,
      whiteSpace: cs.whiteSpace,
      clippedX,
      clippedY,
      hiddenOverflow,
      w: Math.round(r.width),
      h: Math.round(r.height),
      sw: el.scrollWidth,
      sh: el.scrollHeight,
    });
  }
  const clipped = textOwners.filter((t) => (t.clippedX || t.clippedY) && t.hiddenOverflow);
  const arabicTight = textOwners.filter(
    (t) => t.arabic && (t.fontSize < 12 || (t.lineRatio !== null && t.lineRatio < 1.35) || (t.letterSpacing !== 'normal' && t.letterSpacing !== '0px')),
  );
  const arabicFonts = [...new Set(textOwners.filter((t) => t.arabic).map((t) => `${t.fontWeight} ${t.fontFamily}`))];
  const fonts = [...new Set(textOwners.map((t) => t.fontFamily))];

  // text boxes that overlap each other inside product cards / form fields
  const overlaps = [];
  const groups = ['.shop-piece', '.home-piece', '.drop-product-card', '.st-co', '.pdp-info', '.st-line'];
  for (const group of groups) {
    for (const root of document.querySelectorAll(group)) {
      const items = [];
      for (const el of root.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        const own = Array.from(el.childNodes)
          .filter((n) => n.nodeType === 3)
          .map((n) => n.textContent || '')
          .join(' ')
          .trim();
        if (!own) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        items.push({ sel: label(el), text: own.slice(0, 30), r });
      }
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i].r;
          const b = items[j].r;
          const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ix > 2 && iy > 2) {
            const area = Math.min(ix * iy, a.width * a.height, b.width * b.height);
            if (area > 12) {
              overlaps.push({
                group,
                a: items[i].sel,
                at: items[i].text,
                b: items[j].sel,
                bt: items[j].text,
                overlap: Math.round(ix) + 'x' + Math.round(iy),
              });
            }
          }
        }
      }
    }
  }
  return {
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    fonts,
    arabicFonts,
    textCount: textOwners.length,
    clipped: clipped.slice(0, 30),
    arabicTight: arabicTight.slice(0, 30),
    overlaps: overlaps.slice(0, 40),
    samples: textOwners
      .filter((t) => t.arabic)
      .slice(0, 20)
      .map((t) => ({ sel: t.sel, text: t.text, fs: t.fontSize, lh: t.lineHeight, ls: t.letterSpacing, ff: t.fontFamily })),
  };
}

const browser = await chromium.launch();
const accessCookie = await getAccessCookie(BASE).catch(() => null);
const report = { base: BASE, generatedAt: new Date().toISOString(), pages: {} };
for (const vp of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    locale: 'ar-EG',
    isMobile: vp.isMobile || false,
    hasTouch: vp.hasTouch || false,
  });
  if (accessCookie) await context.addCookies([accessCookie]);
  const page = await context.newPage();
  for (const route of ROUTES) {
    await page.goto(BASE + route, { waitUntil: 'load', timeout: 90000 });
    await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 5000 }).catch(() => undefined);
    // force lazy images to load by scrolling through the page
    await page.evaluate(async () => {
      const step = Math.max(300, Math.floor(window.innerHeight * 0.8));
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 80));
      }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 250));
      await Promise.all(Array.from(document.images).map((img) => (img.complete ? null : img.decode().catch(() => null))));
    });
    await page.waitForTimeout(400);
    const data = await page.evaluate(inspect);
    const key = `${vp.name} ${route}`;
    report.pages[key] = data;
    const safe = route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '_');
    await page.screenshot({ path: path.join(OUT, `${safe}-${vp.name}.png`), fullPage: true });
    if (route === '/shop') {
      const card = page.locator('.shop-piece').first();
      if (await card.count()) await card.screenshot({ path: path.join(OUT, `shop-card-${vp.name}.png`) });
    }
    if (route === '/') {
      const card = page.locator('.home-piece').first();
      if (await card.count()) await card.screenshot({ path: path.join(OUT, `home-card-${vp.name}.png`) });
    }
    console.log(
      `${key.padEnd(40)} clipped=${data.clipped.length} arabicTight=${data.arabicTight.length} overlaps=${data.overlaps.length} fonts=${data.fonts.length}`,
    );
  }
  await context.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('\nreport ->', path.join(OUT, 'report.json'));
