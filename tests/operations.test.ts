import assert from 'node:assert/strict';
import {
  renderShippingLabelHtml,
  trackingUrl,
  computeOrderRisk,
  canTransitionReturn,
  canTransitionExchange,
  returnRestockKey,
  returnRefundKey,
  exchangeStockKey,
} from '../src/lib/operations';

// ===== Shipping label HTML =====
const labelInput = {
  orderNumber: 'SNK-1001<script>',
  createdAt: new Date('2026-12-22T10:00:00Z'),
  customerName: 'Ahmed <b>evil</b>',
  phone: '01000000000',
  city: 'Cairo',
  address: '5 Nasr Rd "<img src=x onerror=alert(1)>"',
  items: [
    { name: 'Melton Balloon Fit', size: 'L', qty: 2 },
    { name: 'Cargo Pants', size: 'M', qty: 1 },
  ],
  providerName: 'Aramex',
  trackingNumber: 'TRK123456',
  codAmount: 1500,
  notes: 'Leave at door & ring bell',
};

const html = renderShippingLabelHtml(labelInput);
assert.ok(html.includes('SNK-1001'), 'label shows order number');
assert.ok(!html.includes('<script>'), 'script tag must be escaped');
assert.ok(!html.includes('<b>evil</b>'), 'customer name HTML must be escaped');
assert.ok(!html.includes('<img'), 'address HTML must be escaped (no raw img tags in body)');
assert.ok(html.includes('alert(1)'), 'escaped address content still readable');
assert.ok(html.includes('SNAKE'), 'label has SNAKE header');
assert.ok(html.includes('Melton Balloon Fit'), 'label lists items');
assert.ok(html.includes('1,500 EGP'), 'label shows COD amount');
assert.ok(!html.includes('http://') && !html.includes('https://'), 'label has no external assets');
assert.ok(html.includes('TRK123456'), 'label shows tracking number');
assert.ok(renderShippingLabelHtml({ ...labelInput, trackingNumber: null }).includes('SNAKE'), 'label renders without tracking');

// ===== Tracking URL =====
assert.equal(trackingUrl('https://track.example/{tracking}', 'ABC123'), 'https://track.example/ABC123');
assert.equal(trackingUrl('https://track.example/{tracking}', null), null);
assert.equal(trackingUrl(null, 'ABC'), null);
assert.equal(trackingUrl('javascript:alert({tracking})', 'ABC'), null);
assert.equal(trackingUrl('ftp://x/{tracking}', 'ABC'), null);

// ===== Order risk (advisory) =====
const lowRisk = computeOrderRisk({
  orderTotal: 500,
  paymentMethod: 'INSTAPAY',
  paymentStatus: 'PAID',
  customerOrdersCount: 5,
  customerCancelledCount: 0,
  customerReturnedCount: 0,
  customerRefundedCount: 0,
  customerUnpaidCount: 0,
});
assert.equal(lowRisk.score, 0);
assert.equal(lowRisk.level, 'LOW');
assert.deepEqual(lowRisk.factors, []);

const highRisk = computeOrderRisk({
  orderTotal: 6000,
  paymentMethod: 'COD',
  paymentStatus: 'UNPAID',
  customerOrdersCount: 10,
  customerCancelledCount: 4,
  customerReturnedCount: 1,
  customerRefundedCount: 1,
  customerUnpaidCount: 2,
});
assert.ok(highRisk.score >= 60, `high risk score >= 60, got ${highRisk.score}`);
assert.equal(highRisk.level, 'HIGH');
assert.ok(highRisk.factors.some((f) => f.includes('COD')), 'COD factor');
assert.ok(highRisk.factors.some((f) => f.includes('6,000')), 'high value factor');
assert.ok(highRisk.factors.some((f) => f.includes('إلغاء')), 'cancellation factor');
assert.ok(highRisk.factors.some((f) => f.includes('مرتجعات') || f.includes('استردادات')), 'return/refund factor');
assert.ok(highRisk.factors.some((f) => f.includes('مدفوعة')), 'unpaid factor');

const mediumRisk = computeOrderRisk({
  orderTotal: 5500,
  paymentMethod: 'COD',
  paymentStatus: 'UNPAID',
  customerOrdersCount: 1,
  customerCancelledCount: 0,
  customerReturnedCount: 0,
  customerRefundedCount: 0,
  customerUnpaidCount: 0,
});
assert.equal(mediumRisk.level, 'MEDIUM');
assert.equal(mediumRisk.score, 35);

const newCustomerRisk = computeOrderRisk({
  orderTotal: 100,
  paymentMethod: 'INSTAPAY',
  paymentStatus: 'PAID',
  customerOrdersCount: 1,
  customerCancelledCount: 0,
  customerReturnedCount: 0,
  customerRefundedCount: 0,
  customerUnpaidCount: 0,
});
assert.ok(newCustomerRisk.factors.some((f) => f.includes('جديد')), 'new customer factor');
assert.equal(newCustomerRisk.score, 10);

// maximum weighted score (10+10+15+25+20+15 = 95) never exceeds the 100 cap
const capped = computeOrderRisk({
  orderTotal: 99999,
  paymentMethod: 'COD',
  paymentStatus: 'UNPAID',
  customerOrdersCount: 1,
  customerCancelledCount: 1,
  customerReturnedCount: 1,
  customerRefundedCount: 1,
  customerUnpaidCount: 5,
});
assert.equal(capped.score, 95);
assert.equal(capped.level, 'HIGH');

// ===== Return transitions =====
assert.equal(canTransitionReturn('REQUESTED', 'approve'), true);
assert.equal(canTransitionReturn('REQUESTED', 'reject'), true);
assert.equal(canTransitionReturn('REQUESTED', 'cancel'), true);
assert.equal(canTransitionReturn('REQUESTED', 'receive'), false);
assert.equal(canTransitionReturn('REQUESTED', 'complete'), false);
assert.equal(canTransitionReturn('APPROVED', 'receive'), true);
assert.equal(canTransitionReturn('APPROVED', 'cancel'), true);
assert.equal(canTransitionReturn('APPROVED', 'approve'), false);
assert.equal(canTransitionReturn('RECEIVED', 'complete'), true);
assert.equal(canTransitionReturn('RECEIVED', 'cancel'), false);
assert.equal(canTransitionReturn('COMPLETED', 'complete'), false);
assert.equal(canTransitionReturn('REJECTED', 'approve'), false);
assert.equal(canTransitionReturn('CANCELLED', 'cancel'), false);

// ===== Exchange transitions =====
assert.equal(canTransitionExchange('REQUESTED', 'approve'), true);
assert.equal(canTransitionExchange('REQUESTED', 'cancel'), true);
assert.equal(canTransitionExchange('REQUESTED', 'ship'), false);
assert.equal(canTransitionExchange('APPROVED', 'ship'), true);
assert.equal(canTransitionExchange('APPROVED', 'cancel'), true);
assert.equal(canTransitionExchange('APPROVED', 'approve'), false);
assert.equal(canTransitionExchange('SHIPPED', 'complete'), true);
assert.equal(canTransitionExchange('SHIPPED', 'cancel'), false);
assert.equal(canTransitionExchange('COMPLETED', 'complete'), false);
assert.equal(canTransitionExchange('CANCELLED', 'cancel'), false);

// ===== Idempotency keys =====
assert.equal(returnRestockKey('ret1', 42), 'return:ret1:42');
assert.equal(returnRefundKey('ret1'), 'return-refund:ret1');
assert.equal(exchangeStockKey('exc1', '7'), 'exchange:exc1:7');

console.log('operations.test.ts: all assertions passed');
