import { chromium } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

await page.route('**/api/public/site', async (route) => {
  const response = await route.fetch();
  const data = await response.json();
  if (data?.settings) {
    data.settings.announcementEnabled = true;
    data.settings.announcementText = 'DROP 02 IS LIVE — 15% OFF FOR 48 HOURS · USE CODE SNAKE15';
    data.settings.announcementHref = '/shop';
  }
  await route.fulfill({ response, json: data });
});

await page.goto('http://localhost:3000/shop', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForSelector('.ann', { timeout: 60000 });
await page.waitForTimeout(800);

const info = await page.evaluate(() => {
  const ann = document.querySelector('.ann');
  const track = document.querySelector('.ann-track');
  const dot = document.querySelector('.ann-dot');
  const cta = document.querySelector('.ann-cta');
  const rect = ann.getBoundingClientRect();
  const cs = getComputedStyle(track);
  return {
    position: { top: rect.top, height: rect.height, width: rect.width },
    trackAnimation: cs.animationName + ' ' + cs.animationDuration,
    trackTransform: new DOMMatrix(cs.transform).m41,
    dotAnimation: dot ? getComputedStyle(dot).animationName : null,
    ctaAnimation: cta ? getComputedStyle(cta).animationName : null,
    copies: document.querySelectorAll('.ann-item').length,
  };
});

await page.screenshot({ path: 'tools/shots/announcement-desktop.png' });
await page.waitForTimeout(1500);
const moved = await page.evaluate(() => {
  const track = document.querySelector('.ann-track');
  return new DOMMatrix(getComputedStyle(track).transform).m41;
});

await page.locator('.ann').hover();
await page.waitForTimeout(300);
const pausedA = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.ann-track')).transform).m41);
await page.waitForTimeout(1000);
const pausedB = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.ann-track')).transform).m41);

await page.setViewportSize({ width: 390, height: 844 });
await page.mouse.move(10, 500);
await page.waitForTimeout(500);
await page.screenshot({ path: 'tools/shots/announcement-mobile.png' });

console.log(JSON.stringify({ info, movedPxAfter1500ms: Math.round((moved - info.trackTransform) * 10) / 10, hoverPauseDeltaPx: Math.round((pausedB - pausedA) * 100) / 100 }, null, 2));
await browser.close();
