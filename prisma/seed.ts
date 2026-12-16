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
  variants?: string[];
  sizes: Record<string, number>;
  active: boolean;
};

const CARE = 'غسيل بارد 30° · لا يُستخدم مجفف · كي على الظهر · لا تبييض';

const PRODUCTS: Seed[] = [
  {
    id: 'shed-zip',
    slug: 'burgundy-double-zip-hoodie',
    name: 'Burgundy Double-Zip Hoodie',
    nameAr: 'هودي زيب برجندي بسوستتين',
    type: 'zip',
    code: 'SNK-06-ZP',
    sizeLabel: 'ZIP HOODIE',
    sub: 'هودي زيب بسوستتين · لون برجندي',
    blurb:
      'هودي زيب بسوستتين وقصة واسعة، مع كابوشة وجيوب أمامية. لون برجندي غامق يناسب التنسيق اليومي.',
    price: 1790,
    color: '#5C1A24',
    accent: '#EDEAE3',
    badge: 'DROP 01',
    hot: true,
    care: CARE,
    images: ['/img/shed/burgundy.webp'],
    variants: ['#5C1A24'],
    sizes: { M: 0, L: 2, XL: 1 },
    active: true,
  },
  {
    id: 'single-zip-hoodie',
    slug: 'single-zip-hoodie',
    name: 'Single-Zip Hoodie',
    nameAr: 'هودي زيب بسوستة واحدة',
    type: 'zip',
    code: 'SNK-07-ZP',
    sizeLabel: 'ZIP HOODIE',
    sub: 'هودي زيب بسوستة واحدة · أسود / رمادي / برجندي',
    blurb:
      'هودي زيب بسوستة أمامية واحدة وقصة واسعة، مع كابوشة وجيوب أمامية. متاح بثلاثة ألوان: الأسود والرمادي والبرجندي.',
    price: 0,
    color: '#111111',
    accent: '#EDEAE3',
    badge: 'DROP 01',
    hot: false,
    care: CARE,
    images: ['/img/shed/black.webp', '/img/shed/gray.webp', '/img/shed/burgundy-single.webp'],
    variants: ['#111111', '#B9B9B9', '#5C1A24'],
    sizes: { M: 0, L: 0, XL: 0 },
    active: true,
  },
  {
    id: 'burgundy-two-piece-zip-set',
    slug: 'burgundy-two-piece-zip-set',
    name: 'Burgundy Two-Piece Zip Set',
    nameAr: 'طقم زيب برجندي',
    type: 'set',
    code: 'SNK-10-ST',
    sizeLabel: 'SET',
    sub: 'طقم من قطعتين · توب زيب + بنطلون واسع',
    blurb:
      'طقم كامل من قطعتين: توب بقفلة أمامية وياقة واقفة وأكمام طويلة، مع بنطلون واسع بخصر مرتفع. يُباع الطقم كقطعة واحدة.',
    price: 0,
    color: '#4A1F24',
    accent: '#EDEAE3',
    badge: 'DROP 01',
    hot: false,
    care: CARE,
    images: ['/img/sets/burgundy-zip-set.webp'],
    variants: ['#4A1F24'],
    sizes: { S: 0, M: 0, L: 0, XL: 0 },
    active: true,
  },
  {
    id: 'brown-two-piece-crop-set',
    slug: 'brown-two-piece-crop-set',
    name: 'Brown Two-Piece Crop Set',
    nameAr: 'طقم كروب بني',
    type: 'set',
    code: 'SNK-11-ST',
    sizeLabel: 'SET',
    sub: 'طقم من قطعتين · هودي كروب بسحاب + بنطلون واسع',
    blurb:
      'طقم كامل من قطعتين: هودي كروب بقفلة أمامية وكابوشة وأكمام طويلة، مع بنطلون واسع بخصر مرتفع. يُباع الطقم كقطعة واحدة.',
    price: 0,
    color: '#4E332C',
    accent: '#EDEAE3',
    badge: 'DROP 01',
    hot: false,
    care: CARE,
    images: [
      '/img/sets/brown-crop-set.webp',
      '/img/sets/brown-crop-set-2.webp',
      '/img/sets/brown-crop-set-3.webp',
      '/img/sets/brown-crop-set-4.webp',
    ],
    variants: ['#4E332C'],
    sizes: { S: 0, M: 0, L: 0, XL: 0 },
    active: true,
  },
];

/**
 * Fresh-database seeding only: existing rows (prices, stock, copy edited from
 * the admin dashboard) are never overwritten.
 */
async function main() {
  let created = 0;
  for (const p of PRODUCTS) {
    const existing = await prisma.product.findUnique({ where: { id: p.id } });
    if (existing) continue;

    await prisma.product.create({
      data: {
        id: p.id,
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
        frames: JSON.stringify([]),
        variants: JSON.stringify(p.variants ?? []),
        active: p.active,
        sizes: {
          create: Object.entries(p.sizes).map(([size, stock]) => ({ size, stock })),
        },
      },
    });
    created++;
  }
  console.log(`Seeded ${created} new products (${PRODUCTS.length - created} already existed).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
