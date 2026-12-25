// Targeted probes for suspected storefront defects. Read-only.
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://localhost:3000';
const OUT = 'tools/shots/audit';
const browser = await chromium.launch();

async function settle(page) {
  await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

// --- mobile cart / checkout footer gap + summaries
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  // seed a cart through the real flow
  await page.goto(BASE + '/product/melton-ballon-fit', { waitUntil: 'load' });
  await settle(page);
  await page.locator('.st-size:not([disabled])').first().click();
  await page.locator('.pdp-add').click();
  await page.waitForTimeout(300);
  for (const route of ['/cart', '/checkout']) {
    await page.goto(BASE + route, { waitUntil: 'load' });
    await settle(page);
    const info = await page.evaluate(() => {
      const de = document.documentElement;
      const body = document.body;
      const last = body.lastElementChild;
      const footer = document.querySelector('.site-foot');
      const fr = footer?.getBoundingClientRect();
      const dark = document.querySelector('.st-dark-page');
      const dr = dark?.getBoundingClientRect();
      return {
        route: location.pathname,
        htmlBg: getComputedStyle(de).backgroundColor,
        bodyBg: getComputedStyle(body).backgroundColor,
        bodyH: body.getBoundingClientRect().height,
        docScrollH: de.scrollHeight,
        innerH: window.innerHeight,
        footerBottom: fr ? Math.round(fr.bottom + window.scrollY) : null,
        darkBottom: dr ? Math.round(dr.bottom + window.scrollY) : null,
        darkH: dr?.height,
        footerPadBottom: footer ? getComputedStyle(footer).paddingBottom : null,
        footerMarginBottom: footer ? getComputedStyle(footer).marginBottom : null,
        lastChild: last ? last.tagName + '.' + last.className : null,
      };
    });
    console.log('\n[footer gap]', JSON.stringify(info, null, 1));
    if (route === '/checkout') {
      const coupon = await page.evaluate(() => {
        const row = document.querySelector('input[aria-label="كود الخصم"]')?.parentElement;
        const btn = row?.querySelector('button');
        if (!btn) return null;
        const cs = getComputedStyle(btn);
        const r = btn.getBoundingClientRect();
        const ir = row.querySelector('input').getBoundingClientRect();
        return { btn: { w: Math.round(r.width), h: Math.round(r.height) }, input: { w: Math.round(ir.width), h: Math.round(ir.height) }, display: cs.display, alignItems: cs.alignItems, lineHeight: cs.lineHeight, padding: cs.padding, height: cs.height };
      });
      console.log('[coupon]', JSON.stringify(coupon));
      const sum = await page.evaluate(() => {
        const img = document.querySelector('.sum-thumb');
        return { thumb: img ? { w: Math.round(img.getBoundingClientRect().width), h: Math.round(img.getBoundingClientRect().height), src: img.getAttribute('src'), natural: img.naturalWidth + 'x' + img.naturalHeight } : null };
      });
      console.log('[checkout thumb]', JSON.stringify(sum));
    }
  }
  await ctx.close();
}

// --- desktop PDP details
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/product/single-zip-hoodie', { waitUntil: 'load' });
  await settle(page);
  const info = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { fs: cs.fontSize, color: cs.color, bg: cs.backgroundColor, h: Math.round(el.getBoundingClientRect().height) };
    };
    return {
      colorButtons: Array.from(document.querySelectorAll('.st-color')).map((b) => ({ label: b.getAttribute('aria-label'), bg: getComputedStyle(b).backgroundColor, w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height), border: getComputedStyle(b).borderColor })),
      sizeBtn: pick('.st-size'),
      sizeBtnSpan: pick('.st-size span'),
      colorValue: document.querySelector('.pdp-label-value')?.textContent,
      anchorsFullReload: Array.from(document.querySelectorAll('.pdp-panel a[href^="/"]')).filter((a) => a.getAttribute('href') && !a.hasAttribute('data-next')).map((a) => a.getAttribute('href')),
      h1: document.querySelector('h1')?.textContent,
      addBtnDisabled: document.querySelector('.pdp-add')?.disabled,
    };
  });
  console.log('\n[pdp]', JSON.stringify(info, null, 1));
  await ctx.close();
}

// --- home typography scale on mobile
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await settle(page);
  const info = await page.evaluate(() => {
    const sels = ['.home-hero-desc', '.home-piece-index', '.home-piece-name p', '.home-piece-cta', '.home-piece-color-hint', '.home-statement-foot p', '.home-statement-specs span', '.home-btn', '.home-foot-nav a', '.home-section-head', '.home-piece-badge'];
    const out = {};
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      out[s] = { fs: cs.fontSize, lh: cs.lineHeight, color: cs.color, h: Math.round(r.height) };
    }
    return out;
  });
  console.log('\n[home mobile type]', JSON.stringify(info, null, 1));
  await ctx.close();
}

await browser.close();
