const sharp = require('sharp');
const fs = require('fs');
(async () => {
  for (const f of fs.readdirSync('public/img').filter(f=>f.endsWith('.webp'))) {
    const m = await sharp('public/img/'+f).metadata();
    console.log(f, m.width+'x'+m.height, (m.width/m.height).toFixed(2));
  }
})();
