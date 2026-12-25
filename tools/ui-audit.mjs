// Read-only storefront UI audit.
// Usage: node tools/ui-audit.mjs [baseUrl]
// Writes screenshots + a JSON report under tools/shots/audit/.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { getAccessCookie } from './ui-access.mjs';

const BASE = process.argv[2] || 'http://localhost:3000';
const OUT = path.join('tools', 'shots', 'audit');
fs.mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 },
];

const ROUTES = ['/', '/shop', '/about', '/policies', '/size-guide', '/track-order', '/cart', '/checkout'];

function collectMetrics() {
  const doc = document.documentElement;
  const vw = doc.clientWidth;
  const desc = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (el.className && typeof el.className === 'string') {
      s += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.');
    }
    return s;
  };
  const visible = (el, cs, r) =>
    cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;

  const offscreen = [];
  const interactive = [];
  const tiny = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (!visible(el, cs, r)) continue;
    if (el.closest('.sr-only')) continue;
    // horizontal overflow relative to the viewport
    if ((r.right > vw + 1 || r.left < -1) && !el.closest('.home-hero-media, .home-final-media')) {
      offscreen.push({
        sel: desc(el),
        left: Math.round(r.left),
        right: Math.round(r.right),
        ariaHidden: el.getAttribute('aria-hidden') === 'true',
      });
    }
    if (el.matches('a,button,input,select,textarea,summary,[role="button"],[tabindex="0"]')) {
      const txt = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 40);
      interactive.push({ sel: desc(el), w: Math.round(r.width), h: Math.round(r.height), txt });
    }
    const hasOwnText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length);
    if (hasOwnText) {
      const fs = parseFloat(cs.fontSize);
      if (fs < 12) tiny.push({ sel: desc(el), fs, txt: el.textContent.trim().slice(0, 32) });
    }
  }
  const smallTap = interactive.filter((i) => i.w < 44 || i.h < 44);
  const verySmallTap = interactive.filter((i) => i.w < 24 || i.h < 24);
  const imgsNoAlt = Array.from(document.images)
    .filter((i) => !i.hasAttribute('alt'))
    .map((i) => (i.currentSrc || i.src).split('/').pop());
  const ids = new Set();
  const dupIds = [];
  for (const el of document.querySelectorAll('[id]')) {
    if (ids.has(el.id)) dupIds.push(el.id);
    ids.add(el.id);
  }
  const headings = Array.from(document.querySelectorAll('h1,h2,h3')).map(
    (h) => `${h.tagName}:${h.textContent.trim().replace(/\s+/g, ' ').slice(0, 48)}`,
  );
  return {
    title: document.title,
    lang: doc.lang,
    dir: doc.dir,
    scrollWidth: doc.scrollWidth,
    clientWidth: vw,
    overflowX: doc.scrollWidth - vw,
    docHeight: doc.scrollHeight,
    offscreenCount: offscreen.length,
    offscreen: offscreen.slice(0, 18),
    interactiveCount: interactive.length,
    smallTapCount: smallTap.length,
    smallTap: smallTap.slice(0, 30),
    verySmallTapCount: verySmallTap.length,
    verySmallTap: verySmallTap.slice(0, 15),
    tinyCount: tiny.length,
    tiny: tiny.slice(0, 12),
    imgsNoAlt,
    dupIds,
    headings,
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
  });
  if (accessCookie) await context.addCookies([accessCookie]);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + String(e.message).slice(0, 200)));

  const routes = [...ROUTES];
  for (const route of routes) {
    const key = `${vp.name} ${route}`;
    consoleErrors.length = 0;
    let status = 0;
    try {
      const res = await page.goto(BASE + route, { waitUntil: 'load', timeout: 90000 });
      status = res ? res.status() : 0;
      await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(900);
      await page.evaluate(() => document.fonts && document.fonts.ready);
      const safe = route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '_');
      await page.screenshot({ path: path.join(OUT, `${safe}-${vp.name}.png`), fullPage: true });
      const metrics = await page.evaluate(collectMetrics);
      report.pages[key] = { status, ...metrics, consoleErrors: [...new Set(consoleErrors)] };
      console.log(
        `${key.padEnd(22)} ${status} overflowX=${metrics.overflowX} offscreen=${metrics.offscreenCount} smallTap=${metrics.smallTapCount} verySmall=${metrics.verySmallTapCount} tiny=${metrics.tinyCount} noAlt=${metrics.imgsNoAlt.length} errors=${consoleErrors.length}`,
      );

      // First run on /shop: discover a product slug for the PDP audit.
      if (route === '/shop' && !report.pdpSlug) {
        const href = await page.locator('a[href^="/product/"]').first().getAttribute('href').catch(() => null);
        if (href) {
          report.pdpSlug = href.split('?')[0];
          routes.push(href.split('?')[0]);
        }
      }

      // Mobile menu state on home.
      if (route === '/' && vp.name !== 'desktop') {
        const btn = page.locator('.st-menu-btn').first();
        if (await btn.count()) {
          await btn.click();
          await page.waitForTimeout(500);
          await page.screenshot({ path: path.join(OUT, `home-menu-${vp.name}.png`), fullPage: false });
          const menu = await page.evaluate(collectMetrics);
          report.pages[`${vp.name} / (menu open)`] = { status, ...menu, consoleErrors: [] };
          console.log(`${(vp.name + ' / (menu open)').padEnd(22)} menu smallTap=${menu.smallTapCount} verySmall=${menu.verySmallTapCount} overflowX=${menu.overflowX} offscreen=${menu.offscreenCount}`);
          await page.keyboard.press('Escape');
        }
      }
    } catch (err) {
      report.pages[key] = { status, error: String(err.message || err).slice(0, 300) };
      console.log(`${key.padEnd(22)} FAILED ${String(err.message || err).slice(0, 120)}`);
    }
  }
  await context.close();
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('\nreport ->', path.join(OUT, 'report.json'));
