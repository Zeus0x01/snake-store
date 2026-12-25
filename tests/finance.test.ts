import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  cairoDateOf,
  cairoDayStartUtc,
  monthRangeSlices,
  resolveDateRange,
  todayCairo,
} from '../src/lib/dates';
import { dec, moneyText, parseMoneyInput, ratio, roundMoney } from '../src/lib/decimal';
import { hasPermission, permissionsFor } from '../src/lib/permissions';
import { normalizeAttribution } from '../src/lib/orders';
import {
  createAdExpense,
  createCapitalMovement,
  createExpense,
  updateAdExpense,
  updateCapitalMovement,
  updateExpense,
  voidAdExpense,
  voidCapitalMovement,
  voidExpense,
} from '../src/server/finance-admin';
import { getFinanceDashboard, recordOrderRefund } from '../src/server/finance';
import { buildFinanceReport, renderReportText } from '../src/server/finance-reports';

const prisma = new PrismaClient();

function assertThrowsStatus(fn: () => Promise<unknown>, status: number) {
  return assert.rejects(fn, (error: unknown) => {
    assert.equal((error as { status?: number }).status, status);
    return true;
  });
}

async function main() {
  requireIsolatedTestDatabase();
  // ---------- Pure helpers ----------
  assert.equal(moneyText(roundMoney('1.005')), '1.01');
  assert.equal(parseMoneyInput('1,234.50', { max: '2000' })?.toFixed(2), '1234.50');
  assert.equal(parseMoneyInput('  '), null);
  assert.throws(() => parseMoneyInput('12.345'));
  assert.throws(() => parseMoneyInput('-1'));
  assert.throws(() => parseMoneyInput('0'));
  assert.throws(() => parseMoneyInput('2000.01', { max: '2000' }));
  assert.equal(ratio(10, 0), null);
  assert.equal(ratio('2', '3', 4)?.toFixed(4), '0.6667');

  assert.equal(cairoDateOf(new Date('2026-01-15T00:00:00.000Z')), '2026-01-15');
  assert.equal(cairoDayStartUtc('2026-01-15').toISOString(), '2026-01-14T22:00:00.000Z');
  assert.equal(cairoDayStartUtc('2026-07-01').toISOString(), '2026-06-30T21:00:00.000Z');
  const todayRange = resolveDateRange({ period: 'today', now: new Date('2026-01-15T23:30:00.000Z') });
  assert.equal(todayRange.from, '2026-01-16');
  assert.equal(todayRange.endExclusive.toISOString(), '2026-01-16T22:00:00.000Z');
  const weekRange = resolveDateRange({ period: '7d', now: new Date('2026-01-15T12:00:00.000Z') });
  assert.equal(weekRange.from, '2026-01-09');
  assert.equal(weekRange.to, '2026-01-15');
  const dlight = resolveDateRange({ period: 'today', now: new Date('2026-04-24T12:00:00.000Z') });
  assert.equal(dlight.from, '2026-04-24');
  assert.ok(dlight.endExclusive.getTime() > dlight.start.getTime());
  const custom = resolveDateRange({ period: 'custom', from: '2001-03-01', to: '2001-03-31' });
  const slices = monthRangeSlices(resolveDateRange({ period: 'custom', from: '2001-01-15', to: '2001-03-10' }));
  assert.equal(slices.length, 3);
  assert.equal(slices[0].from, '2001-01-15');
  assert.equal(slices[0].to, '2001-01-31');
  assert.equal(slices[2].to, '2001-03-10');
  assert.throws(() => resolveDateRange({ period: 'custom', from: '2001-03-02', to: '2001-03-01' }), RangeError);
  assert.throws(() => resolveDateRange({ period: 'custom', from: '2000-01-01', to: '2002-01-01' }), RangeError);
  assert.equal(todayCairo(new Date('2026-01-15T23:30:00.000Z')), '2026-01-16');

  for (const perm of [
    'finance.view',
    'finance.expenses',
    'finance.capital',
    'finance.export',
    'finance.manage',
    'meta.view',
    'meta.manage',
  ] as const) {
    assert.equal(hasPermission('OWNER', perm), true, `OWNER ${perm}`);
    assert.equal(hasPermission('MANAGER', perm), true, `MANAGER ${perm}`);
    assert.equal(hasPermission('CONTENT_EDITOR', perm), false, `CONTENT_EDITOR ${perm}`);
    assert.equal(hasPermission('ORDER_STAFF', perm), false, `ORDER_STAFF ${perm}`);
  }
  assert.equal(permissionsFor('UNKNOWN').includes('orders.view'), true);
  assert.equal(permissionsFor('UNKNOWN').includes('finance.view'), false);

  const normalized = normalizeAttribution({
    utmSource: ' facebook ',
    utmMedium: 'paid',
    utmCampaign: 'c'.repeat(300),
    fbclid: 'click',
    fbp: 'fb.1.1.2',
    landingPage: '/product/x?utm_source=facebook',
    referrer: 'https://facebook.com/',
    utmTerm: 123,
  });
  assert.equal(normalized.utmSource, 'facebook');
  assert.equal(normalized.utmCampaign?.length, 200);
  assert.equal(normalized.fbclid, 'click');
  assert.equal(normalized.utmTerm, null);
  assert.equal(normalized.landingPage, '/product/x?utm_source=facebook');

  assert.match(renderReportText([['=HYPERLINK("http://x")', '-123.00', '+cmd']], 'csv'), /"?'=HYPERLINK/);
  assert.match(renderReportText([['=1+1']], 'csv'), /'=1\+1/);
  assert.match(renderReportText([['=1+1']], 'xls'), /'=1\+1/);
  assert.ok(renderReportText([['-123.00']], 'csv').includes('-123.00'));
  assert.ok(!renderReportText([['-123.00']], 'csv').includes("'-123.00"));

  // ---------- Integration setup ----------
  const admin = await prisma.adminUser.findFirst({ where: { role: 'OWNER' }, select: { id: true } });
  assert.ok(admin, 'An OWNER admin is required for audit-logged finance tests');
  const adminId = admin.id;
  const prefix = `test-fin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const productId = `${prefix}-p1`;
  const product2Id = `${prefix}-p2`;
  const customer1Id = `${prefix}-c1`;
  const customer2Id = `${prefix}-c2`;
  const orderIds: string[] = [];
  const crudExpenseIds: string[] = [];
  const crudCapitalIds: string[] = [];
  const crudAdIds: string[] = [];
  const startedAt = new Date();
  // Existing live inventory is included in totals; capture it before adding test fixtures.
  const baselineInventory = await prisma.product.findMany({ where: { active: true }, include: { sizes: true } });
  let baselineQty = 0;
  let baselineUncostedQty = 0;
  let baselineRetailValue = new Prisma.Decimal(0);
  for (const product of baselineInventory) {
    for (const variant of product.sizes) {
      baselineQty += variant.stock;
      baselineRetailValue = baselineRetailValue.add(new Prisma.Decimal(variant.priceOverride ?? product.price).times(variant.stock));
      if ((variant.costOverride ?? product.cost ?? null) === null) baselineUncostedQty += variant.stock;
    }
  }
  const range = resolveDateRange({ period: 'custom', from: '2001-03-01', to: '2001-03-31' });
  const day = (value: string) => cairoDayStartUtc(value);
  let initialLStock = 0;

  try {
    await prisma.product.create({
      data: {
        id: productId,
        slug: `${prefix}-p1`,
        name: 'Finance Test Product',
        nameAr: 'منتج اختبار',
        type: 'test',
        code: 'TST',
        sizeLabel: 'Size',
        sub: 'Test',
        blurb: 'Test product',
        price: 250,
        cost: new Prisma.Decimal('100.00'),
        color: 'black',
        accent: 'white',
        care: 'none',
        active: true,
        status: 'ACTIVE',
      },
    });
    await prisma.sizeStock.createMany({
      data: [
        {
          productId,
          size: 'M',
          stock: 10,
          priceOverride: 300,
          costOverride: new Prisma.Decimal('80.00'),
          active: true,
        },
        {
          productId,
          size: 'L',
          stock: 5,
          priceOverride: null,
          costOverride: null,
          active: true,
        },
      ],
    });
    initialLStock = 5;
    await prisma.product.create({
      data: {
        id: product2Id,
        slug: `${prefix}-p2`,
        name: 'Uncosted Test Product',
        nameAr: 'منتج بلا تكلفة',
        type: 'test',
        code: 'TST2',
        sizeLabel: 'Size',
        sub: 'Test',
        blurb: 'Uncosted',
        price: 100,
        cost: null,
        color: 'black',
        accent: 'white',
        care: 'none',
        active: true,
        status: 'ACTIVE',
      },
    });
    await prisma.sizeStock.create({
      data: { productId: product2Id, size: 'U', stock: 2, active: true },
    });
    await prisma.customer.createMany({
      data: [
        { id: customer1Id, phone: `0100${Date.now().toString().slice(-7)}`, name: 'Test Customer 1', firstOrderAt: day('2001-03-05') },
        { id: customer2Id, phone: `0101${Date.now().toString().slice(-7)}`, name: 'Test Customer 2', firstOrderAt: day('2001-03-10') },
      ],
    });

    const createOrder = async (input: {
      key: string;
      createdAt: string;
      status: string;
      paymentMethod: string;
      paymentStatus: string;
      total: number;
      subtotal: number;
      shipping?: number;
      discountAmount?: number;
      collectedAt?: string | null;
      item: { size: string; qty: number; price: number; unitCost: string | null };
      shippingCost?: number | null;
      paymentFee?: string | null;
      tracked?: boolean;
      customerId?: string | null;
      restockedAt?: string | null;
      returnedAt?: string | null;
      refundedAt?: string | null;
    }) => {
      const id = `${prefix}-${input.key}`;
      const number = `TST-${prefix}-${input.key}`.slice(0, 60);
      await prisma.order.create({
        data: {
          id,
          number,
          status: input.status,
          paymentMethod: input.paymentMethod,
          paymentStatus: input.paymentStatus,
          subtotal: input.subtotal,
          shipping: input.shipping ?? 0,
          discountAmount: input.discountAmount ?? 0,
          total: input.total,
          customerName: 'Test Customer',
          phone: '01012345678',
          email: 'test@example.com',
          city: 'Cairo',
          address: 'Test address',
          createdAt: day(input.createdAt),
          collectedAt: input.collectedAt ? day(input.collectedAt) : null,
          shippingCost: input.shippingCost ?? null,
          paymentFee: input.paymentFee == null ? null : new Prisma.Decimal(input.paymentFee),
          utmSource: input.tracked ? 'facebook' : null,
          utmMedium: input.tracked ? 'paid' : null,
          utmCampaign: input.tracked ? 'Camp Test' : null,
          utmContent: input.tracked ? 'creative-a' : null,
          utmTerm: input.tracked ? 'term-a' : null,
          fbclid: input.tracked ? 'fbclid-test' : null,
          fbp: input.tracked ? 'fb.1.1.1' : null,
          fbc: input.tracked ? 'fb.1.1.fbclid-test' : null,
          landingPage: input.tracked ? '/product/test' : null,
          referrer: input.tracked ? 'https://facebook.com/' : null,
          customerId: input.customerId ?? null,
          restockedAt: input.restockedAt ? day(input.restockedAt) : null,
          returnedAt: input.returnedAt ? day(input.returnedAt) : null,
          refundedAt: input.refundedAt ? day(input.refundedAt) : null,
          items: {
            create: [
              {
                productId,
                name: 'Finance Test Product',
                size: input.item.size,
                color: 'black',
                price: input.item.price,
                qty: input.item.qty,
                unitCost: input.item.unitCost == null ? null : new Prisma.Decimal(input.item.unitCost),
              },
            ],
          },
        },
      });
      orderIds.push(id);
      return id;
    };

    await createOrder({
      key: 'a1',
      createdAt: '2001-03-05',
      status: 'CONFIRMED',
      paymentMethod: 'INSTAPAY',
      paymentStatus: 'PAID',
      subtotal: 600,
      shipping: 50,
      total: 650,
      collectedAt: '2001-03-05',
      item: { size: 'M', qty: 2, price: 300, unitCost: '80.00' },
      shippingCost: 40,
      paymentFee: '10.00',
      tracked: true,
      customerId: customer1Id,
    });
    await createOrder({
      key: 'a2',
      createdAt: '2001-03-10',
      status: 'DELIVERED',
      paymentMethod: 'COD',
      paymentStatus: 'PAID',
      subtotal: 500,
      shipping: 30,
      discountAmount: 50,
      total: 480,
      collectedAt: '2001-03-12',
      item: { size: 'L', qty: 2, price: 250, unitCost: '100.00' },
      shippingCost: 25,
      tracked: true,
      customerId: customer2Id,
    });
    await createOrder({
      key: 'a3',
      createdAt: '2001-03-15',
      status: 'SHIPPED',
      paymentMethod: 'COD',
      paymentStatus: 'UNPAID',
      subtotal: 250,
      shipping: 40,
      total: 290,
      item: { size: 'L', qty: 1, price: 250, unitCost: '100.00' },
      shippingCost: 20,
    });
    await prisma.order.create({
      data: {
        id: `${prefix}-d`,
        number: `TST-${prefix}-d`.slice(0, 60),
        status: 'CANCELLED',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        subtotal: 300,
        shipping: 30,
        total: 330,
        customerName: 'Cancelled',
        phone: '01012345679',
        city: 'Cairo',
        address: 'Cancelled address',
        createdAt: day('2001-03-16'),
        items: {
          create: [{ productId, name: 'Finance Test Product', size: 'M', color: 'black', price: 300, qty: 1, unitCost: new Prisma.Decimal('80.00') }],
        },
      },
    });
    orderIds.push(`${prefix}-d`);
    await createOrder({
      key: 'e',
      createdAt: '2001-03-17',
      status: 'RETURNED',
      paymentMethod: 'COD',
      paymentStatus: 'PAID',
      subtotal: 300,
      shipping: 20,
      total: 320,
      collectedAt: '2001-03-18',
      item: { size: 'M', qty: 1, price: 300, unitCost: '80.00' },
      returnedAt: '2001-03-19',
    });
    await createOrder({
      key: 'f',
      createdAt: '2001-03-19',
      status: 'REFUNDED',
      paymentMethod: 'COD',
      paymentStatus: 'REFUNDED',
      subtotal: 300,
      total: 300,
      collectedAt: '2001-03-20',
      item: { size: 'M', qty: 1, price: 300, unitCost: '80.00' },
      refundedAt: '2001-03-22',
      restockedAt: '2001-03-22',
    });
    await createOrder({
      key: 'g',
      createdAt: '2001-03-08',
      status: 'DELIVERED',
      paymentMethod: 'COD',
      paymentStatus: 'PAID',
      subtotal: 300,
      shipping: 20,
      total: 320,
      collectedAt: '2001-03-09',
      item: { size: 'M', qty: 1, price: 300, unitCost: '80.00' },
      shippingCost: 10,
      paymentFee: '15.00',
    });

    await prisma.refund.create({
      data: {
        orderId: `${prefix}-g`,
        amount: new Prisma.Decimal('70.20'),
        reason: 'Partial refund test',
        restock: false,
        idempotencyKey: `${prefix}-g-refund`,
        createdAt: day('2001-03-25'),
      },
    });
    await prisma.refund.create({
      data: {
        orderId: `${prefix}-f`,
        amount: new Prisma.Decimal('300.00'),
        reason: 'Full refund test',
        restock: true,
        idempotencyKey: `${prefix}-f-refund`,
        createdAt: day('2001-03-21'),
      },
    });

    // Capital movements: one opening movement before range and in-range movements.
    const capitalRows = [
      { type: 'INITIAL_CAPITAL', date: '2001-02-20', amount: '1000.00', desc: 'Initial capital' },
      { type: 'ADDITIONAL_CAPITAL', date: '2001-03-02', amount: '200.00', desc: 'Additional capital' },
      { type: 'WITHDRAWAL', date: '2001-03-28', amount: '100.00', desc: 'Owner withdrawal' },
      { type: 'INVENTORY_INVESTMENT', date: '2001-03-01', amount: '50.00', desc: 'Inventory purchase' },
    ];
    for (const [index, row] of capitalRows.entries()) {
      await prisma.capitalMovement.create({
        data: {
          type: row.type,
          date: day(row.date),
          amount: new Prisma.Decimal(row.amount),
          description: row.desc,
          idempotencyKey: `${prefix}-capital-${index}`,
        },
      });
    }

    const expenseRows = [
      { category: 'MARKETING', date: '2001-03-06', amount: '25.00', status: 'PAID', paidAt: '2001-03-06', desc: 'Meta boost' },
      { category: 'SALARIES', date: '2001-03-07', amount: '100.00', status: 'UNPAID', paidAt: null, desc: 'Unpaid salary' },
      { category: 'SHIPPING', date: '2001-03-08', amount: '30.00', status: 'PAID', paidAt: '2001-03-08', desc: 'Courier' },
      { category: 'SOFTWARE', date: '2001-03-09', amount: '20.00', status: 'PAID', paidAt: '2001-03-09', desc: 'Software' },
      { category: 'OTHER', date: '2001-03-11', amount: '999.00', status: 'PAID', paidAt: '2001-03-11', desc: 'Voided', voided: true },
    ];
    for (const [index, row] of expenseRows.entries()) {
      await prisma.expense.create({
        data: {
          category: row.category,
          date: day(row.date),
          amount: new Prisma.Decimal(row.amount),
          description: row.desc,
          paymentStatus: row.status,
          paidAt: row.paidAt ? day(row.paidAt) : null,
          voidedAt: row.voided ? new Date() : null,
          voidReason: row.voided ? 'Voided test' : null,
          idempotencyKey: `${prefix}-expense-${index}`,
        },
      });
    }

    const adRows = [
      { currency: 'EGP', date: '2001-03-12', amount: '50.00', attr: '200.00', status: 'PAID', paidAt: '2001-03-12', name: 'Manual EGP' },
      { currency: 'EGP', date: '2001-03-14', amount: '30.00', attr: '0.00', status: 'UNPAID', paidAt: null, name: 'Manual EGP unpaid' },
      { currency: 'USD', date: '2001-03-13', amount: '40.00', attr: '500.00', status: 'PAID', paidAt: '2001-03-13', name: 'Manual USD' },
    ];
    for (const [index, row] of adRows.entries()) {
      await prisma.adExpense.create({
        data: {
          platform: 'MANUAL',
          campaignName: row.name,
          date: day(row.date),
          amount: new Prisma.Decimal(row.amount),
          attributedRevenue: new Prisma.Decimal(row.attr),
          currency: row.currency,
          paymentStatus: row.status,
          paidAt: row.paidAt ? day(row.paidAt) : null,
          idempotencyKey: `${prefix}-ad-${index}`,
        },
      });
    }

    const metaInsights = [
      { objectId: 'cmp-eg-1', date: '2001-03-05', currency: 'EGP', spend: '100.00', purchases: 3, purchaseValue: '300.00', impressions: 1000, reach: 800, clicks: 50, linkClicks: 40 },
      { objectId: 'cmp-eg-1', date: '2001-03-10', currency: 'EGP', spend: '50.00', purchases: 1, purchaseValue: '100.00', impressions: 500, reach: 400, clicks: 20, linkClicks: 10 },
      { objectId: 'cmp-usd-1', date: '2001-03-10', currency: 'USD', spend: '50.00', purchases: 1, purchaseValue: '100.00', impressions: 100, reach: 100, clicks: 5, linkClicks: 5 },
    ];
    for (const row of metaInsights) {
      await prisma.metaInsightDaily.create({
        data: {
          accountId: 'act_test',
          level: 'CAMPAIGN',
          objectId: row.objectId,
          objectName: row.objectId,
          date: row.date,
          currency: row.currency,
          spend: new Prisma.Decimal(row.spend),
          purchases: row.purchases,
          purchaseValue: new Prisma.Decimal(row.purchaseValue),
          impressions: row.impressions,
          reach: row.reach,
          clicks: row.clicks,
          linkClicks: row.linkClicks,
        },
      });
    }

    // ---------- Finance dashboard assertions ----------
    const dashboard = await getFinanceDashboard(range);
    assert.equal(dashboard.currency, 'EGP');
    assert.equal(dashboard.overview.grossRevenue, '1790.00');
    assert.equal(dashboard.overview.netRevenue, '1669.80');
    assert.equal(dashboard.overview.cogs, '540.00');
    assert.equal(dashboard.overview.grossProfit, '1129.80');
    assert.equal(dashboard.overview.operatingExpenses, '350.00');
    assert.equal(dashboard.overview.advertisingSpend, '255.00');
    assert.equal(dashboard.overview.netProfit, '524.80');
    assert.equal(dashboard.overview.totalOrders, 7);
    assert.equal(dashboard.overview.recognizedOrders, 4);
    assert.equal(dashboard.overview.averageOrderValue, '417.45');
    assert.equal(dashboard.overview.availableCash, '2624.80');
    assert.equal(dashboard.overview.inventoryValuation, '1300.00');
    assert.equal(dashboard.overview.totalInvestedCapital, '1624.80');
    assert.equal(dashboard.overview.collectedRevenue, '1699.80');
    assert.equal(dashboard.overview.roas, '2.3529');
    assert.deepEqual(dashboard.overview.uncostedWarnings, {
      soldQty: 0,
      returnedQty: 0,
      inventoryQty: baselineUncostedQty + 2,
      nonEgpMetaCurrencies: ['USD'],
    });

    const expectedProfitMargin = dec('524.80').times(100).div('1669.80').toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
    assert.equal(dashboard.pnl.profitMarginPct, expectedProfitMargin);
    assert.equal(dashboard.pnl.grossProductSales, '1650.00');
    assert.equal(dashboard.pnl.shippingRevenue, '140.00');
    assert.equal(dashboard.pnl.discounts, '50.00');
    assert.equal(dashboard.pnl.refunds, '70.20');
    assert.equal(dashboard.pnl.fulfillmentCosts, '120.00');
    assert.equal(dashboard.pnl.operatingExpensesManual, '150.00');
    assert.equal(dashboard.pnl.inventoryLossCost, '80.00');
    assert.equal(dashboard.pnl.operatingProfit, '779.80');
    assert.equal(dashboard.pnl.cancelledOrders, 1);
    assert.equal(dashboard.pnl.returnedOrRefundedOrders, 2);
    assert.equal(dashboard.pnl.deliveredOrders, 2);
    assert.equal(dashboard.pnl.partialRefundCount, 1);
    assert.equal('adsSpend' in dashboard.pnl, false);

    assert.equal(dashboard.marketing.adSpend, '255.00');
    assert.equal(dashboard.marketing.metaSpend, '150.00');
    assert.equal(dashboard.marketing.manualAdSpend, '80.00');
    assert.equal(dashboard.marketing.marketingExpenses, '25.00');
    assert.equal(dashboard.marketing.metaAttributedRevenue, '400.00');
    assert.equal(dashboard.marketing.manualAttributedRevenue, '200.00');
    assert.equal(dashboard.marketing.attributedRevenue, '600.00');
    assert.equal(dashboard.marketing.metaRoas, '2.6667');
    assert.equal(dashboard.marketing.cpa, '127.50');
    assert.equal(dashboard.marketing.cac, '127.50');
    assert.equal(dashboard.marketing.costPerOrder, '127.50');
    assert.equal(dashboard.marketing.conversionRatePct, '4.00');
    assert.equal(dashboard.marketing.trackedOrders, 2);
    assert.equal(dashboard.marketing.confirmedOrders, 2);
    assert.equal(dashboard.marketing.deliveredOrders, 1);
    assert.equal(dashboard.marketing.trackedRevenue, '1130.00');
    assert.equal(dashboard.marketing.trackedCollectedRevenue, '1130.00');
    assert.equal(dashboard.marketing.newCustomers, 2);
    assert.equal(dashboard.marketing.acquiredCustomers, 2);
    assert.equal(dashboard.marketing.metaImpressions, 1500);
    assert.equal(dashboard.marketing.metaReach, 1200);
    assert.equal(dashboard.marketing.metaClicks, 70);
    assert.equal(dashboard.marketing.metaLinkClicks, 50);
    assert.equal(dashboard.marketing.manualAttribution, true);
    assert.equal(dashboard.marketing.breakEvenRoas, dec('1669.80').div(dec('1009.80')).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP).toFixed(4));

    assert.equal(dashboard.cashFlow.openingCash, '1000.00');
    assert.equal(dashboard.cashFlow.customerPaymentsReceived, '650.00');
    assert.equal(dashboard.cashFlow.codCollections, '1420.00');
    assert.equal(dashboard.cashFlow.refundsPaid, '370.20');
    assert.equal(dashboard.cashFlow.supplierPayments, '50.00');
    assert.equal(dashboard.cashFlow.advertisingPayments, '75.00');
    assert.equal(dashboard.cashFlow.shippingPayments, '30.00');
    assert.equal(dashboard.cashFlow.operatingExpensesPaid, '20.00');
    assert.equal(dashboard.cashFlow.capitalInjections, '200.00');
    assert.equal(dashboard.cashFlow.ownerWithdrawals, '100.00');
    assert.equal(dashboard.cashFlow.totalInflows, '2270.00');
    assert.equal(dashboard.cashFlow.totalOutflows, '645.20');
    assert.equal(dashboard.cashFlow.netCashFlow, '1624.80');
    assert.equal(dashboard.cashFlow.closingCash, '2624.80');
    assert.deepEqual(
      [...dashboard.cashFlow.collections.map((row) => row.total)].sort(),
      ['300.00', '320.00', '320.00', '480.00', '650.00'].sort(),
    );

    assert.equal(dashboard.receivables.outstandingReceivables, '290.00');
    assert.equal(dashboard.receivables.receivablesCount, 1);
    assert.equal(dashboard.receivables.unpaidExpenses, '100.00');
    assert.equal(dashboard.receivables.unpaidAdExpenses, '30.00');
    assert.equal(dashboard.receivables.refundsDue, '320.00');
    assert.equal(dashboard.receivables.outstandingPayables, '450.00');

    assert.equal(dashboard.capital.initialCapital, '1000.00');
    assert.equal(dashboard.capital.additionalCapital, '200.00');
    assert.equal(dashboard.capital.contributedCapital, '1200.00');
    assert.equal(dashboard.capital.withdrawals, '100.00');
    assert.equal(dashboard.capital.reinvestedProfits, '424.80');
    assert.equal(dashboard.capital.totalInvestedCapital, '1624.80');
    assert.equal(dashboard.capital.inventoryInvestmentCash, '50.00');
    assert.equal(dashboard.capital.currentCashBalance, '2624.80');

    assert.equal(dashboard.inventory.totalQuantity, baselineQty + 17);
    assert.equal(dashboard.inventory.costValue, '1300.00');
    assert.equal(dashboard.inventory.retailValue, baselineRetailValue.add('4450.00').toFixed(2));
    assert.equal(dashboard.inventory.uncostedQty, baselineUncostedQty + 2);
    assert.equal(dashboard.inventory.uncosted, true);
    assert.equal(dashboard.inventory.soldCost, '540.00');
    assert.equal(dashboard.inventory.damagedLostCost, '80.00');
    const testProductInv = dashboard.inventory.byProduct.find((p) => p.productId === productId);
    assert.ok(testProductInv);
    assert.equal(testProductInv.quantity, 15);
    assert.equal(testProductInv.costValue, '1300.00');
    assert.equal(testProductInv.retailValue, '4250.00');
    const sizeM = testProductInv.variants.find((v) => v.size === 'M');
    const sizeL = testProductInv.variants.find((v) => v.size === 'L');
    assert.equal(sizeM?.unitCost, '80.00');
    assert.equal(sizeM?.costValue, '800.00');
    assert.equal(sizeM?.unitPrice, 300);
    assert.equal(sizeM?.retailValue, '3000.00');
    assert.equal(sizeL?.unitCost, '100.00');
    assert.equal(sizeL?.costValue, '500.00');
    assert.equal(sizeL?.unitPrice, 250);
    assert.equal(sizeL?.retailValue, '1250.00');
    const uncostedInv = dashboard.inventory.byProduct.find((p) => p.productId === product2Id);
    assert.equal(uncostedInv?.uncostedQty, 2);
    assert.equal(uncostedInv?.costValue, '0.00');
    assert.equal(uncostedInv?.retailValue, '200.00');

    // Reports must match dashboard figures.
    const revenueReport = await buildFinanceReport({ type: 'revenue', range, format: 'csv' });
    assert.ok(revenueReport.filename.endsWith('.csv'));
    assert.ok(revenueReport.content.includes('1790.00'));
    assert.ok(revenueReport.content.includes('1669.80'));
    assert.ok(revenueReport.content.includes('540.00'));
    const cashflowReport = await buildFinanceReport({ type: 'cashflow', range, format: 'xls' });
    assert.equal(cashflowReport.contentType, 'application/vnd.ms-excel; charset=utf-8');
    assert.ok(cashflowReport.content.includes('2624.80'));
    assert.ok(cashflowReport.content.includes('370.20'));
    const monthlyReport = await buildFinanceReport({ type: 'monthly_pnl', range, format: 'csv' });
    assert.ok(monthlyReport.content.includes('2001-03-31'));
    assert.ok(monthlyReport.content.includes('524.80'));
    assert.ok(monthlyReport.content.includes(expectedProfitMargin));
    const marketingReport = await buildFinanceReport({ type: 'marketing', range, format: 'csv' });
    assert.ok(marketingReport.content.includes('255.00'));
    assert.ok(marketingReport.content.includes('2.3529'));
    const inventoryReport = await buildFinanceReport({ type: 'inventory', range, format: 'csv' });
    assert.ok(inventoryReport.content.includes('1300.00'));
    const capitalReport = await buildFinanceReport({ type: 'capital', range, format: 'csv' });
    assert.ok(capitalReport.content.includes('1624.80'));
    const expensesReport = await buildFinanceReport({ type: 'expenses', range, format: 'csv' });
    assert.ok(expensesReport.content.includes('150.00'));

    // ---------- Finance admin CRUD, idempotency/audit ----------
    const expenseKey = `${prefix}-crud-expense-key`;
    const createdExpense = await createExpense(adminId, {
      category: 'SOFTWARE',
      date: '2001-04-15',
      amount: '12.34',
      description: 'Test CRUD expense',
      paymentStatus: 'PAID',
      idempotencyKey: expenseKey,
    });
    crudExpenseIds.push(createdExpense.id);
    await assertThrowsStatus(
      () =>
        createExpense(adminId, {
          category: 'SOFTWARE',
          date: '2001-04-15',
          amount: '12.34',
          description: 'Duplicate expense',
          idempotencyKey: expenseKey,
        }),
      409,
    );
    assert.equal(await prisma.expense.count({ where: { idempotencyKey: expenseKey } }), 1);
    const updatedExpense = await updateExpense(adminId, createdExpense.id, { amount: '23.45', description: 'Edited expense' });
    assert.equal(updatedExpense.amount, '23.45');
    const voidedExpense = await voidExpense(adminId, createdExpense.id, 'Test void reason');
    assert.equal(voidedExpense.paymentStatus, 'PAID');
    assert.ok(await prisma.expense.findUnique({ where: { id: createdExpense.id } }).then((r) => r?.voidedAt));
    const expenseAudits = await prisma.activityLog.findMany({
      where: { resourceId: createdExpense.id, action: { in: ['EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_VOIDED'] } },
      select: { action: true },
    });
    assert.deepEqual(expenseAudits.map((r) => r.action).sort(), ['EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_VOIDED']);

    const createdCapital = await createCapitalMovement(adminId, {
      type: 'ADDITIONAL_CAPITAL',
      date: '2001-04-16',
      amount: '5.00',
      description: 'Test capital CRUD',
    });
    crudCapitalIds.push(createdCapital.id);
    const updatedCapital = await updateCapitalMovement(adminId, createdCapital.id, { amount: '6.00', description: 'Edited capital' });
    assert.equal(updatedCapital.amount, '6.00');
    const voidedCapital = await voidCapitalMovement(adminId, createdCapital.id, 'Test capital void');
    assert.ok(await prisma.capitalMovement.findUnique({ where: { id: createdCapital.id } }).then((r) => r?.voidedAt));
    const capitalAudits = await prisma.activityLog.findMany({
      where: { resourceId: createdCapital.id, action: { in: ['CAPITAL_MOVEMENT_CREATED', 'CAPITAL_MOVEMENT_UPDATED', 'CAPITAL_MOVEMENT_VOIDED'] } },
      select: { action: true },
    });
    assert.deepEqual(capitalAudits.map((r) => r.action).sort(), ['CAPITAL_MOVEMENT_CREATED', 'CAPITAL_MOVEMENT_UPDATED', 'CAPITAL_MOVEMENT_VOIDED']);

    const adKey = `${prefix}-crud-ad-key`;
    const createdAd = await createAdExpense(adminId, {
      platform: 'MANUAL',
      campaignName: 'Test CRUD ad',
      date: '2001-04-17',
      amount: '7.50',
      attributedRevenue: '10.00',
      currency: 'EGP',
      paymentStatus: 'PAID',
      idempotencyKey: adKey,
    });
    crudAdIds.push(createdAd.id);
    await assertThrowsStatus(
      () =>
        createAdExpense(adminId, {
          platform: 'MANUAL',
          campaignName: 'Duplicate ad',
          date: '2001-04-17',
          amount: '7.50',
          idempotencyKey: adKey,
        }),
      409,
    );
    const updatedAd = await updateAdExpense(adminId, createdAd.id, { amount: '8.50', attributedRevenue: '12.00' });
    assert.equal(updatedAd.attributedRevenue, '12.00');
    const voidedAd = await voidAdExpense(adminId, createdAd.id, 'Test ad void');
    assert.ok(voidedAd.id);
    const adAudits = await prisma.activityLog.findMany({
      where: { resourceId: createdAd.id, action: { in: ['AD_EXPENSE_CREATED', 'AD_EXPENSE_UPDATED', 'AD_EXPENSE_VOIDED'] } },
      select: { action: true },
    });
    assert.deepEqual(adAudits.map((r) => r.action).sort(), ['AD_EXPENSE_CREATED', 'AD_EXPENSE_UPDATED', 'AD_EXPENSE_VOIDED']);

    // ---------- Refund service: full/partial/idempotency/restock ----------
    const refundOrderIds: string[] = [];
    const makeRefundOrder = async (key: string, amount: number, paymentStatus: string, status: string, qty: number) => {
      const id = `${prefix}-${key}`;
      const number = `TST-${prefix}-${key}`.slice(0, 60);
      await prisma.order.create({
        data: {
          id,
          number,
          status,
          paymentMethod: 'COD',
          paymentStatus,
          subtotal: amount,
          shipping: 0,
          total: amount,
          customerName: 'Refund Test',
          phone: '01012345670',
          city: 'Cairo',
          address: 'Refund address',
          collectedAt: paymentStatus === 'PAID' ? new Date() : null,
          items: {
            create: [
              {
                productId,
                name: 'Finance Test Product',
                size: 'L',
                color: 'black',
                price: amount,
                qty,
                unitCost: new Prisma.Decimal('100.00'),
              },
            ],
          },
        },
      });
      refundOrderIds.push(id);
      orderIds.push(id);
      return id;
    };

    const stockBefore = await prisma.sizeStock.findFirst({ where: { productId, size: 'L' } });
    assert.equal(stockBefore?.stock, initialLStock);
    const rf1 = await makeRefundOrder('rf1', 500, 'PAID', 'CONFIRMED', 2);
    const key1 = `${prefix}-refund-key-1`;
    const refund1 = await recordOrderRefund({ orderId: rf1, adminId, amount: '500.00', reason: 'Full refund', restock: true, idempotencyKey: key1 });
    assert.equal(refund1.amount.toFixed(2), '500.00');
    assert.equal(refund1.restock, true);
    const afterRf1 = await prisma.order.findUnique({ where: { id: rf1 } });
    assert.equal(afterRf1?.status, 'REFUNDED');
    assert.equal(afterRf1?.paymentStatus, 'REFUNDED');
    assert.ok(afterRf1?.refundedAt);
    assert.ok(afterRf1?.restockedAt);
    assert.equal((await prisma.sizeStock.findFirst({ where: { productId, size: 'L' } }))?.stock, initialLStock + 2);
    const refund1Again = await recordOrderRefund({ orderId: rf1, adminId, amount: '500.00', reason: 'Retry', restock: true, idempotencyKey: key1 });
    assert.equal(refund1Again.id, refund1.id);
    assert.equal(await prisma.refund.count({ where: { orderId: rf1 } }), 1);
    assert.equal((await prisma.sizeStock.findFirst({ where: { productId, size: 'L' } }))?.stock, initialLStock + 2);
    await assertThrowsStatus(
      () => recordOrderRefund({ orderId: rf1, adminId, amount: '1.00', reason: 'Over', idempotencyKey: `${prefix}-over` }),
      409,
    );

    const rf2 = await makeRefundOrder('rf2', 1000, 'PAID', 'CONFIRMED', 1);
    await assertThrowsStatus(
      () => recordOrderRefund({ orderId: rf2, adminId, amount: '500.00', reason: 'Reused key', idempotencyKey: key1 }),
      409,
    );
    const partialKey = `${prefix}-refund-key-2`;
    const partial = await recordOrderRefund({ orderId: rf2, adminId, amount: '200.50', reason: 'Partial refund', restock: true, idempotencyKey: partialKey });
    assert.equal(partial.restock, false);
    assert.equal(partial.amount.toFixed(2), '200.50');
    const afterPartial = await prisma.order.findUnique({ where: { id: rf2 } });
    assert.equal(afterPartial?.status, 'CONFIRMED');
    assert.equal(afterPartial?.paymentStatus, 'PAID');
    assert.equal((await prisma.sizeStock.findFirst({ where: { productId, size: 'L' } }))?.stock, initialLStock + 2);
    await assertThrowsStatus(
      () => recordOrderRefund({ orderId: rf2, adminId, amount: '800.00', reason: 'Too much', idempotencyKey: `${prefix}-too-much` }),
      400,
    );
    const remainder = await recordOrderRefund({
      orderId: rf2,
      adminId,
      amount: '799.50',
      reason: 'Remainder full refund',
      restock: true,
      idempotencyKey: `${prefix}-refund-key-3`,
    });
    assert.equal(remainder.restock, true);
    const afterRf2 = await prisma.order.findUnique({ where: { id: rf2 } });
    assert.equal(afterRf2?.status, 'REFUNDED');
    assert.equal(afterRf2?.paymentStatus, 'REFUNDED');
    assert.equal((await prisma.sizeStock.findFirst({ where: { productId, size: 'L' } }))?.stock, initialLStock + 3);
    assert.equal(await prisma.refund.count({ where: { orderId: rf2 } }), 2);

    const rf3 = await makeRefundOrder('rf3', 100, 'UNPAID', 'PLACED', 1);
    await assertThrowsStatus(
      () => recordOrderRefund({ orderId: rf3, adminId, amount: '50.00', reason: 'Unpaid refund' }),
      409,
    );
    assert.equal(await prisma.refund.count({ where: { orderId: rf3 } }), 0);
    for (const id of refundOrderIds) {
      if (!orderIds.includes(id)) orderIds.push(id);
    }

    // Existing business data is untouched (counts can grow only by our test records while running).
    assert.equal(await prisma.product.count({ where: { id: { in: [productId, product2Id] } } }), 2);
  } finally {
    // Cleanup only test records in dependency order.
    const testOrderIds = [...new Set(orderIds)];
    if (testOrderIds.length) {
      await prisma.refund.deleteMany({ where: { orderId: { in: testOrderIds } } });
      await prisma.metaConversionEvent.deleteMany({ where: { orderId: { in: testOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: testOrderIds } } });
    }
    const noLongerUsedOrders = testOrderIds;
    void noLongerUsedOrders;
    await prisma.customer.deleteMany({ where: { id: { in: [customer1Id, customer2Id] } } });
    await prisma.metaInsightDaily.deleteMany({ where: { accountId: 'act_test', date: { gte: '2001-03-01', lte: '2001-03-31' } } });
    await prisma.expense.deleteMany({ where: { idempotencyKey: { startsWith: prefix } } });
    await prisma.capitalMovement.deleteMany({ where: { idempotencyKey: { startsWith: prefix } } });
    await prisma.adExpense.deleteMany({ where: { idempotencyKey: { startsWith: prefix } } });
    await prisma.product.deleteMany({ where: { id: { in: [productId, product2Id] } } });
    const resourceIds = [...crudExpenseIds, ...crudCapitalIds, ...crudAdIds];
    if (resourceIds.length) {
      await prisma.activityLog.deleteMany({
        where: { resourceId: { in: resourceIds }, createdAt: { gte: startedAt } },
      });
    }
    await prisma.$disconnect();
  }
}

main()
  .then(() => {
    console.log('finance.test.ts: all checks passed');
  })
  .catch((error) => {
    console.error('finance.test.ts failed:', error);
    process.exit(1);
  });
