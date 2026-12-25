// Interaction audit: browse -> PDP -> add to cart -> cart -> checkout.
// Read-only: never submits an order. Usage: node tools/ui-flow.mjs [baseUrl]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { getAccessCookie } from './ui-access.mjs';

const BASE = process.argv[2] || 'http://localhost:3000';
const OUT = path.join('tools', 'shots', 'audit');
fs.mkdirSync(OUT, { recursive: true });
const findings = {};

async function settle(page) {
  await page.waitForSelector('.snake-loader', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(600);
}

async function tapReport(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('a,button,input,select,textarea,summary')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
      if (el.closest('.sr-only')) continue;
      if (r.width < 44 || r.height < 44) {
        out.push({
          sel: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''),
          w: Math.round(r.width),
          h: Math.round(r.height),
          txt: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 36),
        });
      }
    }
    return out;
  });
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG', hasTouch: true, isMobile: true });
const accessCookie = await getAccessCookie(BASE).catch(() => null);
if (accessCookie) await ctx.addCookies([accessCookie]);
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 180)));
page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.message).slice(0, 180)));

// 1. Shop -> pick an in-stock product
await page.goto(BASE + '/shop', { waitUntil: 'load', timeout: 90000 });
await settle(page);
const cards = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.shop-piece')).map((el) => ({
    name: el.querySelector('h2')?.textContent?.trim(),
    href: el.querySelector('a.shop-piece-media')?.getAttribute('href'),
    ctaTop: Math.round(el.querySelector('.shop-piece-cta')?.getBoundingClientRect().top + window.scrollY),
    sizes: Array.from(el.querySelectorAll('.shop-size')).map((s) => ({
      label: s.textContent?.trim().replace(/\s+/g, ' '),
      sold: s.classList.contains('is-sold'),
    })),
  })),
);
findings.shopCardsMobile = cards;

const target = cards.find((c) => c.sizes.some((s) => !s.sold)) || cards[0];
await page.goto(BASE + target.href, { waitUntil: 'load', timeout: 90000 });
await settle(page);
await page.screenshot({ path: path.join(OUT, 'flow-pdp-mobile-fold.png') });
await page.screenshot({ path: path.join(OUT, 'flow-pdp-mobile-full.png'), fullPage: true });

findings.pdpMobile = await page.evaluate(() => {
  const rect = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top + window.scrollY), h: Math.round(r.height), w: Math.round(r.width) };
  };
  const tap = (el) => {
    const r = el.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)} "${(el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
  };
  const bar = document.querySelector('.pdp-sticky-buy');
  const barRect = bar?.getBoundingClientRect();
  return {
    docHeight: document.documentElement.scrollHeight,
    addButton: rect('.pdp-buy .pdp-add'),
    buyButton: rect('.pdp-buy .pdp-buy-now'),
    sizes: Array.from(document.querySelectorAll('.st-size')).map(tap),
    colorButtons: Array.from(document.querySelectorAll('.st-color')).map(tap),
    colorLabels: Array.from(document.querySelectorAll('.st-color')).map((b) => b.getAttribute('aria-label')),
    colorLabel: document.querySelector('.pdp-label-value')?.textContent?.trim(),
    viewportH: window.innerHeight,
    stickyBar: bar
      ? {
          visible: bar.classList.contains('is-visible') && getComputedStyle(bar).visibility === 'visible',
          onScreen: barRect ? barRect.top < window.innerHeight && barRect.bottom <= window.innerHeight + 1 : false,
          text: bar.textContent?.trim().replace(/\s+/g, ' '),
        }
      : null,
  };
});
findings.pdpTapSmall = await tapReport(page);

// 2a. Sticky bar without a selected size: should surface the error and bring sizes into view.
const stickyBtn = page.locator('.pdp-sticky-buy .pdp-add');
if (await stickyBtn.count()) {
  const barVisible = await page.locator('.pdp-sticky-buy.is-visible').count();
  if (barVisible) {
    await stickyBtn.click();
    await page.waitForTimeout(900);
    findings.stickyNoSize = await page.evaluate(() => {
      const err = document.querySelector('.pdp-panel .st-error');
      const group = document.querySelectorAll('.pdp-group')[1];
      const r = err?.getBoundingClientRect();
      const g = group?.getBoundingClientRect();
      return {
        error: err?.textContent?.trim(),
        errorInViewport: r ? r.top >= 0 && r.bottom <= window.innerHeight : false,
        sizesInViewport: g ? g.top >= 0 && g.top < window.innerHeight : false,
        scrollY: Math.round(window.scrollY),
      };
    });
    await page.screenshot({ path: path.join(OUT, 'flow-pdp-sticky-nosize-mobile.png') });
  }
}

