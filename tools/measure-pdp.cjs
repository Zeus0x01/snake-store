const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.goto('http://localhost:3000/product/viper-hoodie', { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  const data = await p.evaluate(() => {
    const r = (s) => { const el = document.querySelector(s); if(!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), dir: cs.direction, ta: cs.textAlign, pos: cs.position }; };
    return { pdp: r('.pdp'), info: r('.pdp-info'), name: r('.pdp-name'), price: r('.pdp-price'), blurb: r('.pdp-blurb'), media: r('.pdp-media'), main: r('.pdp-main'), sizes: r('.st-sizes'), buy: r('.pdp-buy') };
  });
  console.log(JSON.stringify(data, null, 2));
  await b.close();
})();
