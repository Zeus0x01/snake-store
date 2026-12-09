const path = require('path');
const {chromium} = require('playwright');

const file = process.argv[2];
const out = process.argv[3];
const width = Number(process.argv[4] || 1300);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport: {width, height: 1000}, deviceScaleFactor: 1});
  await page.goto('file:///' + path.resolve(file).replace(/\\/g, '/'));
  await page.waitForTimeout(400);
  await page.screenshot({path: out, fullPage: true});
  const h = await page.evaluate(() => document.body.scrollHeight);
  console.log(JSON.stringify({out, height: h}));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
