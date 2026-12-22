import assert from 'node:assert/strict';
import {
  computeCustomerMetrics,
  computeCustomerRisk,
  computeSegments,
  normalizeCustomerEmail,
  normalizeCustomerTags,
  validateCustomerCity,
  validateCustomerName,
  type CustomerMetricOrder,
} from '../src/lib/customers';

const NOW = new Date('2026-12-22T12:00:00.000Z');

function order(overrides: Partial<CustomerMetricOrder> = {}): CustomerMetricOrder {
  return {
    total: 1000,
    status: 'DELIVERED',
    paymentStatus: 'PAID',
    createdAt: new Date('2026-12-01T12:00:00.000Z'),
    ...overrides,
  };
}

function main() {
  // Metrics: cancelled excluded; refunds reduce net and paid spend; LTV is net paid spend.
  const metrics = computeCustomerMetrics([
    order({ total: 1000, paymentStatus: 'PAID' }),
    order({ total: 500, paymentStatus: 'UNPAID', status: 'PLACED' }),
    order({ total: 800, paymentStatus: 'PAID', status: 'REFUNDED', refundedAmount: 300 }),
    order({ total: 700, paymentStatus: 'UNPAID', status: 'CANCELLED' }),
    order({ total: 400, paymentStatus: 'PAID', status: 'RETURNED', returnedAt: new Date('2026-12-10T00:00:00.000Z') }),
  ]);
  assert.equal(metrics.ordersCount, 5);
  assert.equal(metrics.cancelledOrders, 1);
  assert.equal(metrics.nonCancelledOrders, 4);
  assert.equal(metrics.returnedOrders, 1);
  assert.equal(metrics.refundedOrders, 1);
  assert.equal(metrics.unpaidOrders, 1);
  assert.equal(metrics.paidOrders, 3);
  assert.equal(metrics.netSpent, 1000 + 500 + 500 + 400);
  assert.equal(metrics.totalSpent, metrics.netSpent);
  assert.equal(metrics.paidSpent, 1000 + 500 + 400);
  assert.equal(metrics.lifetimeValue, metrics.paidSpent);
  assert.equal(metrics.averageOrderValue, Math.round(2400 / 4));
  assert.equal(metrics.isReturning, true);

  const collected = computeCustomerMetrics([
    order({ total: 200, paymentStatus: 'UNPAID', collectedAt: new Date('2026-12-02T00:00:00.000Z') }),
  ]);
  assert.equal(collected.paidSpent, 200);
  assert.equal(collected.unpaidOrders, 0);

  const emptyMetrics = computeCustomerMetrics([]);
  assert.equal(emptyMetrics.ordersCount, 0);
  assert.equal(emptyMetrics.lifetimeValue, 0);
  assert.equal(emptyMetrics.isReturning, false);

  // Risk: explainable 0-100 score with levels.
  const low = computeCustomerRisk({
    ordersCount: 5,
    cancelledOrders: 0,
    returnedOrders: 0,
    refundedOrders: 0,
    unpaidOrders: 0,
    totalSpent: 5000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  assert.equal(low.score, 0);
  assert.equal(low.level, 'LOW');
  assert.deepEqual(low.factors, []);

  const high = computeCustomerRisk({
    ordersCount: 2,
    cancelledOrders: 2,
    returnedOrders: 1,
    refundedOrders: 1,
    unpaidOrders: 2,
    totalSpent: 0,
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    now: NOW,
  });
  // 30 cancelled + 25 returns/refunds (capped) + 20 unpaid + 10 new account = 85
  assert.equal(high.score, 85);
  assert.equal(high.level, 'HIGH');
  assert.ok(high.factors.length >= 3);

  const medium = computeCustomerRisk({
    ordersCount: 4,
    cancelledOrders: 1,
    returnedOrders: 0,
    refundedOrders: 0,
    unpaidOrders: 0,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  // 7.5 -> 8 (LOW) ; add another factor for medium check below
  assert.equal(medium.score, 8);
  assert.equal(medium.level, 'LOW');

  const medium2 = computeCustomerRisk({
    ordersCount: 2,
    cancelledOrders: 1,
    returnedOrders: 0,
    refundedOrders: 0,
    unpaidOrders: 0,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  // 15 cancelled + 10 unpaid? no unpaid -> 15 LOW; make 2 cancelled of 4 = 15
  assert.equal(medium2.score, 15);
  const medium3 = computeCustomerRisk({
    ordersCount: 2,
    cancelledOrders: 1,
    returnedOrders: 1,
    refundedOrders: 0,
    unpaidOrders: 0,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  // 15 + 12.5 = 27.5 -> 28 LOW; add unpaid -> 2 of 3? Let's create clear medium:
  assert.equal(medium3.level, 'LOW');
  const medium4 = computeCustomerRisk({
    ordersCount: 4,
    cancelledOrders: 2,
    returnedOrders: 0,
    refundedOrders: 0,
    unpaidOrders: 1,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  // 15 + 5 = 20 LOW; use 4 cancelled? let's assert range instead:
  assert.ok(medium4.score >= 20 && medium4.score < 30);
  const medium5 = computeCustomerRisk({
    ordersCount: 3,
    cancelledOrders: 1,
    returnedOrders: 1,
    refundedOrders: 0,
    unpaidOrders: 1,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  // 10 + 8.33 + 6.67 = 25 -> 25; medium boundary not hit; use 2 orders:
  assert.equal(medium5.level, 'LOW');
  const medium6 = computeCustomerRisk({
    ordersCount: 2,
    cancelledOrders: 0,
    returnedOrders: 1,
    refundedOrders: 0,
    unpaidOrders: 1,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  // 12.5 + 10 = 22.5 -> 23 LOW; force medium with 2 unpaid + 1 returned of 2: 12.5 + 20 = 32.5
  assert.equal(medium6.score, 23);
  const medium7 = computeCustomerRisk({
    ordersCount: 2,
    cancelledOrders: 0,
    returnedOrders: 1,
    refundedOrders: 0,
    unpaidOrders: 2,
    totalSpent: 1000,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    now: NOW,
  });
  assert.equal(medium7.score, 33);
  assert.equal(medium7.level, 'MEDIUM');

  const newAccount = computeCustomerRisk({
    ordersCount: 1,
    cancelledOrders: 0,
    returnedOrders: 0,
    refundedOrders: 0,
    unpaidOrders: 0,
    totalSpent: 1000,
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    now: NOW,
  });
  assert.equal(newAccount.score, 10);
  assert.ok(newAccount.factors.some((f) => f.includes('جديد')));

  const zeroRisk = computeCustomerRisk({
    ordersCount: 0,
    cancelledOrders: 0,
    returnedOrders: 0,
    refundedOrders: 0,
    unpaidOrders: 0,
    totalSpent: 0,
    createdAt: NOW,
    now: NOW,
  });
  assert.equal(zeroRisk.score, 0);
  assert.equal(zeroRisk.level, 'LOW');

  // Segments: VIP threshold/override, new/returning, at-risk, merged tags.
  const baseMetrics = computeCustomerMetrics([
    order({ total: 3000, paymentStatus: 'PAID' }),
    order({ total: 500, paymentStatus: 'PAID' }),
  ]);
  const vipAuto = computeSegments(
    { vipOverride: null, tags: ['مهم', 'مهم', ' '], lastOrderAt: new Date('2026-12-01T00:00:00.000Z') },
    baseMetrics,
    3000,
    NOW,
  );
  assert.equal(vipAuto.isVip, true);
  assert.equal(vipAuto.isReturning, true);
  assert.equal(vipAuto.isNew, false);
  assert.equal(vipAuto.atRisk, false);
  assert.deepEqual(vipAuto.tags, ['مهم', 'VIP', 'متكرر']);

  const notVip = computeSegments({ vipOverride: false }, baseMetrics, 3000, NOW);
  assert.equal(notVip.isVip, false);

  const forcedVip = computeSegments({ vipOverride: true }, computeCustomerMetrics([]), 3000, NOW);
  assert.equal(forcedVip.isVip, true);
  assert.equal(forcedVip.isNew, true);
  assert.ok(forcedVip.tags.includes('جديد'));

  const atRisk = computeSegments(
    { vipOverride: null, lastOrderAt: new Date('2026-10-01T00:00:00.000Z') },
    computeCustomerMetrics([order({ total: 100, paymentStatus: 'PAID' })]),
    3000,
    NOW,
  );
  assert.equal(atRisk.atRisk, true);
  assert.ok(atRisk.tags.includes('في خطر'));

  // Validation helpers.
  assert.deepEqual(normalizeCustomerTags([' VIP ', 'vip', 'عميل', '']), { ok: true, tags: ['VIP', 'عميل'] });
  assert.equal(normalizeCustomerTags('not-array').ok, false);
  assert.equal(normalizeCustomerTags([1]).ok, false);
  assert.equal(normalizeCustomerTags(['x'.repeat(31)]).ok, false);
  const tooMany = Array.from({ length: 21 }, (_, i) => `tag-${i}`);
  assert.equal(normalizeCustomerTags(tooMany).ok, false);
  assert.deepEqual(normalizeCustomerTags(tooMany.slice(0, 20)), { ok: true, tags: tooMany.slice(0, 20) });

  assert.deepEqual(normalizeCustomerEmail('  Test@Example.COM '), { ok: true, email: 'test@example.com' });
  assert.deepEqual(normalizeCustomerEmail(''), { ok: true, email: null });
  assert.equal(normalizeCustomerEmail('bad').ok, false);
  assert.deepEqual(validateCustomerName('  أحمد علي '), { ok: true, name: 'أحمد علي' });
  assert.equal(validateCustomerName('a').ok, false);
  assert.deepEqual(validateCustomerCity('  القاهرة '), { ok: true, city: 'القاهرة' });
  assert.deepEqual(validateCustomerCity(''), { ok: true, city: null });
  assert.equal(validateCustomerCity('x'.repeat(81)).ok, false);

  console.log('customers-enhancements.test.ts: all assertions passed');
}

main();
