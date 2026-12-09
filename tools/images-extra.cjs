const path = require('path');
const sharp = require('sharp');

const OUT = 'C:\\Users\\user\\OneDrive\\Desktop\\My_Projects\\Snake\\public\\img';

const MAP = {
  'look-04': 'torso-of-a-person-wearing-white-shirt-product-mockup',
  'look-19': 'person-in-a-white-t-shirt-looks-left-against-brick-wall',
  'look-20': 'woman-fixes-the-cuff-of-her-blank-white-t-shirt',
  'look-21': 'close-up-portrait-of-young-man-in-hoodie',
  'look-22': 'model-in-latte-colored-hoodie',
  'look-23': 'fashion-model-in-black-white',
  'look-24': 'person-in-a-white-t-shirt-holds-their-hands-to-their-chest',
  'look-25': 'black-long-sleeved-mens-fashion-on-black-wall',
  'look-26': 'white-t-shirt-detail',
  'look-27': 'man-on-stool-in-hoodie-and-sweatpants',
};

(async () => {
  for (const [name, slug] of Object.entries(MAP)) {
    const r = await fetch(`https://burst.shopifycdn.com/photos/${slug}.jpg?width=1800`, {
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    if (!r.ok) { console.log('FAIL', name, r.status); continue; }
    const buf = Buffer.from(await r.arrayBuffer());
    const info = await sharp(buf)
      .resize({ width: 1400, height: 1900, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(path.join(OUT, name + '.webp'));
    console.log(name, info.width, info.height, Math.round(info.size / 1024) + 'KB');
  }
})();
