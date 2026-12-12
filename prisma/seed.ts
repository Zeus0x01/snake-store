import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

type Seed = {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  price: number;
  color: string;
  accent: string;
  badge?: string;
  hot?: boolean;
  care: string;
  images: string[];
  frames?: string[];
  variants?: string[];
  sizes: Record<string, number>;
  active: boolean;
};

const teeFrames = Array.from({ length: 9 }, (_, i) => `/img/tee/f${String(i + 1).padStart(2, '0')}.webp`);

const PRODUCTS: Seed[] = [
  {
    id: 'viper-hoodie',
    slug: 'viper-hoodie',
    name: 'VIPER',
    nameAr: 'هودي',
    type: 'hoodie',
    code: 'SNK-01-HD',
    sizeLabel: 'HOODIE',
    sub: 'هودي قطن ٤٥٠ جم · أسود مغسول',
    blurb:
      'الهودي الأساسي في الدروب. قطن ٤٥٠ جم، قصة أوفرسايز واسعة من الكتف، جيب كانجورو مخفي الخياطة، وكابوشة مزدوجة تقف لوحدها. مغسول قبل الشحن فمش هينكمش.',
    price: 1450,
    color: '#242424',
    accent: '#FF2E12',
    badge: 'NEW',
    hot: true,
    care: 'غسيل بارد 30° · لا تجفيف · كي على ظهر · لا تبييض',
    images: ['/img/viper-hero.webp', '/img/look-05.webp', '/img/look-01.webp'],
    variants: ['#242424', '#8E8B84', '#DAD5C9'],
    sizes: { S: 2, M: 0, L: 4, XL: 1 },
    active: true,
  },
  {
    id: 'cold-blood-tee',
    slug: 'cold-blood-tee',
    name: 'COLD BLOOD',
    nameAr: 'تيشيرت',
    type: 'tee',
    code: 'SNK-02-TS',
    sizeLabel: 'TEE',
    sub: 'تيشيرت قطن ٢٤٠ جم · بون',
    blurb:
      'تيشيرت بون بوزن ٢٤٠ جم، رقبة مضلعة مزدوجة، وقصة أوفرسايز نضيفة. اللون بيغمق شوية بعد أول غسلة — وده المقصود.',
    price: 650,
    color: '#DAD5C9',
    accent: '#0A0A0A',
    badge: 'DROP 01',
    care: 'غسيل بارد 30° · لا تجفيف · كي على ظهر',
    images: ['/img/look-19.webp', '/img/look-20.webp', '/img/look-04.webp'],
    variants: ['#DAD5C9', '#242424'],
    sizes: { S: 5, M: 3, L: 2, XL: 0 },
    active: true,
  },
  {
    id: 'molt-hoodie',
    slug: 'molt-hoodie',
    name: 'MOLT',
    nameAr: 'هودي',
    type: 'hoodie',
    code: 'SNK-03-HD',
    sizeLabel: 'HOODIE',
    sub: 'هودي ثقيل · رمادي دخان',
    blurb:
      'هودي تقيل بقصة دروب شولدر، رمادي دخان بدرجة باهتة، وحواف مضلعة تقيلة. مصنوع ليكون الطبقة اللي مش بتتشال.',
    price: 1590,
    color: '#4A4C46',
    accent: '#EDEAE3',
    badge: 'آخر ٣ قطع',
    hot: true,
    care: 'غسيل بارد 30° · لا تجفيف · كي على ظهر',
    images: ['/img/look-02.webp', '/img/look-03.webp', '/img/look-13.webp'],
    sizes: { M: 1, L: 0, XL: 2 },
    active: false,
  },
  {
    id: 'night-shift-tee',
    slug: 'night-shift-tee',
    name: 'NIGHT SHIFT',
    nameAr: 'تيشيرت',
    type: 'tee',
    code: 'SNK-04-TS',
    sizeLabel: 'TEE',
    sub: 'تيشيرت أوفرسايز · أسود',
    blurb:
      'تيشيرت أسود أوفرسايز، قطن ٢٦٠ جم، أكتاف مسدلة وخياطة مزدوجة. اسحب الصورة يمين وشمال تشوفه من كل ناحية.',
    price: 720,
    color: '#101010',
    accent: '#8A8F82',
    badge: '360°',
    care: 'غسيل بارد 30° · لا تجفيف · كي على ظهر',
    images: ['/img/tee/f01.webp', '/img/look-07.webp'],
    frames: teeFrames,
    variants: ['#101010', '#4a4a4a'],
    sizes: { S: 0, M: 4, L: 3 },
    active: false,
  },
  {
    id: 'fang-longsleeve',
    slug: 'fang-longsleeve',
    name: 'FANG',
    nameAr: 'لونج سليف',
    type: 'longsleeve',
    code: 'SNK-05-LS',
    sizeLabel: 'LONGSLEEVE',
    sub: 'لونج سليف ريب · بون',
    blurb:
      'لونج سليف ريب ضيق شوية على الجسم، بون دافي، أكمام طويلة بأوفر لوك. قطعة تتلبس تحت الهودي أو لوحدها.',
    price: 890,
    color: '#E4DFD2',
    accent: '#FF2E12',
    badge: 'جديد',
    care: 'غسيل بارد 30° · لا تجفيف · كي على ظهر',
    images: ['/img/look-21.webp', '/img/look-22.webp', '/img/look-18.webp'],
    variants: ['#E4DFD2'],
    sizes: { S: 3, M: 2, L: 1, XL: 4 },
    active: false,
  },
  {
    id: 'shed-zip',
    slug: 'shed-zip',
    name: 'SHED',
    nameAr: 'زيب هودي',
    type: 'zip',
    code: 'SNK-06-ZP',
    sizeLabel: 'ZIP HOODIE',
    sub: 'زيب هودي · أسود مطفي',
    blurb:
      'زيب هودي أسود مطفي بسحاب معدني تقيل، جيوب جانبية، وقصة واسعة. الطبقة الخارجية لأي لوك.',
    price: 1790,
    color: '#1F1F1F',
    accent: '#EDEAE3',
    badge: 'DROP 01',
    care: 'غسيل بارد 30° · لا تجفيف · كي على ظهر',
    images: ['/img/look-27.webp', '/img/look-05.webp', '/img/look-10.webp'],
    sizes: { M: 0, L: 2, XL: 1 },
    active: false,
  },
];

async function main() {
  for (const p of PRODUCTS) {
    const data = {
      slug: p.slug,
      name: p.name,
      nameAr: p.nameAr,
      type: p.type,
      code: p.code,
      sizeLabel: p.sizeLabel,
      sub: p.sub,
      blurb: p.blurb,
      price: p.price,
      color: p.color,
      accent: p.accent,
      badge: p.badge ?? null,
      hot: p.hot ?? false,
      care: p.care,
      images: JSON.stringify(p.images),
      frames: JSON.stringify(p.frames ?? []),
      variants: JSON.stringify(p.variants ?? []),
      active: p.active,
    };

    await prisma.product.upsert({
      where: { id: p.id },
      create: { id: p.id, ...data },
      update: data,
    });

    await prisma.sizeStock.deleteMany({ where: { productId: p.id } });
    await prisma.sizeStock.createMany({
      data: Object.entries(p.sizes).map(([size, stock]) => ({ productId: p.id, size, stock })),
    });
  }
  console.log(`Seeded ${PRODUCTS.length} products.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
