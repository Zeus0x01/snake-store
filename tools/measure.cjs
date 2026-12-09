const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2500);
  const data = await p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const r = (el) => el ? { x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y, w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, z: getComputedStyle(el).zIndex, pos: getComputedStyle(el).position, fs: getComputedStyle(el).fontSize, lh: getComputedStyle(el).lineHeight, clip: getComputedStyle(el).clipPath, tr: getComputedStyle(el).transform, disp: getComputedStyle(el).display } : null;
    return {
      strip: r(q('.hero-word-strip')),
      back: r(q('.hero-word--back')),
      front: r(q('.hero-word--front')),
      backSpan: r(q('.hero-word--back span')),
      frontSpan: r(q('.hero-word--front span')),
      stage: r(q('.hero-stage')),
      canvas: r(q('#heroSpin')),
      hero: r(q('.hero')),
    };
  });
  console.log(JSON.stringify(data, null, 2));
  await b.close();
})();
