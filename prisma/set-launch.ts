import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const LAUNCH = ['viper-hoodie', 'cold-blood-tee'];

async function main() {
  const off = await prisma.product.updateMany({
    where: { slug: { notIn: LAUNCH } },
    data: { active: false },
  });
  const on = await prisma.product.updateMany({
    where: { slug: { in: LAUNCH } },
    data: { active: true },
  });
  await prisma.product.update({
    where: { slug: 'viper-hoodie' },
    data: { images: JSON.stringify(['/img/viper-hero.webp', '/img/look-05.webp', '/img/look-01.webp']) },
  });
  console.log(`Published ${on.count} launch products; hid ${off.count} archive products. Inventory untouched.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
