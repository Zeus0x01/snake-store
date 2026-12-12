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

async function waitForFeed(page: import('playwright').Page) {
  try {
    await page.waitForFunction(
      () => document.querySelector('.app')?.getAttribute('data-feed-3d') === 'on',
      undefined,
      { timeout: 25000 },
    );
    return true;
  } catch {
    return false;
  }
}

async function waitForBody(page: import('playwright').Page) {
  try {
    await page.waitForFunction(() => document.body.classList.contains('ready'), undefined, {
      timeout: 15000,
    });
    return true;
  } catch {
    return false;
  }
}

async function collectErrors(page: import('playwright').Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  return errors;
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();

  /* ---------------- desktop ---------------- */
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await desktop.newPage();
  const errors = await collectErrors(page);
  const modelStatuses: number[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/models/viper.glb')) modelStatuses.push(r.status());
  });

  const response = await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  ok(response?.status() === 200, 'home returns 200', String(response?.status()));
  ok(await waitForBody(page), 'loader finishes');
  ok(await waitForFeed(page), 'desktop 3D feed reports ready within 25s');
  ok(modelStatuses.includes(200), 'desktop GLB request returns 200', modelStatuses.join(','));
  ok(await page.locator('[data-testid="feed-3d"] canvas').isVisible(), 'desktop 3D canvas is visible');
  ok(!(await page.locator('[data-testid="feed-progress"]').isVisible()), 'desktop progress hidden in hero');
  ok((await page.locator('[data-testid="feed-progress"] button').count()) === 6, 'progress has six dashes');
  ok(!(await overflow(page)), 'desktop has no horizontal overflow');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/home-desktop-3d-hero.png`, fullPage: false });

  const firstSlide = page.locator('.slide').first();
  await firstSlide.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(900);
  ok(await page.locator('#bar').evaluate((el) => el.classList.contains('show')), 'buy bar shows on first slide');
  let pillVisible = false;
  try {
    await page.waitForFunction(
      () => document.querySelector('[data-testid="feed-progress"]')?.getAttribute('data-visible') === 'true',
      undefined,
      { timeout: 4000 },
    );
    pillVisible = true;
  } catch {
    pillVisible = false;
  }
  ok(pillVisible, 'desktop progress visible on slide');
  ok(/VIPER/.test((await page.locator('#barName').textContent()) ?? ''), 'bar names VIPER on first slide');
  ok((await page.locator('[data-testid="feed-progress"] button.active').count()) === 1, 'progress has one active dash');
  ok((await page.locator('.slide.active').count()) === 1, 'one slide is active');
  ok((await page.locator('[data-testid="feed-3d"] canvas').count()) === 1, 'only one persistent canvas exists');
  ok(
    await page.locator('.slide.active .spin').evaluate((el) => getComputedStyle(el).visibility === 'hidden'),
    'slide photo hides while 3D is on',
  );
  await page.screenshot({ path: `${SHOTS}/home-desktop-3d-feed.png`, fullPage: false });

  const size = page.locator('#sizes .size:not([disabled])').first();
  if ((await size.count()) > 0) {
    const sizeBox = await size.boundingBox();
    ok(!!sizeBox && sizeBox.width >= 48, 'desktop size buttons are wide enough', String(sizeBox?.width));
    await size.click();
    ok((await size.getAttribute('aria-pressed')) === 'true', 'size selection works in the feed');
  } else {
    ok(false, 'at least one size is selectable');
  }

  await page.locator('.slide.active [data-color]').nth(1).click();
  ok(
    (await page.locator('.slide.active [data-color][aria-pressed="true"]').count()) === 2,
    'home color swatches stay in sync',
  );

  await page.locator('.slide').nth(1).scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  ok(/COLD BLOOD/.test((await page.locator('#barName').textContent()) ?? ''), 'bar updates on second slide');
  ok(
    (await page.locator('[data-testid="feed-progress"] button').nth(1).getAttribute('class'))?.includes('active') === true,
    'second progress dash is active',
  );
  await page.screenshot({ path: `${SHOTS}/home-desktop-3d-second.png`, fullPage: false });

  await page.locator('[data-testid="feed-progress"] button').nth(2).click();
  let jumped = false;
  try {
    await page.waitForFunction(
      () => document.getElementById('barName')?.textContent?.includes('MOLT'),
      undefined,
      { timeout: 6000 },
    );
    jumped = true;
  } catch {
    jumped = false;
  }
  ok(jumped, 'progress dash jumps to the third product');
  ok(
    (await page.locator('[data-testid="feed-progress"] button').nth(2).getAttribute('class'))?.includes('active') === true,
    'third progress dash becomes active',
  );

  await page.locator('[data-testid="feed-end"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  ok(await page.locator('[data-testid="feed-end"]').isVisible(), 'end card is visible');
  ok(!(await page.locator('#bar').evaluate((el) => el.classList.contains('show'))), 'buy bar hides after the feed');
  let pillHidden = false;
  try {
    await page.waitForFunction(
      () => document.querySelector('[data-testid="feed-progress"]')?.getAttribute('data-visible') === 'false',
      undefined,
      { timeout: 5000 },
    );
    pillHidden = true;
  } catch {
    pillHidden = false;
  }
  ok(pillHidden, 'progress hides after the feed');
  await page.screenshot({ path: `${SHOTS}/home-desktop-3d-end.png`, fullPage: false });
  await desktop.close();

  /* ---------------- mobile ---------------- */
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  const mErrors = await collectErrors(mp);
  await mp.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  ok(await waitForBody(mp), 'mobile loader finishes');
  ok(await waitForFeed(mp), 'mobile 3D feed reports ready within 25s');
  ok(await mp.locator('[data-testid="feed-3d"] canvas').isVisible(), 'mobile 3D canvas is visible');
  ok(!(await mp.locator('[data-testid="feed-progress"]').isVisible()), 'mobile progress hidden in hero');
  ok(!(await overflow(mp)), 'mobile has no horizontal overflow');
  await mp.waitForTimeout(1500);
  await mp.screenshot({ path: `${SHOTS}/home-mobile-3d-hero.png`, fullPage: false });

  await mp.locator('.slide').first().scrollIntoViewIfNeeded();
  await mp.waitForTimeout(900);
  ok(await mp.locator('#bar').evaluate((el) => el.classList.contains('show')), 'mobile buy bar shows');
  let mPill = false;
  try {
    await mp.waitForFunction(
      () => document.querySelector('[data-testid="feed-progress"]')?.getAttribute('data-visible') === 'true',
      undefined,
      { timeout: 4000 },
    );
    mPill = true;
  } catch {
    mPill = false;
  }
  ok(mPill, 'mobile progress visible on slide');
  ok((await mp.locator('[data-testid="feed-3d"] canvas').count()) === 1, 'mobile keeps one canvas');
  ok(
    (await mp.locator('.feed-drag').first().evaluate((el) => getComputedStyle(el).pointerEvents)) !== 'none',
    'mobile 3D drag layer is active',
  );
  await mp.screenshot({ path: `${SHOTS}/home-mobile-3d-feed.png`, fullPage: false });
  await mobile.close();

  /* ---------------- tablet chrome constraints ---------------- */
  const tablet = await browser.newContext({ viewport: { width: 800, height: 718 } });
  const tp = await tablet.newPage();
  const tErrors = await collectErrors(tp);
  await tp.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  ok(await waitForBody(tp), 'tablet loader finishes');
  ok(await waitForFeed(tp), 'tablet 3D feed reports ready within 25s');
  ok((await tp.locator('[data-feed-drag-hero]').count()) === 1, 'hero drag layer exists');
  const chrome = (await tp.evaluate(`(() => {
    var app = document.querySelector('.app').getBoundingClientRect();
    var snake = document.querySelector('.snake-path').getBoundingClientRect();
    var prog = document.querySelector('.scroll-progress').getBoundingClientRect();
    return { appLeft: app.left, appRight: app.right, snakeLeft: snake.left, snakeRight: snake.right, progWidth: prog.width, appWidth: app.width };
  })()`)) as { appLeft: number; appRight: number; snakeLeft: number; snakeRight: number; progWidth: number; appWidth: number };
  ok(
    chrome.snakeLeft >= chrome.appLeft - 1 && chrome.snakeRight <= chrome.appRight + 1,
    'snake path stays inside the app column on tablet',
    JSON.stringify(chrome),
  );
  ok(chrome.progWidth <= chrome.appWidth + 1, 'scroll progress stays inside the app column on tablet');
  await tp.locator('.slide').first().scrollIntoViewIfNeeded();
  await tp.waitForTimeout(900);
  ok(
    !(await tp.locator('#backTop').evaluate((el) => el.classList.contains('show'))),
    'back-to-top stays hidden over the first slide on tablet',
  );
  ok((await tp.locator('.feed-drag-hint').first().isVisible()) === true, '3D drag hint is visible on the slide');
  ok(!(await overflow(tp)), 'tablet has no horizontal overflow');
  const footTop = (await tp.evaluate(`(() => {
    var el = document.querySelector('.foot');
    var s = document.getElementById('scroller');
    if (!el || !s) return -1;
    s.scrollTo({ top: el.offsetTop, behavior: 'auto' });
    return Math.round(el.offsetTop);
  })()`)) as number;
  await tp.waitForTimeout(900);
  const settled = (await tp.evaluate(`Math.round(document.getElementById('scroller').scrollTop)`)) as number;
  ok(footTop > 0 && Math.abs(settled - footTop) <= 80, 'footer settles on its snap point', `${settled} vs ${footTop}`);
  await tablet.close();

  /* ---------------- GLB failure fallback ---------------- */
  const fallback = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const fp = await fallback.newPage();
  await fp.route('**/models/viper.glb', (route) => route.abort());
  await fp.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  let feedOff = false;
  try {
    await fp.waitForFunction(
      () => document.querySelector('.app')?.getAttribute('data-feed-3d') === 'off',
      undefined,
      { timeout: 15000 },
    );
    feedOff = true;
  } catch {
    feedOff = false;
  }
  ok(feedOff, 'feed marks 3D off when the GLB is blocked');
  ok((await fp.locator('[data-testid="feed-3d"] canvas').count()) === 0, 'no canvas after 3D failure');
  await fp.locator('.slide').first().scrollIntoViewIfNeeded();
  await fp.waitForTimeout(500);
  ok(
    await fp.locator('.slide .spin').first().evaluate((el) => getComputedStyle(el).visibility !== 'hidden'),
    'slide photo remains visible in fallback',
  );
  await fp.screenshot({ path: `${SHOTS}/home-mobile-3d-fallback.png`, fullPage: false });
  await fallback.close();

  ok(errors.length === 0, 'desktop has no console errors', errors.join(' | '));
  ok(mErrors.length === 0, 'mobile has no console errors', mErrors.join(' | '));
  ok(tErrors.length === 0, 'tablet has no console errors', tErrors.join(' | '));

  await browser.close();
  console.log(results.join('\n'));
  if (failed > 0) {
    console.error(`\n${failed} feed check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll 3D feed checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
