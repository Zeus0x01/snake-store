import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { toPublic } from '../src/lib/products';
import { shippingFor, shippingConfigFromSettings } from '../src/lib/money';
import {
  buildProductPublishDedupeKey,
  bulkUpdateProducts,
  calculateBulkPrice,
  duplicateProduct,
  duplicateSku,
  lowStockThreshold,
  makeDuplicateSlug,
  syncProductPublishTask,
} from '../src/server/products';
import {
  orderAttentionDedupeKey,
  paymentVerificationDedupeKey,
} from '../src/server/notifications';
import { bulkOrderUpdatePayload, canTransition } from '../src/lib/order-status';

const prisma = new PrismaClient();

async function main() {
  requireIsolatedTestDatabase();
  // Effective price / per-size override exposure.
  const fakeProduct = {
    id: 'p1',
    slug: 'p1',
    name: 'Piece',
    nameAr: 'قطعة',
    type: 'hoodie',
    code: 'P1',
    sizeLabel: 'M',
    sub: 'sub',
    blurb: 'blurb',
    price: 1000,
    color: '#111111',
    accent: '#111111',
    badge: null,
    hot: false,
    care: '',
    images: '[]',
    frames: '[]',
    variants: '[]',
    sizes: [
      { size: 'M', stock: 2, priceOverride: 1200 },
      { size: 'L', stock: 0, priceOverride: null },
    ],
  };
  const pub = toPublic(fakeProduct as never);
  assert.equal(pub.price, 1000);
  assert.equal(pub.sizePrices?.M, 1200);
  assert.equal(pub.sizePrices?.L, 1000);
  assert.equal(pub.effectivePrice, 1000);
  assert.equal(pub.soldOut, false);

  // Shipping settings parity.
  const cfg = shippingConfigFromSettings({
    defaultShippingCairo: 75,
    defaultShippingOther: 110,
    freeShippingOver: 500,
  });
  assert.deepEqual(cfg, { cairo: 75, other: 110, freeOver: 500 });
  assert.equal(shippingFor('القاهرة', 100, cfg), 75);
  assert.equal(shippingFor('الإسكندرية', 100, cfg), 110);
  assert.equal(shippingFor('القاهرة', 500, cfg), 0);
  assert.equal(
    shippingFor('القاهرة', 50, { defaultShippingCairo: 0, defaultShippingOther: 80, freeShippingOver: 1000 }),
    0,
  );
  assert.equal(
    shippingFor('الجيزة', 50, { defaultShippingCairo: 0, defaultShippingOther: 80, freeShippingOver: 1000 }),
    80,
  );

  // Bulk price helper.
  assert.equal(calculateBulkPrice(1000, { mode: 'set', amount: 1250 }), 1250);
  assert.equal(calculateBulkPrice(1000, { mode: 'increase', amount: 100 }), 1100);
  assert.equal(calculateBulkPrice(1000, { mode: 'decrease', amount: 200 }), 800);
  assert.equal(calculateBulkPrice(1000, { mode: 'increase', amount: 10, percent: true }), 1100);
  assert.equal(calculateBulkPrice(1000, { mode: 'decrease', amount: 15, percent: true }), 850);
  assert.equal(calculateBulkPrice(100, { mode: 'decrease', amount: 500 }), 0);
  assert.throws(() => calculateBulkPrice(100, { mode: 'set', amount: -1 }));

  // Duplicate slug/SKU helpers.
  assert.equal(makeDuplicateSlug('snake-hoodie', 'ab12'), 'snake-hoodie-copy-ab12');
  assert.equal(duplicateSku('SKU-001', 'ab12'), 'SKU-001-AB12');
  assert.equal(duplicateSku(null, 'ab12'), null);
  assert.ok(makeDuplicateSlug('a'.repeat(80), 'abcdef').length <= 64);
  assert.ok((duplicateSku('S'.repeat(80), 'abcdef') || '').length <= 60);

  // Low stock threshold.
  assert.equal(lowStockThreshold(null), 3);
  assert.equal(lowStockThreshold(undefined), 3);
  assert.equal(lowStockThreshold(0), 0);
  assert.equal(lowStockThreshold(12.9), 12);
  assert.equal(lowStockThreshold(5000), 999);
  assert.equal(lowStockThreshold(-5), 0);

  // Dedupe keys are stable and do not contain Date.now noise.
  assert.equal(paymentVerificationDedupeKey('o1', 'UNDER_VERIFICATION'), 'payment-verification:o1:UNDER_VERIFICATION');
  assert.equal(paymentVerificationDedupeKey('o1'), 'payment-verification:o1:UNDER_VERIFICATION');
  assert.equal(orderAttentionDedupeKey('o1', 'FAILED'), 'order-attention:o1:FAILED');
  assert.equal(
    buildProductPublishDedupeKey('p1', new Date('2026-12-23T10:00:00.000Z')),
    'product-publish:p1:2026-12-23T10:00:00.000Z',
  );

  // Bulk cancel validation keeps normal transition rules and ignores overrides.
  assert.equal(canTransition('SHIPPED', 'CANCELLED'), false);
  assert.equal(canTransition('PLACED', 'CANCELLED'), true);
  assert.deepEqual(bulkOrderUpdatePayload({ status: 'cancelled', overrideReason: 'bypass' }), { status: 'CANCELLED' });
  assert.deepEqual(bulkOrderUpdatePayload({ status: 'CONFIRMED', overrideReason: 'bypass' }), { status: 'CONFIRMED' });

  // DB-backed duplicate + scheduler task sync (skipped only if no admin exists).
  const admin = await prisma.adminUser.findFirst({ select: { id: true } });
  if (admin) {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const productId = `test-enh-${suffix}`;
    const slug = `test-enh-${suffix}`;
    let copyId: string | null = null;
    try {
      await prisma.product.create({
        data: {
          id: productId,
          slug,
          name: 'Enhancement Test Product',
          nameAr: 'منتج اختبار',
          type: 'hoodie',
          code: 'ENH-1',
          sizeLabel: 'M',
          sub: 'Test',
          blurb: 'Test',
          price: 1000,
          sku: `ENH-${suffix}`.slice(0, 60),
          color: '#111111',
          accent: '#111111',
          care: 'Test',
          images: '[]',
          frames: '[]',
          variants: '[]',
          active: false,
          status: 'SCHEDULED',
          scheduledFor: new Date(Date.now() + 3600_000),
          sizes: { create: [{ size: 'M', stock: 5, sku: `ENH-M-${suffix}`.slice(0, 60), priceOverride: 1200 }] },
        },
      });

      const taskId = await syncProductPublishTask(admin.id, productId, 'SCHEDULED', new Date(Date.now() + 3600_000));
      assert.ok(taskId);
      const task = await prisma.scheduledTask.findUniqueOrThrow({ where: { id: taskId } });
      assert.equal(task.status, 'SCHEDULED');
      assert.equal(task.type, 'PRODUCT_PUBLISH');
      const sameTaskId = await syncProductPublishTask(admin.id, productId, 'SCHEDULED', task.runAt);
      assert.equal(sameTaskId, taskId);
      await syncProductPublishTask(admin.id, productId, 'ACTIVE', null);
      const cancelled = await prisma.scheduledTask.findUniqueOrThrow({ where: { id: taskId } });
      assert.equal(cancelled.status, 'CANCELLED');

      const copy = await duplicateProduct(productId, admin.id);
      copyId = copy.id;
      assert.notEqual(copy.id, productId);
      assert.ok(copy.slug.includes('-copy-'));
      const copied = await prisma.product.findUniqueOrThrow({ where: { id: copy.id }, include: { sizes: true } });
      assert.equal(copied.status, 'DRAFT');
      assert.equal(copied.active, false);
      assert.equal(copied.price, 1000);
      assert.equal(copied.sizes.length, 1);
      assert.equal(copied.sizes[0].priceOverride, 1200);
      assert.notEqual(copied.sizes[0].sku, `ENH-M-${suffix}`.slice(0, 60));

      const bulk = await bulkUpdateProducts(admin.id, {
        ids: [copy.id],
        action: 'price',
        price: { mode: 'increase', amount: 10, percent: true },
      });
      assert.equal(bulk.updated, 1);
      const repriced = await prisma.product.findUniqueOrThrow({ where: { id: copy.id } });
      assert.equal(repriced.price, 1100);
    } finally {
      await prisma.scheduledTask.deleteMany({
        where: { targetType: 'Product', targetId: { in: [productId, ...(copyId ? [copyId] : [])] } },
      });
      await prisma.product.deleteMany({ where: { id: { in: [productId, ...(copyId ? [copyId] : [])] } } });
    }
  }

  console.log('products-enhancements.test.ts: all assertions passed');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
