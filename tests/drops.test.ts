import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import {
  DROP_STATUSES,
  createDropAccessCookieValue,
  dropAccessCookieName,
  generateDropAccessCode,
  hashDropAccessCode,
  isDropPubliclyVisible,
  normalizeDropStatus,
  verifyDropAccessCookieValue,
} from '../src/lib/drop-access';
import {
  archiveDropNow,
  closeDropNow,
  getDropAccessStateForProducts,
  getPublicDrop,
  launchDropNow,
  refreshDropLifecycle,
  syncDropScheduleTasks,
  validateDropAccessCode,
} from '../src/server/drops';

const prisma = new PrismaClient();
const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const dropId = `test-drop-${suffix}`;
const dropSlug = `test-drop-${suffix}`;
const productId = `test-drop-product-${suffix}`;
const productSlug = `test-drop-product-${suffix}`;
let originalCurrentIds: string[] = [];

async function main() {
  requireIsolatedTestDatabase();
  // Pure lifecycle matrix.
  const now = new Date('2026-12-22T12:00:00.000Z');
  const base = {
    status: 'LIVE',
    releaseDate: null as Date | null,
    earlyAccessAt: null as Date | null,
    closeAt: null as Date | null,
    requireAccessCode: false,
  };
  assert.equal(normalizeDropStatus('PUBLISHED'), 'LIVE');
  assert.equal(normalizeDropStatus('bogus'), 'DRAFT');
  assert.deepEqual(isDropPubliclyVisible(base, now, false), { visible: true, purchasable: true, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, status: 'SOLD_OUT' }, now, false), { visible: true, purchasable: false, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, status: 'DRAFT' }, now, false), { visible: false, purchasable: false, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, status: 'ARCHIVED' }, now, false), { visible: false, purchasable: false, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, status: 'CLOSED' }, now, false), { visible: false, purchasable: false, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, closeAt: new Date(now.getTime() - 1) }, now, false), { visible: false, purchasable: false, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, requireAccessCode: true }, now, false), { visible: false, purchasable: false, earlyAccess: false });
  assert.deepEqual(isDropPubliclyVisible({ ...base, requireAccessCode: true }, now, true), { visible: true, purchasable: true, earlyAccess: false });
  assert.deepEqual(
    isDropPubliclyVisible({ ...base, status: 'SCHEDULED', releaseDate: new Date(now.getTime() + 3600000) }, now, true),
    { visible: false, purchasable: false, earlyAccess: false },
  );
  assert.deepEqual(
    isDropPubliclyVisible(
      {
        ...base,
        status: 'SCHEDULED',
        releaseDate: new Date(now.getTime() + 7200000),
        earlyAccessAt: new Date(now.getTime() - 60000),
        requireAccessCode: true,
      },
      now,
      true,
    ),
    { visible: true, purchasable: true, earlyAccess: true },
  );
  assert.deepEqual(
    isDropPubliclyVisible(
      {
        ...base,
        status: 'SCHEDULED',
        releaseDate: new Date(now.getTime() + 7200000),
        earlyAccessAt: new Date(now.getTime() - 60000),
        requireAccessCode: true,
      },
      now,
      false,
    ),
    { visible: false, purchasable: false, earlyAccess: false },
  );
  assert.deepEqual(
    isDropPubliclyVisible({ ...base, status: 'SCHEDULED', releaseDate: new Date(now.getTime() - 1000) }, now, false),
    { visible: true, purchasable: true, earlyAccess: false },
  );

  // Access code hashing/generation and cookie HMAC.
  const generated = generateDropAccessCode();
  assert.match(generated, /^SNAKE-[A-Z2-9]{8}$/);
  assert.equal(hashDropAccessCode(generated.toLowerCase()), hashDropAccessCode(generated));
  assert.notEqual(hashDropAccessCode(generated), hashDropAccessCode('SNAKE-AAAAAAAA'));
  const secret = 'test-drop-secret';
  const cookie = createDropAccessCookieValue('drop1', 'code1', secret);
  assert.equal(verifyDropAccessCookieValue(cookie, 'drop1', secret), true);
  assert.equal(verifyDropAccessCookieValue(cookie, 'drop2', secret), false);
  assert.equal(verifyDropAccessCookieValue(cookie, 'drop1', 'other'), false);
  assert.equal(verifyDropAccessCookieValue('', 'drop1', secret), false);
  assert.equal(dropAccessCookieName('drop1'), 'snake_drop_drop1');
  assert.equal(DROP_STATUSES.length, 6);

  // DB-backed lifecycle.
  const existingCurrent = await prisma.drop.findMany({ where: { isCurrent: true }, select: { id: true } });
  originalCurrentIds = existingCurrent.map((d) => d.id);

  await prisma.product.create({
    data: {
      id: productId,
      slug: productSlug,
      name: 'Test Drop Product',
      nameAr: 'منتج اختبار',
      type: 'hoodie',
      code: 'TD-01',
      sizeLabel: 'M',
      sub: 'Test',
      blurb: 'Test',
      price: 1000,
      color: 'black',
      accent: '#000',
      care: 'Test',
      images: '[]',
      frames: '[]',
      variants: '[]',
      sizes: { create: [{ size: 'M', stock: 2 }, { size: 'L', stock: 0 }] },
    },
  });
  await prisma.drop.create({
    data: {
      id: dropId,
      slug: dropSlug,
      name: 'Test Drop',
      number: 990,
      description: 'Test drop',
      status: 'SCHEDULED',
      releaseDate: new Date(Date.now() - 60_000),
      products: { create: [{ productId, position: 0 }] },
    },
  });

  await refreshDropLifecycle(new Date());
  let drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  assert.equal(drop.status, 'LIVE');
  assert.ok(drop.publishedAt);
  assert.equal(drop.isCurrent, true);

  let publicDrop = await getPublicDrop(dropSlug);
  assert.ok(publicDrop);
  assert.equal(publicDrop.access.visible, true);
  assert.equal(publicDrop.products.length, 1);
  assert.equal(publicDrop.products[0].id, productId);
  assert.equal(publicDrop.products[0].sizePrices?.M, 1000);

  let states = await getDropAccessStateForProducts([productId]);
  assert.equal(states[productId].accessible, true);
  assert.equal(states[productId].purchasable, true);

  await prisma.sizeStock.updateMany({ where: { productId }, data: { stock: 0 } });
  await refreshDropLifecycle(new Date());
  drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  assert.equal(drop.status, 'SOLD_OUT');
  states = await getDropAccessStateForProducts([productId]);
  assert.equal(states[productId].accessible, true);
  assert.equal(states[productId].purchasable, false);

  await prisma.sizeStock.updateMany({ where: { productId }, data: { stock: 4 } });
  await refreshDropLifecycle(new Date());
  drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  assert.equal(drop.status, 'LIVE');

  // Access codes and early access.
  await prisma.drop.update({
    where: { id: dropId },
    data: {
      status: 'SCHEDULED',
      requireAccessCode: true,
      accessMode: 'CODE',
      earlyAccessAt: new Date(Date.now() - 60_000),
      releaseDate: new Date(Date.now() + 3_600_000),
    },
  });
  const plainCode = generateDropAccessCode();
  const code = await prisma.dropAccessCode.create({
    data: { dropId, codeHash: hashDropAccessCode(plainCode), maxUses: 1, active: true },
  });
  publicDrop = await getPublicDrop(dropSlug);
  assert.ok(publicDrop);
  assert.equal(publicDrop.access.visible, false);
  assert.equal(publicDrop.access.earlyAccess, false);
  assert.equal(publicDrop.products.length, 0);

  const valid = await validateDropAccessCode(dropId, plainCode);
  assert.equal(valid.ok, true);
  assert.equal(valid.codeId, code.id);
  const reused = await validateDropAccessCode(dropId, plainCode);
  assert.equal(reused.ok, false);
  assert.equal((await validateDropAccessCode(dropId, 'SNAKE-WRONG')).ok, false);
  assert.equal((await validateDropAccessCode('another-drop', plainCode)).ok, false);

  publicDrop = await getPublicDrop(dropSlug, true);
  assert.ok(publicDrop);
  assert.equal(publicDrop.access.visible, true);
  assert.equal(publicDrop.access.earlyAccess, true);
  assert.equal(publicDrop.products.length, 1);

  // Manual lifecycle transitions.
  await launchDropNow(dropId, null);
  drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  assert.equal(drop.status, 'LIVE');
  await closeDropNow(dropId, null);
  drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  assert.equal(drop.status, 'CLOSED');
  await archiveDropNow(dropId, null);
  drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  assert.equal(drop.status, 'ARCHIVED');

  // Scheduling helpers create/cancel tasks.
  await prisma.drop.update({
    where: { id: dropId },
    data: { status: 'SCHEDULED', releaseDate: new Date(Date.now() + 3_600_000), closeAt: new Date(Date.now() + 7_200_000) },
  });
  drop = await prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
  await syncDropScheduleTasks(drop, null);
  const tasks = await prisma.scheduledTask.findMany({ where: { targetType: 'Drop', targetId: dropId } });
  assert.equal(tasks.filter((t) => t.type === 'DROP_LAUNCH' && t.status === 'SCHEDULED').length, 1);
  assert.equal(tasks.filter((t) => t.type === 'DROP_CLOSE' && t.status === 'SCHEDULED').length, 1);

  console.log('drops.test.ts: all assertions passed');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await prisma.scheduledTask.deleteMany({ where: { targetType: 'Drop', targetId: dropId } });
      await prisma.drop.deleteMany({ where: { id: dropId } });
      await prisma.product.deleteMany({ where: { id: productId } });
      await prisma.drop.updateMany({ where: { id: { in: originalCurrentIds } }, data: { isCurrent: true } });
    } catch (cleanupError) {
      console.error('drops.test.ts cleanup failed', cleanupError);
    }
    await prisma.$disconnect();
  });
