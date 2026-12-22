import assert from 'node:assert/strict';
import type { PrismaClient, Prisma } from '@prisma/client';
import {
  calculateDiscount,
  discountEligibility,
  hydrateDiscountScopes,
  releaseDiscountRedemption,
  resolveBestAutomaticDiscount,
  type DiscountContext,
  type DiscountWithRelations,
} from '../src/lib/discounts';

const NOW = new Date('2026-12-22T12:00:00.000Z');

function baseDiscount(overrides: Partial<DiscountWithRelations> = {}): DiscountWithRelations {
  return {
    id: 'd1',
    code: 'TEST',
    type: 'PERCENT',
    value: 10,
    active: true,
    automatic: false,
    minOrderValue: null,
    maxDiscount: null,
    startsAt: null,
    expiresAt: null,
    buyQuantity: null,
    getQuantity: null,
    dropId: null,
    products: [],
    collections: [],
    customers: [],
    ...overrides,
  };
}

function baseContext(overrides: Partial<DiscountContext> = {}): DiscountContext {
  return {
    items: [{ productId: 'p1', size: 'M', qty: 1, price: 1000 }],
    subtotal: 1000,
    shipping: 60,
    now: NOW,
    ...overrides,
  };
}

async function main() {
  // PERCENT + cap + min order (min order is checked against full subtotal).
  const percent = calculateDiscount({
    discount: baseDiscount({ value: 10 }),
    context: baseContext(),
  });
  assert.equal(percent.applicable, true);
  assert.equal(percent.discountAmount, 100);
  assert.equal(percent.shippingDiscount, 0);

  const capped = calculateDiscount({
    discount: baseDiscount({ value: 10, maxDiscount: 50 }),
    context: baseContext(),
  });
  assert.equal(capped.discountAmount, 50);

  const minOrder = calculateDiscount({
    discount: baseDiscount({ minOrderValue: 1500 }),
    context: baseContext(),
  });
  assert.equal(minOrder.applicable, false);
  assert.match(minOrder.reason || '', /الحد الأدنى/);

  // Scoped FIXED uses eligible subtotal and is capped to it; minOrder still uses full subtotal.
  const scopedFixed = calculateDiscount({
    discount: baseDiscount({ type: 'FIXED', value: 400, products: [{ productId: 'p1' }], minOrderValue: 500 }),
    context: baseContext({
      items: [
        { productId: 'p1', size: 'M', qty: 1, price: 300 },
        { productId: 'p2', size: 'M', qty: 1, price: 500 },
      ],
      subtotal: 800,
    }),
  });
  assert.equal(scopedFixed.applicable, true);
  assert.equal(scopedFixed.discountAmount, 300);

  // Collection scope hydration data.
  const collectionScoped = calculateDiscount({
    discount: baseDiscount({
      type: 'FIXED',
      value: 100,
      collections: [{ collectionId: 'col1' }],
      collectionProductIds: ['p1'],
    }),
    context: baseContext({
      items: [
        { productId: 'p1', size: 'M', qty: 1, price: 100 },
        { productId: 'p2', size: 'M', qty: 1, price: 100 },
      ],
      subtotal: 200,
    }),
  });
  assert.equal(collectionScoped.discountAmount, 100);

  // FREE_SHIPPING.
  const freeShip = calculateDiscount({
    discount: baseDiscount({ type: 'FREE_SHIPPING', value: 0 }),
    context: baseContext({ shipping: 75 }),
  });
  assert.equal(freeShip.applicable, true);
  assert.equal(freeShip.discountAmount, 0);
  assert.equal(freeShip.shippingDiscount, 75);

  const freeShipZero = calculateDiscount({
    discount: baseDiscount({ type: 'FREE_SHIPPING', value: 0 }),
    context: baseContext({ shipping: 0 }),
  });
  assert.equal(freeShipZero.applicable, false);

  const freeShipCap = calculateDiscount({
    discount: baseDiscount({ type: 'FREE_SHIPPING', value: 0, maxDiscount: 40 }),
    context: baseContext({ shipping: 75 }),
  });
  assert.equal(freeShipCap.shippingDiscount, 40);

  // BXGY: cheapest free units; deterministic across unit prices and groups.
  const bxgy = calculateDiscount({
    discount: baseDiscount({ type: 'BXGY', value: 0, buyQuantity: 2, getQuantity: 1 }),
    context: baseContext({
      items: [
        { productId: 'p1', size: 'M', qty: 1, price: 300 },
        { productId: 'p2', size: 'M', qty: 1, price: 200 },
        { productId: 'p3', size: 'M', qty: 1, price: 100 },
      ],
      subtotal: 600,
    }),
  });
  assert.equal(bxgy.applicable, true);
  assert.equal(bxgy.discountAmount, 100);

  const bxgySix = calculateDiscount({
    discount: baseDiscount({ type: 'BXGY', value: 0, buyQuantity: 2, getQuantity: 1 }),
    context: baseContext({
      items: [{ productId: 'p1', size: 'M', qty: 6, price: 100 }],
      subtotal: 600,
    }),
  });
  assert.equal(bxgySix.discountAmount, 200);

  const bxgyInsufficient = calculateDiscount({
    discount: baseDiscount({ type: 'BXGY', value: 0, buyQuantity: 2, getQuantity: 1 }),
    context: baseContext({
      items: [{ productId: 'p1', size: 'M', qty: 2, price: 100 }],
      subtotal: 200,
    }),
  });
  assert.equal(bxgyInsufficient.applicable, false);

  const bxgyCap = calculateDiscount({
    discount: baseDiscount({ type: 'BXGY', value: 0, buyQuantity: 1, getQuantity: 1, maxDiscount: 150 }),
    context: baseContext({
      items: [
        { productId: 'p1', size: 'M', qty: 1, price: 300 },
        { productId: 'p2', size: 'M', qty: 1, price: 200 },
      ],
      subtotal: 500,
    }),
  });
  assert.equal(bxgyCap.discountAmount, 150);

  // FIRST_ORDER requires isFirstOrder and uses percent value with optional cap.
  const firstNo = calculateDiscount({
    discount: baseDiscount({ type: 'FIRST_ORDER', value: 15 }),
    context: baseContext({ isFirstOrder: false }),
  });
  assert.equal(firstNo.applicable, false);
  assert.match(firstNo.reason || '', /للطلب الأول/);

  const firstYes = calculateDiscount({
    discount: baseDiscount({ type: 'FIRST_ORDER', value: 15, maxDiscount: 100 }),
    context: baseContext({ isFirstOrder: true }),
  });
  assert.equal(firstYes.applicable, true);
  assert.equal(firstYes.discountAmount, 100);

  // Date window and inactive state.
  const future = calculateDiscount({
    discount: baseDiscount({ startsAt: new Date('2026-12-23T00:00:00.000Z') }),
    context: baseContext(),
  });
  assert.equal(future.applicable, false);
  const expired = calculateDiscount({
    discount: baseDiscount({ expiresAt: new Date('2026-12-21T00:00:00.000Z') }),
    context: baseContext(),
  });
  assert.equal(expired.applicable, false);
  const inactive = discountEligibility(baseDiscount({ active: false }), baseContext());
  assert.equal(inactive.ok, false);

  // Customer scope.
  const customerDiscount = baseDiscount({ customers: [{ customerId: 'c1' }] });
  assert.equal(calculateDiscount({ discount: customerDiscount, context: baseContext({ customerId: 'c1' }) }).applicable, true);
  assert.equal(calculateDiscount({ discount: customerDiscount, context: baseContext({ customerId: 'c2' }) }).applicable, false);
  assert.equal(calculateDiscount({ discount: customerDiscount, context: baseContext({ customerId: null }) }).applicable, false);

  // Drop scope filters eligible products to DropProduct ids and rejects other drop context.
  const dropDiscount = baseDiscount({
    value: 10,
    dropId: 'drop1',
    dropProductIds: ['p1'],
  });
  const dropScoped = calculateDiscount({
    discount: dropDiscount,
    context: baseContext({
      items: [
        { productId: 'p1', size: 'M', qty: 1, price: 200 },
        { productId: 'p2', size: 'M', qty: 1, price: 800 },
      ],
      subtotal: 1000,
    }),
  });
  assert.equal(dropScoped.discountAmount, 20);
  const otherDrop = calculateDiscount({
    discount: dropDiscount,
    context: baseContext({ dropId: 'drop2' }),
  });
  assert.equal(otherDrop.applicable, false);

  // hydrateDiscountScopes enriches collections and drops from DB-like client.
  const hydrateClient = {
    collectionProduct: {
      findMany: async () => [{ collectionId: 'col1', productId: 'p1' }],
    },
    dropProduct: {
      findMany: async () => [{ dropId: 'drop1', productId: 'p2' }],
    },
  } as unknown as PrismaClient;
  const hydrated = await hydrateDiscountScopes(
    [
      {
        ...baseDiscount({
          collections: [{ collectionId: 'col1' }],
          dropId: 'drop1',
        }),
      },
    ],
    hydrateClient,
  );
  assert.deepEqual(hydrated[0].collectionProductIds, ['p1']);
  assert.deepEqual(hydrated[0].dropProductIds, ['p2']);

  // Automatic selection: highest benefit, deterministic id tie-break, ignores ineligible.
  const autoClient = {
    discount: {
      findMany: async () => [
        { ...baseDiscount({ id: 'b', automatic: true, value: 10, products: [], collections: [], customers: [] }) },
        { ...baseDiscount({ id: 'a', automatic: true, value: 10, products: [], collections: [], customers: [] }) },
        { ...baseDiscount({ id: 'z', automatic: true, value: 20, products: [], collections: [], customers: [] }) },
        { ...baseDiscount({ id: 'c', automatic: true, value: 50, minOrderValue: 5000, products: [], collections: [], customers: [] }) },
      ],
    },
  } as unknown as PrismaClient;
  const best = await resolveBestAutomaticDiscount(baseContext(), autoClient);
  assert.equal(best?.id, 'z');

  const tieClient = {
    discount: {
      findMany: async () => [
        { ...baseDiscount({ id: 'b', automatic: true, value: 10, products: [], collections: [], customers: [] }) },
        { ...baseDiscount({ id: 'a', automatic: true, value: 10, products: [], collections: [], customers: [] }) },
      ],
    },
  } as unknown as PrismaClient;
  const tieBest = await resolveBestAutomaticDiscount(baseContext(), tieClient);
  assert.equal(tieBest?.id, 'a');

  const noneBest = await resolveBestAutomaticDiscount(
    baseContext(),
    {
      discount: {
        findMany: async () => [
          { ...baseDiscount({ id: 'a', automatic: true, minOrderValue: 9999, products: [], collections: [], customers: [] }) },
        ],
      },
    } as unknown as PrismaClient,
  );
  assert.equal(noneBest, null);

  // releaseDiscountRedemption is idempotent deleteMany by orderId.
  let deletedOrderId = '';
  const tx = {
    discountRedemption: {
      deleteMany: async (args: { where: { orderId: string } }) => {
        deletedOrderId = args.where.orderId;
        return { count: 1 };
      },
    },
  } as unknown as Prisma.TransactionClient;
  await releaseDiscountRedemption(tx, 'order-1');
  assert.equal(deletedOrderId, 'order-1');

  console.log('discounts-extended.test.ts: all assertions passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
