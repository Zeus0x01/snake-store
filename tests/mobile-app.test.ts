// Pure unit tests for the SNAKE Admin mobile app helpers (no React Native runtime required).
import assert from 'node:assert/strict';

import {
  adminUrlToRoute,
  createResponseDeduper,
  extractNotificationResponseData,
  extractNotificationResponseId,
  notificationToRoute,
} from '../mobile/src/lib/linking';
import { canSeeModule, canSeeTab, firstAllowedTab } from '../mobile/src/lib/navigation';
import {
  FULFILLMENT_STATUS_OPTIONS,
  buildOrderQuery,
  getOrderActions,
  statusOptionsFor,
} from '../mobile/src/lib/orders';
import {
  formatMoney,
  formatMoneyText,
  orderStatusLabel,
  orderTone,
  paymentMethodLabel,
  paymentStatusLabel,
  timeAgo,
} from '../mobile/src/lib/format';
import {
  buildProductCreatePayload,
  buildProductPatchPayload,
  emptyProductForm,
  validateProductForm,
} from '../mobile/src/lib/product-form';
import {
  authHeaders,
  createSingleFlight,
  isAccessTokenExpired,
  isRefreshTokenExpired,
  parseTokens,
  type Tokens,
} from '../mobile/src/lib/tokens';
import { buildUploadFormData, guessMime, validateUploadCandidate } from '../mobile/src/lib/upload';

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ok  ${name}`);
    });
}

async function main() {
  // ---- tokens -------------------------------------------------------------
  const now = Date.parse('2026-12-24T12:00:00.000Z');
  const tokens: Tokens = {
    accessToken: 'a',
    refreshToken: 'r',
    expiresAt: '2026-12-24T13:00:00.000Z',
    refreshExpiresAt: '2027-01-23T12:00:00.000Z',
  };

  await check('parseTokens accepts a valid token bundle and rejects partial data', () => {
    assert.deepEqual(parseTokens(tokens), tokens);
    assert.equal(parseTokens({ accessToken: 'a' }), null);
    assert.equal(parseTokens(null), null);
    assert.equal(parseTokens('x'), null);
  });

  await check('isAccessTokenExpired honors expiry and a 30s skew', () => {
    assert.equal(isAccessTokenExpired(tokens, now), false);
    assert.equal(isAccessTokenExpired(tokens, now + 59 * 60 * 1000 + 45_000), true);
    assert.equal(isAccessTokenExpired(null, now), true);
  });

  await check('isRefreshTokenExpired reports expired refresh tokens', () => {
    assert.equal(isRefreshTokenExpired(tokens, now), false);
    assert.equal(isRefreshTokenExpired(tokens, Date.parse('2027-02-01T00:00:00.000Z')), true);
  });

  await check('createSingleFlight shares one in-flight refresh across concurrent callers', async () => {
    let calls = 0;
    let resolve: (v: string) => void = () => undefined;
    const fn = createSingleFlight(() => {
      calls += 1;
      return new Promise<string>((r) => {
        resolve = r;
      });
    });
    const p1 = fn();
    const p2 = fn();
    resolve('ok');
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(calls, 1);
    assert.equal(r1, 'ok');
    assert.equal(r2, 'ok');
    const p3 = fn();
    resolve('second');
    assert.equal(await p3, 'second');
    assert.equal(calls, 2);
  });

  await check('authHeaders adds bearer only when tokens exist', () => {
    assert.deepEqual(authHeaders(tokens), { Authorization: 'Bearer a' });
    assert.deepEqual(authHeaders(null), {});
  });

  // ---- format -------------------------------------------------------------
  await check('labels and tones map known statuses', () => {
    assert.equal(orderStatusLabel('SHIPPED'), 'تم الشحن');
    assert.equal(orderStatusLabel('UNKNOWN'), 'UNKNOWN');
    assert.equal(paymentStatusLabel('PAID'), 'مدفوع');
    assert.equal(paymentMethodLabel('COD'), 'الدفع عند الاستلام');
    assert.equal(orderTone('DELIVERED'), 'success');
    assert.equal(orderTone('CANCELLED'), 'danger');
    assert.equal(orderTone('AWAITING_PAYMENT'), 'warning');
    assert.equal(orderTone('WHATEVER'), 'neutral');
  });

  await check('money formatting avoids double currency prefixes', () => {
    assert.equal(formatMoney(1250), 'EGP 1,250');
    assert.equal(formatMoneyText('1,250.00 EGP'), '1,250.00 EGP');
    assert.equal(formatMoneyText('1500'), 'EGP 1,500');
    assert.equal(formatMoneyText(null), '—');
  });

  await check('timeAgo returns Arabic relative labels', () => {
    const base = Date.parse('2026-12-24T12:00:00.000Z');
    assert.equal(timeAgo('2026-12-24T11:59:40.000Z', base), 'الآن');
    assert.equal(timeAgo('2026-12-24T11:30:00.000Z', base), 'قبل 30 د');
    assert.equal(timeAgo('2026-12-24T09:00:00.000Z', base), 'قبل 3 س');
    assert.equal(timeAgo('2026-12-22T12:00:00.000Z', base), 'قبل 2 يوم');
  });

  // ---- orders -------------------------------------------------------------
  await check('buildOrderQuery encodes filters and clamps paging', () => {
    const qs = new URLSearchParams(buildOrderQuery({ q: ' 1002 ', status: 'ALL', paymentStatus: 'PAID', page: 0, pageSize: 500 }));
    assert.equal(qs.get('q'), '1002');
    assert.equal(qs.get('status'), null);
    assert.equal(qs.get('paymentStatus'), 'PAID');
    assert.equal(qs.get('page'), '1');
    assert.equal(qs.get('pageSize'), '100');
    const paidOnly = new URLSearchParams(buildOrderQuery({ paymentReview: true, status: 'CONFIRMED' }));
    assert.equal(paidOnly.get('paymentReview'), '1');
    assert.equal(paidOnly.get('status'), 'CONFIRMED');
  });

  await check('order action availability respects permissions and terminal states', () => {
    const editor = getOrderActions(['orders.edit', 'orders.view'], { status: 'CONFIRMED' });
    assert.equal(editor.canEdit, true);
    assert.equal(editor.canRefund, false);
    assert.equal(getOrderActions(['orders.edit'], { status: 'CANCELLED' }).canEdit, false);
    assert.equal(getOrderActions([], { status: 'CONFIRMED' }).canEdit, false);
    assert.equal(getOrderActions(['orders.edit', 'finance.manage'], { status: 'DELIVERED' }).canRefund, true);
  });

  await check('statusOptionsFor keeps cancelled terminal and trims delivered', () => {
    assert.deepEqual(statusOptionsFor('CANCELLED'), ['CANCELLED']);
    const delivered = statusOptionsFor('DELIVERED');
    assert.deepEqual(delivered, ['DELIVERED', 'RETURNED', 'REFUNDED']);
    assert.deepEqual(statusOptionsFor('PLACED'), ['PLACED', 'CONFIRMED', 'CANCELLED']);
    assert.deepEqual(FULFILLMENT_STATUS_OPTIONS, [
      'UNFULFILLED',
      'PROCESSING',
      'READY',
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'RETURNED',
    ]);
  });

  // ---- notification deep links --------------------------------------------
  await check('adminUrlToRoute maps safe admin URLs and rejects external or unsafe paths', () => {
    assert.equal(adminUrlToRoute('/admin/orders/ord_123'), '/orders/ord_123');
    assert.equal(adminUrlToRoute('/admin/orders/ord_123?x=1#top'), '/orders/ord_123');
    assert.equal(adminUrlToRoute('/admin/products/prod-9'), '/products/prod-9');
    assert.equal(adminUrlToRoute('/admin/customers/c1'), '/customers/c1');
    assert.equal(adminUrlToRoute('/admin/notifications'), '/notifications');
    assert.equal(adminUrlToRoute('/admin/drops'), '/drops');
    assert.equal(adminUrlToRoute('/admin/store-control'), '/store-control');
    assert.equal(adminUrlToRoute('/admin/tasks'), '/more');
    assert.equal(adminUrlToRoute('https://evil.example/admin/orders/x'), null);
    assert.equal(adminUrlToRoute('/admin/orders/../../evil'), null);
    assert.equal(adminUrlToRoute('/admin/orders/a b'), null);
    assert.equal(adminUrlToRoute('/admin/unknown'), null);
  });

  await check('notificationToRoute prefers url, then ids/screens, and falls back to notifications', () => {
    assert.equal(notificationToRoute({ url: '/admin/orders/abc' }), '/orders/abc');
    assert.equal(notificationToRoute({ url: 'https://evil.example', relatedOrderId: 'ord_7' }), '/orders/ord_7');
    assert.equal(notificationToRoute({ screen: 'product', id: 'p1' }), '/products/p1');
    assert.equal(notificationToRoute({ screen: 'CUSTOMER', id: 'c2' }), '/customers/c2');
    assert.equal(notificationToRoute({ screen: 'drops' }), '/drops');
    assert.equal(notificationToRoute(null), '/notifications');
    assert.equal(notificationToRoute({ url: '/admin/orders/..', relatedOrderId: 'bad id' }), '/notifications');
  });

  await check('extractNotificationResponseData and id read nested payloads safely', () => {
    const response = {
      notification: {
        date: 123,
        request: { identifier: 'notif-1', content: { data: { url: '/admin/orders/o1' } } },
      },
    };
    assert.deepEqual(extractNotificationResponseData(response), { url: '/admin/orders/o1' });
    assert.equal(extractNotificationResponseId(response), 'notif-1');
    assert.equal(extractNotificationResponseData({}), null);
    assert.equal(extractNotificationResponseId(null), null);
  });

  await check('response deduper blocks repeated ids and keeps a bounded window', () => {
    const dedupe = createResponseDeduper(2);
    assert.equal(dedupe.isDuplicate('a'), false);
    assert.equal(dedupe.isDuplicate('a'), true);
    assert.equal(dedupe.isDuplicate('b'), false);
    assert.equal(dedupe.isDuplicate('c'), false);
    assert.equal(dedupe.isDuplicate('a'), false); // evicted from the window
    assert.equal(dedupe.isDuplicate(null), false);
  });

  // ---- navigation visibility ----------------------------------------------
  await check('tab and module visibility follow permissions', () => {
    assert.equal(canSeeTab('orders', ['orders.view']), true);
    assert.equal(canSeeTab('orders', ['products.view']), false);
    assert.equal(canSeeTab('more', []), true);
    assert.equal(canSeeTab('inventory', ['admin.full']), true);
    assert.equal(canSeeModule('finance', ['finance.view']), true);
    assert.equal(canSeeModule('finance', ['orders.view']), false);
    assert.equal(canSeeModule('store-control', ['settings.manage']), true);
    assert.equal(canSeeModule('operations', ['orders.view']), true);
    assert.equal(canSeeModule('automations', ['automation.view']), true);
    assert.equal(firstAllowedTab(['orders.view']), 'orders');
    assert.equal(firstAllowedTab([]), 'more');
  });

  // ---- product form -------------------------------------------------------
  await check('validateProductForm flags missing name/price/image and bad sizes', () => {
    const empty = validateProductForm(emptyProductForm());
    assert.equal(empty.ok, false);
    assert.ok(empty.errors.name);
    assert.ok(empty.errors.price);
    assert.ok(empty.errors.image);

    const dup = validateProductForm({
      ...emptyProductForm(),
      name: 'SNAKE Tee',
      price: '500',
      image: 'https://example.com/a.jpg',
      sizes: [
        { size: 'M', stock: '3', priceOverride: '' },
        { size: 'm', stock: '1', priceOverride: '' },
      ],
    });
    assert.equal(dup.ok, false);
    assert.ok(dup.errors['size-1']);
  });

  await check('product create payload has the API contract shape', () => {
    const values = {
      ...emptyProductForm(),
      name: ' SNAKE Hoodie ',
      price: '1200',
      compareAtPrice: '1500',
      cost: '600',
      blurb: 'Heavyweight cotton',
      status: 'ACTIVE',
      lowStockLimit: '3',
      image: 'https://example.com/hoodie.jpg',
      sizes: [{ size: 'l', stock: '4', priceOverride: '1250' }],
    };
    assert.equal(validateProductForm(values).ok, true);
    const payload = buildProductCreatePayload(values);
    assert.equal(payload.name, 'SNAKE Hoodie');
    assert.equal(payload.price, 1200);
    assert.equal(payload.compareAtPrice, 1500);
    assert.equal(payload.cost, 600);
    assert.equal(payload.active, true);
    assert.equal(payload.lowStockLimit, 3);
    assert.deepEqual(payload.images, ['https://example.com/hoodie.jpg']);
    assert.deepEqual(payload.sizes, [{ size: 'L', stock: 4, priceOverride: 1250 }]);
  });

  await check('product patch payload only includes changed fields and preserves ids/skus', () => {
    const original = {
      name: 'SNAKE Tee',
      price: 500,
      cost: null as number | null,
      compareAtPrice: null as number | null,
      blurb: 'Soft',
      status: 'ACTIVE',
      lowStockLimit: null as number | null,
      image: 'https://example.com/a.jpg',
      sizes: [{ size: 'M', stock: 3, priceOverride: null as number | null }],
    };
    const unchanged = { ...emptyProductForm(), name: 'SNAKE Tee', price: '500', blurb: 'Soft', status: 'ACTIVE', image: 'https://example.com/a.jpg', sizes: [{ size: 'M', stock: '3', priceOverride: '' }] };
    assert.deepEqual(buildProductPatchPayload(unchanged, original), {});
    const changed = buildProductPatchPayload({ ...unchanged, price: '550', sizes: [{ size: 'M', stock: '5', priceOverride: '' }] }, original);
    assert.deepEqual(changed, { price: 550, sizes: [{ size: 'M', stock: 5, priceOverride: null }] });
    assert.equal('sku' in changed, false);
    assert.equal('id' in changed, false);
  });

  // ---- upload -------------------------------------------------------------
  await check('upload validation rejects bad types and oversize files', () => {
    assert.equal(validateUploadCandidate({ uri: '' }), 'لم يتم اختيار صورة');
    assert.ok(validateUploadCandidate({ uri: 'file://a.jpg', fileSize: 5 * 1024 * 1024 }));
    assert.ok(validateUploadCandidate({ uri: 'file://a.pdf', name: 'a.pdf', mimeType: 'application/pdf' }));
    assert.equal(validateUploadCandidate({ uri: 'file://a.jpg', name: 'a.jpg', mimeType: 'image/jpeg', fileSize: 1000 }), null);
  });

  await check('upload form data uses the existing media contract field names', () => {
    const form = buildUploadFormData({ uri: 'file://a.jpg', name: 'photo.jpg', mimeType: 'image/jpeg' }, { folder: 'products', alt: 'tee' });
    assert.equal(typeof (form as unknown as { get: (k: string) => unknown }).get, 'function');
    assert.equal((form as unknown as { get: (k: string) => unknown }).get('folder'), 'products');
    assert.equal((form as unknown as { get: (k: string) => unknown }).get('alt'), 'tee');
    assert.ok((form as unknown as { get: (k: string) => unknown }).get('file'));
    assert.equal(guessMime('x.PNG'), 'image/png');
    assert.equal(guessMime('x.webp'), 'image/webp');
    assert.equal(guessMime('x'), 'image/jpeg');
  });

  console.log(`\n${passed} mobile-app checks passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
