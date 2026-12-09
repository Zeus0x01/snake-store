const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2200);
  await p.addStyleTag({ content: '.hero-word--front{clip-path:none !important; color:#00ff00 !important}' });
  await p.screenshot({ path: '.superpowers/brainstorm/snake-colors/content/word-debug.png' });
  await b.close();
})();