// 2b. Select first available size, add to cart
const sizeBtn = page.locator('.st-size:not([disabled])').first();
if (await sizeBtn.count()) {
  await sizeBtn.click();
  await page.locator('.pdp-buy .pdp-add').click();
  await page.waitForTimeout(400);
  findings.addFeedback = await page.evaluate(() => {
    const ok = document.querySelector('.st-ok');
    const r = ok?.getBoundingClientRect();
    const bar = document.querySelector('.pdp-sticky-buy');
    return {
      okText: ok?.textContent?.trim().replace(/\s+/g, ' '),
      visibleInViewport: r ? r.top >= 0 && r.bottom <= window.innerHeight : false,
      cartCount: document.querySelector('.st-mobile-cart .st-cart-count')?.textContent,
      buttonText: document.querySelector('.pdp-buy .pdp-add')?.textContent?.trim().replace(/\s+/g, ' '),
      stickyBarText: bar?.textContent?.trim().replace(/\s+/g, ' '),
    };
  });
  await page.screenshot({ path: path.join(OUT, 'flow-pdp-added-mobile.png') });
}

// 3. Cart
await page.goto(BASE + '/cart', { waitUntil: 'load', timeout: 90000 });
await settle(page);
await page.screenshot({ path: path.join(OUT, 'flow-cart-mobile.png'), fullPage: true });
findings.cartMobile = await page.evaluate(() => ({
  docHeight: document.documentElement.scrollHeight,
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  checkoutBtn: (() => {
    const el = document.querySelector('a.st-btn[href="/checkout"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top + window.scrollY), h: Math.round(r.height), w: Math.round(r.width) };
  })(),
  qtyButtons: Array.from(document.querySelectorAll('.st-qty button')).map((b) => {
    const r = b.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}`;
  }),
  removeBtn: (() => {
    const b = document.querySelector('.st-remove');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}`;
  })(),
  lineName: document.querySelector('.st-line-name')?.textContent?.trim(),
  lineSub: document.querySelector('.st-line-sub')?.textContent?.trim().replace(/\s+/g, ' '),
}));
findings.cartTapSmall = await tapReport(page);

// 4. Checkout
await page.goto(BASE + '/checkout', { waitUntil: 'load', timeout: 90000 });
await settle(page);
await page.screenshot({ path: path.join(OUT, 'flow-checkout-mobile.png'), fullPage: true });
findings.checkoutMobile = await page.evaluate(() => ({
  docHeight: document.documentElement.scrollHeight,
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  submit: (() => {
    const el = document.querySelector('button[type="submit"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top + window.scrollY), h: Math.round(r.height), txt: el.textContent?.trim() };
  })(),
  inputs: Array.from(document.querySelectorAll('.st-input,.st-textarea,.st-select')).map((el) => {
    const r = el.getBoundingClientRect();
    return `${el.id || el.getAttribute('aria-label') || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)} font=${getComputedStyle(el).fontSize}`;
  }),
  summaryPosition: (() => {
    const el = document.querySelector('.st-summary');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top + window.scrollY), h: Math.round(r.height) };
  })(),
  h1: document.querySelector('h1')?.textContent?.trim(),
  h2s: Array.from(document.querySelectorAll('h2')).map((h) => h.textContent?.trim()),
}));
findings.checkoutTapSmall = await tapReport(page);

// 5. Focus ring check on the first input
await page.focus('#co-name');
findings.focusRing = await page.evaluate(() => {
  const el = document.activeElement;
  const cs = getComputedStyle(el);
  return { outline: cs.outline, boxShadow: cs.boxShadow, borderColor: cs.borderColor };
});

findings.errors = [...new Set(errors)];
await browser.close();
fs.writeFileSync(path.join(OUT, 'flow.json'), JSON.stringify(findings, null, 2));
console.log(JSON.stringify(findings, null, 2));
