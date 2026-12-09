const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.goto('http://localhost:3000/admin', { waitUntil: 'networkidle' });
  await p.fill('#admin-pw', 'snake-admin');
  await p.click('button[type=submit]');
  await p.waitForTimeout(2200);
  await p.screenshot({ path: '.superpowers/brainstorm/snake-colors/content/store-admin.png', fullPage: false });
  console.log('admin title:', await p.title());
  await b.close();
})();
