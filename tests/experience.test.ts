import assert from 'node:assert/strict';
import {
  freeShippingState,
  paymentShortEn,
  paymentSummary,
  shippingSummary,
} from '../src/lib/commerce';
import {
  applyCartValidation,
  cartLineKey,
  evaluateCartLine,
  type CartValidationItem,
  type ValidationProduct,
} from '../src/lib/cart-validate';
import { normalizeProductSort, normalizeSearchQuery, productSortLabel } from '../src/lib/catalog-query';
import { pickRecommendations } from '../src/lib/recommendations';
import { validateCheckoutFields, type CheckoutValues } from '../src/lib/checkout-validation';
import { nearestAvailableSize, recommendSize } from '../src/lib/size-guide';
import type { CartLine } from '../src/lib/cart-client';

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    productId: 'p1',
    slug: 'piece',
    name: 'PIECE',
    nameAr: 'قطعة',
    size: 'M',
    color: '#111111',
    price: 500,
    qty: 2,
    image: '/img/a.webp',
    ...overrides,
  };
}

function product(overrides: Partial<ValidationProduct> = {}): ValidationProduct {
  return {
    id: 'p1',
    slug: 'piece',
    name: 'PIECE',
    nameAr: 'قطعة',
    price: 750,
    status: 'ACTIVE',
    active: true,
    images: ['/img/a.webp', '/img/b.webp'],
    frames: [],
    variants: ['#111111', '#222222'],
    sizes: [
      { size: 'S', stock: 0, active: true, priceOverride: null, image: null },
      { size: 'M', stock: 3, active: true, priceOverride: null, image: null },
      { size: 'L', stock: 2, active: false, priceOverride: 900, image: null },
    ],
    ...overrides,
  };
}

function okItem(overrides: Partial<CartValidationItem> = {}): CartValidationItem {
  return {
    productId: 'p1',
    size: 'M',
    color: '#111111',
    ok: true,
    reason: null,
    name: 'PIECE',
    nameAr: 'قطعة',
    slug: 'piece',
    image: '/img/a.webp',
    price: 500,
    stock: 3,
    maxQty: 3,
    sizeAvailable: true,
    priced: true,
    ...overrides,
  };
}

