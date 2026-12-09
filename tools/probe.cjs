const { chromium } = require('playwright');

// node tools/probe.cjs <url> <out.png> <selector> [width] [height] [dpr]
const url = process.argv[2];
const out = process.argv[3];
const selector = process.argv[4] || '#scroller';
const width = Number(process.argv[5] || 1600);
const height = Number(process.argv[6] || 900);
const dpr = Number(process.argv[7] || 1);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: width < 620,
    hasTouch: width < 620,
  });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2600);
  if (selector !== '0') {
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      el.scrollIntoView({ block: 'start' });
    }, selector);
    await page.waitForTimeout(1100);
  }
  await page.screenshot({ path: out });
  await browser.close();
  console.log('saved', out, errors.length ? 'ERRORS: ' + errors.join(' | ') : 'console clean');
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
