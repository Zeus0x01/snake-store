import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // Create the StoreControl singleton with schema defaults if it does not exist yet.
  const control = await prisma.storeControl.upsert({
    where: { id: 'primary' },
    update: {},
    create: { id: 'primary' },
  });

  // Legacy drops used PUBLISHED for a live release; normalize them to LIVE.
  const converted = await prisma.drop.updateMany({
    where: { status: 'PUBLISHED' },
    data: { status: 'LIVE' },
  });

  console.log(
    `[normalize-commerce] StoreControl=${control.id} mode=${control.mode} checkoutEnabled=${control.checkoutEnabled}; drops PUBLISHED->LIVE: ${converted.count}`,
  );
}

main()
  .catch((error) => {
    console.error('[normalize-commerce] failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
