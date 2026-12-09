const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = 'C:\\Users\\user\\OneDrive\\Desktop\\My_Projects\\Snake';
const OUT = path.join(ROOT, 'public', 'img');
const SITEIMG = path.join(ROOT, 'site', 'img');
fs.mkdirSync(path.join(OUT, 'tee'), { recursive: true });

const BURST = {
  'look-01': 'casual-mens-fashion-long-sleeves',
  'look-02': 'moody-image-of-a-person-in-grey-hooded-sweater',
  'look-03': 'matching-hoodie-and-sweatpants',
  'look-04': 'model-with-leather-jacket-over-shoulders',
  'look-05': 'casual-fall-mens-fashion',
  'look-06': 'man-in-tan-hoodie-looks-up-at-camera',
  'look-07': 'urban-mens-fashion',
  'look-08': 'womens-tshirts',
  'look-09': 'tshirts',
  'look-10': 'fall-mens-casual-hoodie-fashion',
  'look-11': 'male-model-grabs-the-camera',
  'look-12': 'red-on-red-fashion',
  'look-13': 'man-in-hoodie-sits-with-hand-to-chin',
  'look-18': 'close-up-of-man-in-tan-hoodie',
};

async function main() {
  const sizes = [];
  for (const [name, slug] of Object.entries(BURST)) {
    const url = `https://burst.shopifycdn.com/photos/${slug}.jpg?width=1800`;
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!r.ok) { console.log('FAIL', name, r.status); continue; }
    const buf = Buffer.from(await r.arrayBuffer());
    const out = path.join(OUT, name + '.webp');
    const info = await sharp(buf)
      .resize({ width: 1400, height: 1900, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(out);
    sizes.push([name, info.width, info.height, Math.round(info.size / 1024)]);
  }

  // local hero
  const hero = await sharp(path.join(SITEIMG, 'viper-hero.jpg'))
    .resize({ width: 1700, withoutEnlargement: true })
    .webp({ quality: 84 })
    .toFile(path.join(OUT, 'viper-hero.webp'));
  sizes.push(['viper-hero', hero.width, hero.height, Math.round(hero.size / 1024)]);

  // fabric macro from the hero photo
  const meta = await sharp(path.join(SITEIMG, 'viper-hero.jpg')).metadata();
  const cw = Math.min(meta.width, meta.height);
  await sharp(path.join(SITEIMG, 'viper-hero.jpg'))
    .extract({ left: Math.round((meta.width - cw) / 2), top: Math.round((meta.height - cw) / 2), width: cw, height: cw })
    .resize(900, 900)
    .modulate({ brightness: 1.12, saturation: 0.55 })
    .webp({ quality: 80 })
    .toFile(path.join(OUT, 'fabric.webp'));
  sizes.push(['fabric', 900, 900]);

  // tee 360 frames (9)
  const files = fs.readdirSync(SITEIMG).filter((f) => /^T_Shirt.*\.png$/i.test(f));
  files.sort((a, b) => {
    const A = a.match(/\((\d+)\)/), B = b.match(/\((\d+)\)/);
    return (A ? +A[1] : 1) - (B ? +B[1] : 1);
  });
  for (let i = 0; i < files.length; i++) {
    const name = `f${String(i + 1).padStart(2, '0')}`;
    const info = await sharp(path.join(SITEIMG, files[i]))
      .trim({ threshold: 12 })
      .resize({ width: 1100, height: 1100, fit: 'contain', background: { r: 10, g: 10, b: 10, alpha: 1 } })
      .webp({ quality: 82 })
      .toFile(path.join(OUT, 'tee', name + '.webp'));
    sizes.push([`tee/${name}`, info.width, info.height, Math.round(info.size / 1024)]);
  }

  fs.copyFileSync(path.join(SITEIMG, 'logo.png'), path.join(OUT, 'logo.png'));

  console.log(sizes.map((s) => s.join(' ')).join('\n'));
  console.log('TOTAL KB', sizes.reduce((n, s) => n + (s[3] || 0), 0));
}

main().catch((e) => { console.error(e); process.exit(1); });
