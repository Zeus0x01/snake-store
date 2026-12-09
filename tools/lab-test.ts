import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOTS = 'tools/shots';
const results: string[] = [];
let failed = 0;

function ok(cond: boolean, label: string, extra = '') {
  if (cond) {
    results.push(`PASS  ${label}`);
  } else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' - ' + extra : ''}`);
  }
}

async function overflow(page: import('playwright').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

async function waitForModel(page: import('playwright').Page) {
  try {
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="lab"]')?.getAttribute('data-model-ready') === 'true',
      undefined,
      { timeout: 20000 },
    );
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

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await desktop.newPage();
  const errors = await collectErrors(page);
  const bad: string[] = [];
  const modelStatuses: number[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/models/viper.glb')) modelStatuses.push(r.status());
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });

  const response = await page.goto(`${BASE}/lab`, { waitUntil: 'networkidle' });
  ok(response?.status() === 200, 'lab returns 200', String(response?.status()));
  ok(await page.locator('[data-testid="lab"]').isVisible(), 'lab shell is visible');
  ok(await page.locator('[data-testid="view-3d"]').isVisible(), 'desktop 3D panel is visible');
  ok(await page.locator('[data-testid="photo-panel"]').isVisible(), 'desktop photo panel is visible');
  ok(!(await overflow(page)), 'desktop has no horizontal overflow');

  ok(await waitForModel(page), 'desktop model reports ready within 20s');
  ok(await page.locator('[data-testid="view-3d"] canvas').isVisible(), 'desktop canvas is visible');
  ok(modelStatuses.includes(200), 'desktop model request returns 200', modelStatuses.join(','));
  ok(!(await overflow(page)), 'desktop has no overflow after model loads');
  await page.screenshot({ path: `${SHOTS}/lab-desktop-model.png`, fullPage: true });
  await page.screenshot({ path: `${SHOTS}/lab-desktop-shell.png`, fullPage: true });

  const tintToggle = page.locator('[data-testid="tint-toggle"]');
  ok(await tintToggle.isVisible(), 'tint toggle is visible');
  if ((await tintToggle.count()) > 0) {
    ok(
      (await page.locator('[data-testid="lab"]').getAttribute('data-tint')) === 'source',
      'default tint is source',
    );
    await tintToggle.click();
    ok(
      (await page.locator('[data-testid="lab"]').getAttribute('data-tint')) === 'black',
      'tint toggle switches to black',
    );
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SHOTS}/lab-desktop-black.png`, fullPage: true });
    await tintToggle.click();
    ok(
      (await page.locator('[data-testid="lab"]').getAttribute('data-tint')) === 'source',
      'tint toggle returns to source',
    );
  }

  const autoToggle = page.locator('[data-testid="autorotate-toggle"]');
  ok(await autoToggle.isVisible(), 'auto-rotate toggle is visible');
  if ((await autoToggle.count()) > 0) {
    const before = await autoToggle.getAttribute('aria-pressed');
    await autoToggle.click();
    const after = await autoToggle.getAttribute('aria-pressed');
    ok(before !== after, 'auto-rotate toggle flips aria-pressed', `${before} -> ${after}`);
  }

  ok(await page.locator('[data-testid="reset-view"]').isVisible(), 'reset view button is visible');
  if ((await page.locator('[data-testid="reset-view"]').count()) > 0) {
    await page.locator('[data-testid="reset-view"]').click();
  }

  await page.waitForTimeout(500);
  const bytesEl = page.locator('[data-testid="model-bytes"]');
  ok(await bytesEl.isVisible(), 'model size is visible');
  const bytes = (await bytesEl.count()) > 0 ? ((await bytesEl.textContent()) ?? '') : '';
  ok(/MB/.test(bytes), 'model size is shown', bytes);
  const trisEl = page.locator('[data-testid="model-tris"]');
  const tris = (await trisEl.count()) > 0 ? ((await trisEl.textContent()) ?? '') : '';
  ok(/129,154/.test(tris), 'triangle count is shown', tris);

  await desktop.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  const mErrors = await collectErrors(mp);
  await mp.goto(`${BASE}/lab`, { waitUntil: 'networkidle' });
  ok(await mp.locator('[data-testid="lab"]').isVisible(), 'mobile lab shell is visible');
  ok(await mp.locator('[data-testid="view-3d"]').isVisible(), 'mobile defaults to 3D');
  ok(!(await overflow(mp)), 'mobile has no horizontal overflow before toggle');
  ok(await waitForModel(mp), 'mobile model reports ready within 20s');
  ok(await mp.locator('[data-testid="view-3d"] canvas').isVisible(), 'mobile canvas is visible');
  await mp.screenshot({ path: `${SHOTS}/lab-mobile-model.png`, fullPage: true });

  const mobileToggle = mp.locator('[data-testid="view-photo"]');
  if ((await mobileToggle.count()) === 0) {
    ok(false, 'mobile toggle exists');
  } else {
    await mobileToggle.click();
    ok((await mp.locator('[data-testid="lab"]').getAttribute('data-view')) === 'photo', 'mobile toggle switches to photo');
    ok(await mp.locator('[data-testid="photo-panel"]').isVisible(), 'mobile photo panel is visible after toggle');
    ok(!(await mp.locator('[data-testid="view-3d"]').isVisible()), 'mobile 3D panel hides in photo view');
    ok(!(await overflow(mp)), 'mobile has no horizontal overflow after toggle');
  }
  await mp.screenshot({ path: `${SHOTS}/lab-mobile-shell.png`, fullPage: true });
  await mobile.close();

  const fallback = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const fp = await fallback.newPage();
  await fp.route('**/models/viper.glb', (route) => route.abort());
  await fp.goto(`${BASE}/lab`, { waitUntil: 'networkidle' });
  let fallbackVisible = false;
  try {
    await fp.waitForSelector('[data-testid="lab-fallback"]', { timeout: 15000 });
    fallbackVisible = true;
  } catch {
    fallbackVisible = false;
  }
  ok(fallbackVisible, 'fallback appears when the GLB is blocked');
  ok(await fp.locator('[data-testid="photo-panel"]').isVisible(), 'photo panel remains visible in fallback');
  await fp.screenshot({ path: `${SHOTS}/lab-mobile-fallback.png`, fullPage: true });

  ok(errors.length === 0, 'desktop has no console errors', errors.join(' | '));
  ok(mErrors.length === 0, 'mobile has no console errors', mErrors.join(' | '));
  ok(bad.length === 0, 'no responses >= 400', bad.join(' | '));

  await browser.close();
  console.log(results.join('\n'));
  if (failed > 0) {
    console.error(`\n${failed} lab check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll lab checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
