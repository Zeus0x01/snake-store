const { chromium } = require('playwright');

// node tools/shot.cjs <url> <out.png> [width] [height] [scrollY]
const url = process.argv[2];
const out = process.argv[3];
const width = Number(process.argv[4] || 390);
const height = Number(process.argv[5] || 844);
const scrollY = Number(process.argv[6] || 0);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2600);
  if (scrollY) {
    await page.evaluate((y) => {
      document.getElementById('scroller').scrollTo({ top: y });
    }, scrollY);
    await page.waitForTimeout(900);
  }
  await page.screenshot({ path: out });
  await browser.close();
  console.log('saved', out);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
