import assert from 'node:assert/strict';
import { prisma } from '../src/lib/db';
import { createOrder, OrderError } from '../src/lib/orders';

const PHONE = '01012345678';
const PRODUCT_ID = 'cod-regression-test-product';
const PRODUCT_SLUG = 'cod-regression-test-product';
const SIZE = 'M';

type CheckoutRow = Awaited<ReturnType<typeof prisma.storeSetting.findUnique>>;
type CustomerRow = Awaited<ReturnType<typeof prisma.customer.findUnique>>;

async function main() {
  const savedCheckout: CheckoutRow = await prisma.storeSetting.findUnique({ where: { key: 'group:checkout' } });
  const savedCustomer: CustomerRow = await prisma.customer.findUnique({ where: { phone: PHONE } });
  let createdOrderId: string | null = null;
  let createdProduct = false;

  try {
    // createOrder enforces the checkout settings gate. The local DB may not have
    // COD enabled yet; enable it only for this test and restore in finally.
    const currentCheckout =
      savedCheckout && savedCheckout.value && typeof savedCheckout.value === 'object' && !Array.isArray(savedCheckout.value)
        ? (savedCheckout.value as Record<string, unknown>)
        : {};
    const enabledValue = { ...currentCheckout, codEnabled: true };
    await prisma.storeSetting.upsert({
      where: { key: 'group:checkout' },
      create: { key: 'group:checkout', group: 'checkout', value: enabledValue as never },
      update: { value: enabledValue as never },
    });

    // Clean any stale residue from a previous interrupted run.
    await prisma.order.deleteMany({ where: { phone: PHONE, customerName: 'Test COD' } });
    await prisma.product.deleteMany({ where: { id: PRODUCT_ID } });

    await prisma.product.create({
      data: {
        id: PRODUCT_ID,
        slug: PRODUCT_SLUG,
        name: 'Test COD Product',
        nameAr: 'Test COD Product',
        type: 'TEST',
        code: 'COD-TEST',
        sizeLabel: 'Size',
        sub: 'COD Regression',
        blurb: 'Temporary product for COD regression test',
        price: 500,
        color: '#000000',
        accent: '#ffffff',
        care: 'Test',
        active: true,
        status: 'ACTIVE',
        sizes: {
          create: [{ size: SIZE, stock: 2, active: true }],
        },
      },
    });
    createdProduct = true;

    let order;
    try {
      const result = await createOrder({
        customerName: 'Test COD',
        phone: PHONE,
        city: 'Cairo',
        address: '123 Test Street, Cairo',
        paymentMethod: 'COD',
        items: [{ productId: PRODUCT_ID, size: SIZE, qty: 1 }],
      });
      order = result.order;
      createdOrderId = order.id;
    } catch (error) {
      if (error instanceof OrderError) {
        throw new Error(
          `COD regression could not create an order (COD appears disabled or blocked in checkout settings): ${error.message}`,
        );
      }
      throw error;
    }

    assert.equal(order.status, 'PLACED');
    assert.equal(order.paymentStatus, 'UNPAID');
    assert.equal(order.paymentMethod, 'COD');
    console.log('cod-regression.test.ts: all assertions passed');
  } finally {
    try {
      if (createdOrderId) {
        await prisma.notification.deleteMany({ where: { relatedOrderId: createdOrderId } });
        await prisma.automationRun.deleteMany({ where: { eventKey: `order.created:${createdOrderId}` } });
        await prisma.order.deleteMany({ where: { id: createdOrderId } });
      }
      await prisma.notification.deleteMany({
        where: { OR: [{ relatedProductId: PRODUCT_ID }, { dedupeKey: { startsWith: `stock:${PRODUCT_ID}:` } }] },
      });
      await prisma.inventoryMovement.deleteMany({ where: { productId: PRODUCT_ID } });
      if (createdProduct) {
        await prisma.product.deleteMany({ where: { id: PRODUCT_ID } });
      }
      if (savedCustomer) {
        await prisma.customer.update({
          where: { id: savedCustomer.id },
          data: {
            name: savedCustomer.name,
            email: savedCustomer.email,
            city: savedCustomer.city,
            firstOrderAt: savedCustomer.firstOrderAt,
            lastOrderAt: savedCustomer.lastOrderAt,
            tags: savedCustomer.tags,
            vipOverride: savedCustomer.vipOverride,
            updatedAt: savedCustomer.updatedAt,
          },
        });
      } else {
        await prisma.customer.deleteMany({ where: { phone: PHONE } });
      }
      if (savedCheckout) {
        await prisma.storeSetting.update({
          where: { key: savedCheckout.key },
          data: {
            group: savedCheckout.group,
            value: savedCheckout.value as never,
            updatedBy: savedCheckout.updatedBy,
            updatedAt: savedCheckout.updatedAt,
          },
        });
      } else {
        await prisma.storeSetting.deleteMany({ where: { key: 'group:checkout' } });
      }
    } finally {
      await prisma.$disconnect();
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