function main() {
  // ---------- commerce copy helper ----------
  assert.match(paymentSummary({ instapayEnabled: true, codEnabled: false }), /InstaPay/);
  assert.match(paymentSummary({ instapayEnabled: true, codEnabled: false }), /بانتظار الدفع/);
  assert.doesNotMatch(paymentSummary({ instapayEnabled: true, codEnabled: false }), /الاستلام/);
  assert.match(paymentSummary({ instapayEnabled: false, codEnabled: true }), /الاستلام/);
  assert.match(paymentSummary({ instapayEnabled: true, codEnabled: true }), /InstaPay/);
  assert.match(paymentSummary({ instapayEnabled: true, codEnabled: true }), /الاستلام/);
  assert.match(paymentSummary({ instapayEnabled: false, codEnabled: false }), /غير متاح/);

  assert.equal(paymentShortEn({ instapayEnabled: true, codEnabled: false }), 'INSTAPAY ONLY');
  assert.equal(paymentShortEn({ instapayEnabled: true, codEnabled: true }), 'INSTAPAY + COD');
  assert.equal(paymentShortEn({ instapayEnabled: false, codEnabled: true }), 'CASH ON DELIVERY');
  assert.equal(paymentShortEn({ instapayEnabled: false, codEnabled: false }), 'PAYMENT PAUSED');

  const shipCopy = shippingSummary({ cairo: 70, other: 100, freeOver: 2000 });
  assert.match(shipCopy, /70 EGP/);
  assert.match(shipCopy, /100 EGP/);
  assert.match(shipCopy, /2,000 EGP/);
  assert.doesNotMatch(shipCopy, /الجيزة/);

  const below = freeShippingState(1500, { cairo: 70, other: 100, freeOver: 2000 });
  assert.equal(below.free, false);
  assert.equal(below.remaining, 500);
  assert.equal(below.progress, 75);
  assert.match(below.message, /500 EGP/);

  const over = freeShippingState(2200, { cairo: 70, other: 100, freeOver: 2000 });
  assert.equal(over.free, true);
  assert.equal(over.remaining, 0);
  assert.equal(over.progress, 100);

  const freeAll = freeShippingState(50, { cairo: 70, other: 100, freeOver: 0 });
  assert.equal(freeAll.free, true);
  assert.equal(freeAll.progress, 100);

  // ---------- cart validation: pure line evaluation ----------
  const ok = evaluateCartLine(product(), { productId: 'p1', size: 'm', color: '#222222', qty: 1 }, {});
  assert.equal(ok.ok, true);
  assert.equal(ok.size, 'M');
  assert.equal(ok.price, 750);
  assert.equal(ok.stock, 3);
  assert.equal(ok.maxQty, 3);
  assert.equal(ok.image, '/img/b.webp');

  // max qty capped at 9 regardless of stock
  const huge = evaluateCartLine(
    product({ sizes: [{ size: 'M', stock: 50, active: true, priceOverride: null, image: null }] }),
    { productId: 'p1', size: 'M', color: '', qty: 1 },
    {},
  );
  assert.equal(huge.maxQty, 9);
  assert.equal(huge.ok, true);

  // price override wins
  const override = evaluateCartLine(
    product({ sizes: [{ size: 'M', stock: 2, active: true, priceOverride: 950, image: '/img/size.webp' }] }),
    { productId: 'p1', size: 'M', color: '', qty: 1 },
    {},
  );
  assert.equal(override.price, 950);
  assert.equal(override.image, '/img/size.webp');

  // unknown product
  const missing = evaluateCartLine(null, { productId: 'nope', size: 'M', color: '', qty: 1 }, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.stock, 0);
  assert.equal(missing.maxQty, 0);
  assert.ok(missing.reason);

  // drop gate blocks purchase
  const blocked = evaluateCartLine(product(), { productId: 'p1', size: 'M', color: '', qty: 1 }, { dropPurchasable: false });
  assert.equal(blocked.ok, false);
  assert.match(String(blocked.reason), /غير متاح/);

  // unknown / inactive size
  const badSize = evaluateCartLine(product(), { productId: 'p1', size: 'XL', color: '', qty: 1 }, {});
  assert.equal(badSize.ok, false);
  assert.equal(badSize.sizeAvailable, false);
  const inactiveSize = evaluateCartLine(product(), { productId: 'p1', size: 'L', color: '', qty: 1 }, {});
  assert.equal(inactiveSize.ok, false);
  assert.equal(inactiveSize.sizeAvailable, false);

  // sold out
  const sold = evaluateCartLine(product(), { productId: 'p1', size: 'S', color: '', qty: 1 }, {});
  assert.equal(sold.ok, false);
  assert.equal(sold.stock, 0);
  assert.equal(sold.maxQty, 0);

  // unpriced
  const unpriced = evaluateCartLine(
    product({ price: 0, sizes: [{ size: 'M', stock: 4, active: true, priceOverride: null, image: null }] }),
    { productId: 'p1', size: 'M', color: '', qty: 1 },
    {},
  );
  assert.equal(unpriced.ok, false);
  assert.equal(unpriced.priced, false);

  // ---------- cart validation: apply to stored lines ----------
  assert.equal(
    cartLineKey({ productId: 'p1', size: 'M', color: '#AABBCC' }),
    cartLineKey({ productId: 'p1', size: 'M', color: '#aabbcc' }),
  );

  const clean = applyCartValidation([line()], [okItem()]);
  assert.equal(clean.changed, false);
  assert.equal(clean.issues.length, 0);
  assert.deepEqual(clean.lines, [line()]);

  const clamped = applyCartValidation([line({ qty: 5 })], [okItem({ stock: 3, maxQty: 3 })]);
  assert.equal(clamped.changed, true);
  assert.equal(clamped.lines[0].qty, 3);
  assert.equal(clamped.issues.length, 1);
  assert.equal(clamped.issues[0].kind, 'qty_clamped');
  assert.equal(clamped.issues[0].to, 3);

  const capped = applyCartValidation([line({ qty: 9 })], [okItem({ stock: 20, maxQty: 9 })]);
  assert.equal(capped.changed, false);

  const repriced = applyCartValidation(
    [line({ price: 500, name: 'OLD', slug: 'old', image: '/img/old.webp' })],
    [okItem({ price: 600, name: 'NEW', slug: 'new', image: '/img/new.webp' })],
  );
  assert.equal(repriced.changed, true);
  assert.equal(repriced.lines[0].price, 600);
  assert.equal(repriced.lines[0].name, 'NEW');
  assert.equal(repriced.lines[0].slug, 'new');
  assert.equal(repriced.lines[0].image, '/img/new.webp');
  assert.ok(repriced.issues.some((i) => i.kind === 'price_updated'));

  const invalid = applyCartValidation(
    [line({ productId: 'p1' })],
    [okItem({ ok: false, reason: 'المنتج غير متاح حاليًا', stock: 0, maxQty: 0 })],
  );
  assert.equal(invalid.changed, false);
  assert.equal(invalid.lines[0].qty, 2);
  assert.equal(invalid.issues[0].kind, 'unavailable');
  assert.match(invalid.issues[0].message, /غير متاح/);

  const missingResult = applyCartValidation([line({ productId: 'gone' })], [okItem()]);
  assert.equal(missingResult.issues[0].kind, 'unavailable');
  assert.equal(missingResult.changed, false);

  // Multiple lines: only offending line changes.
  const mixed = applyCartValidation(
    [
      line({ productId: 'p1', size: 'M', qty: 4 }),
      line({ productId: 'p2', size: 'L', color: '', qty: 1, price: 200 }),
    ],
    [
      okItem({ productId: 'p1', size: 'M', stock: 2, maxQty: 2 }),
      okItem({ productId: 'p2', size: 'L', color: '', price: 250, stock: 5, maxQty: 5 }),
    ],
  );
  assert.equal(mixed.lines[0].qty, 2);
  assert.equal(mixed.lines[1].price, 250);
  assert.equal(mixed.issues.length, 2);

  // ---------- shop query normalization ----------
  assert.equal(normalizeSearchQuery('  Hoodie   Black  '), 'Hoodie Black');
  assert.equal(normalizeSearchQuery(''), '');
  assert.equal(normalizeSearchQuery('x'.repeat(200)).length, 80);
  assert.equal(normalizeProductSort('price-asc'), 'price-asc');
  assert.equal(normalizeProductSort('PRICE-DESC'), 'price-desc');
  assert.equal(normalizeProductSort('newest'), 'newest');
  assert.equal(normalizeProductSort('weird'), 'default');
  assert.equal(normalizeProductSort(undefined), 'default');
  assert.ok(productSortLabel('price-asc').length > 0);

  // ---------- recommendation ordering fallback ----------
  const p = (id: string) => ({ id });
  const pickedCurated = pickRecommendations({
    currentId: 'a',
    curated: [p('b'), p('a'), p('b'), p('c')],
    drop: { name: 'DROP 01', products: [p('d'), p('b'), p('e')] },
    collection: [p('f')],
    all: [p('g'), p('a')],
    curatedLimit: 2,
    relatedLimit: 4,
  });
  assert.deepEqual(pickedCurated.curated.map((x) => x.id), ['b', 'c']);
  assert.equal(pickedCurated.relatedKind, 'drop');
  assert.equal(pickedCurated.dropName, 'DROP 01');
  assert.deepEqual(pickedCurated.related.map((x) => x.id), ['d', 'e']);

  const fallbackCollection = pickRecommendations({
    currentId: 'a',
    curated: [],
    drop: { name: 'DROP 01', products: [p('a')] },
    collection: [p('c'), p('c'), p('a'), p('d')],
    all: [p('x')],
  });
  assert.deepEqual(fallbackCollection.curated, []);
  assert.equal(fallbackCollection.relatedKind, 'collection');
  assert.deepEqual(fallbackCollection.related.map((x) => x.id), ['c', 'd']);

  const fallbackAll = pickRecommendations({
    currentId: 'a',
    curated: [],
    drop: null,
    collection: [],
    all: [p('x'), p('a'), p('y'), p('x')],
  });
  assert.equal(fallbackAll.relatedKind, 'other');
  assert.equal(fallbackAll.dropName, null);
  assert.deepEqual(fallbackAll.related.map((x) => x.id), ['x', 'y']);

  const nothingLeft = pickRecommendations({
    currentId: 'a',
    curated: [p('b')],
    drop: { name: 'DROP 01', products: [p('b'), p('a')] },
    collection: [p('b')],
    all: [p('a'), p('b')],
  });
  assert.deepEqual(nothingLeft.curated.map((x) => x.id), ['b']);
  assert.equal(nothingLeft.relatedKind, null);
  assert.deepEqual(nothingLeft.related, []);

  // ---------- checkout field validation (mirrors order rules) ----------
  const validCheckout: CheckoutValues = {
    name: 'أحمد سيد',
    phone: '01012345678',
    email: 'ahmed@example.com',
    city: 'القاهرة',
    address: 'شارع التحرير، الدور الثالث، شقة 5',
    notes: '',
  };
  assert.deepEqual(validateCheckoutFields(validCheckout), {});
  assert.equal(validateCheckoutFields({ ...validCheckout, phone: '010 1234-5678' }).phone, undefined);
  assert.ok(validateCheckoutFields({ ...validCheckout, name: '' }).name);
  assert.ok(validateCheckoutFields({ ...validCheckout, name: 'أ' }).name);
  assert.ok(validateCheckoutFields({ ...validCheckout, name: 'x'.repeat(81) }).name);
  assert.ok(validateCheckoutFields({ ...validCheckout, phone: '0121234567' }).phone);
  assert.ok(validateCheckoutFields({ ...validCheckout, phone: '010123456789' }).phone);
  assert.ok(validateCheckoutFields({ ...validCheckout, email: 'not-an-email' }).email);
  assert.equal(validateCheckoutFields({ ...validCheckout, email: '' }).email, undefined);
  assert.ok(validateCheckoutFields({ ...validCheckout, city: '' }).city);
  assert.ok(validateCheckoutFields({ ...validCheckout, address: 'قصير' }).address);
  assert.ok(validateCheckoutFields({ ...validCheckout, address: 'x'.repeat(501) }).address);
  assert.ok(validateCheckoutFields({ ...validCheckout, notes: 'x'.repeat(1001) }).notes);

  // ---------- size recommendation (height/weight -> size) ----------
  assert.equal(recommendSize(160, 50), 'S');
  assert.equal(recommendSize(170, 60), 'M');
  assert.equal(recommendSize(175, 68), 'M');
  assert.equal(recommendSize(175, 75), 'L');
  assert.equal(recommendSize(180, 80), 'L');
  assert.equal(recommendSize(180, 92), 'XL');
  assert.equal(recommendSize(185, 95), 'XL');
  assert.equal(recommendSize(195, 120), 'XXL');
  // weight dominates height for garment fit
  assert.equal(recommendSize(190, 55), 'M');
  assert.equal(recommendSize(165, 90), 'XL');
  // boundaries
  assert.equal(recommendSize(120, 35), 'S');
  assert.ok(recommendSize(230, 200));
  assert.equal(recommendSize(119, 70), null);
  assert.equal(recommendSize(231, 70), null);
  assert.equal(recommendSize(170, 34), null);
  assert.equal(recommendSize(170, 201), null);
  assert.equal(recommendSize(Number.NaN, 70), null);
  assert.equal(recommendSize(170, Number.NaN), null);

  assert.equal(nearestAvailableSize('M', ['S', 'M', 'L', 'XL']), 'M');
  assert.equal(nearestAvailableSize('M', ['M']), 'M');
  assert.equal(nearestAvailableSize('XXL', ['S', 'M', 'L']), 'L');
  assert.equal(nearestAvailableSize('S', ['M', 'L', 'XL']), 'M');
  // between two sizes -> size up (matches the brand size tip)
  assert.equal(nearestAvailableSize('L', ['M', 'XL']), 'XL');
  assert.equal(nearestAvailableSize('M', ['ONE SIZE', 'FREE']), null);
  assert.equal(nearestAvailableSize('ONE SIZE', ['M', 'L']), null);
  assert.equal(nearestAvailableSize('m', ['S', 'm', 'L']), 'm');

  console.log('PASS experience lib tests');
}

main();
