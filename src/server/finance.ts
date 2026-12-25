import { Prisma, type AdExpense, type Expense, type MetaInsightDaily, type Order, type OrderItem, type Refund } from '@prisma/client';
import { prisma } from '@/lib/db';
import { Dec, ZERO, dec, moneyText, parseMoneyInput, ratio, ratioText, percentText, roundMoney } from '@/lib/decimal';
import { cairoDateOf, monthLabel, resolveDateRange, type DateRange } from '@/lib/dates';
import {
  CONFIRMED_ORDER_STATUSES,
  META_TRACKED_SOURCES,
  REVERSED_ORDER_STATUSES,
  adPlatformFromOrder,
} from '@/lib/finance-types';
import { restoreStockForOrder } from '@/server/orders';

export class FinanceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const REVERSED_SET = new Set<string>(REVERSED_ORDER_STATUSES);
const CONFIRMED_SET = new Set<string>(CONFIRMED_ORDER_STATUSES);

function sumDecimals<T>(rows: T[], pick: (row: T) => Prisma.Decimal | number | null | undefined): Prisma.Decimal {
  return rows.reduce((sum, row) => {
    const value = pick(row);
    return value === null || value === undefined ? sum : sum.add(dec(value));
  }, ZERO);
}

function minDateStart(): Date {
  return new Date('2000-01-01T00:00:00.000Z');
}

function isMetaTracked(order: {
  utmSource?: string | null;
  fbclid?: string | null;
  fbc?: string | null;
}): boolean {
  const source = String(order.utmSource || '').trim().toLowerCase();
  return Boolean(order.fbclid || order.fbc || META_TRACKED_SOURCES.includes(source));
}

type PnlOrder = Order & {
  items: OrderItem[];
  customer: { firstOrderAt: Date | null } | null;
};
type PnlRefund = Refund & {
  order:
    | Pick<
        Order,
        | 'id'
        | 'number'
        | 'status'
        | 'subtotal'
        | 'discountAmount'
        | 'shippingDiscount'
        | 'shipping'
        | 'total'
        | 'paymentMethod'
        | 'paymentStatus'
        | 'collectedAt'
      >
    | null;
};
type PnlData = {
  start: Date;
  endExclusive: Date;
  fromDate: string;
  toDate: string;
  orders: PnlOrder[];
  refunds: PnlRefund[];
  expenses: Expense[];
  adExpenses: AdExpense[];
  metaRows: MetaInsightDaily[];
  nonEgpMetaCurrencies: string[];
};

async function loadPnlData(range: DateRange): Promise<PnlData> {
  const [orders, refunds, expenses, adExpenses, metaRows] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: { gte: range.start, lt: range.endExclusive } },
      include: {
        items: true,
        customer: { select: { firstOrderAt: true } },
      },
    }),
    prisma.refund.findMany({
      where: { createdAt: { gte: range.start, lt: range.endExclusive } },
      include: {
        order: {
          select: {
            id: true,
            number: true,
            status: true,
            subtotal: true,
            discountAmount: true,
            shippingDiscount: true,
            shipping: true,
            total: true,
            paymentMethod: true,
            paymentStatus: true,
            collectedAt: true,
          },
        },
      },
    }),
    prisma.expense.findMany({
      where: { date: { gte: range.start, lt: range.endExclusive }, voidedAt: null },
      orderBy: { date: 'desc' },
    }),
    prisma.adExpense.findMany({
      where: { date: { gte: range.start, lt: range.endExclusive }, voidedAt: null },
      orderBy: { date: 'desc' },
    }),
    prisma.metaInsightDaily.findMany({
      where: { level: 'CAMPAIGN', date: { gte: range.from, lte: range.to } },
    }),
  ]);
  const nonEgpMetaCurrencies = [
    ...new Set(
      metaRows
        .filter((row) => row.currency && row.currency.toUpperCase() !== 'EGP' && !dec(row.spend).isZero())
        .map((row) => row.currency!.toUpperCase()),
    ),
  ];
  return {
    start: range.start,
    endExclusive: range.endExclusive,
    fromDate: range.from,
    toDate: range.to,
    orders,
    refunds,
    expenses,
    adExpenses,
    metaRows,
    nonEgpMetaCurrencies,
  };
}

function computePnl(data: PnlData) {
  let grossProductSales = ZERO;
  let shippingRevenue = ZERO;
  let discounts = ZERO;
  let partialRefunds = ZERO;
  let cogs = ZERO;
  let fulfillmentCosts = ZERO;
  let inventoryLossCost = ZERO;
  let uncostedSoldQty = 0;
  let uncostedReturnedQty = 0;
  let recognizedOrders = 0;
  let cancelledOrders = 0;
  let returnedOrRefundedOrders = 0;
  let deliveredOrders = 0;
  let trackedOrders = 0;
  let confirmedTrackedOrders = 0;
  let deliveredTrackedOrders = 0;
  let trackedRevenue = ZERO;
  let trackedCollectedRevenue = ZERO;
  const trackedNewCustomerIds = new Set<string>();
  const firstPartyByPlatform = new Map<
    string,
    { orders: number; confirmed: number; delivered: number; revenue: Prisma.Decimal; collected: Prisma.Decimal }
  >();

  for (const order of data.orders) {
    if (order.status === 'CANCELLED') {
      cancelledOrders += 1;
      continue;
    }
    if (REVERSED_SET.has(order.status)) {
      returnedOrRefundedOrders += 1;
      if (!order.restockedAt) {
        for (const item of order.items) {
          if (item.unitCost === null) {
            uncostedReturnedQty += item.qty;
          } else {
            inventoryLossCost = inventoryLossCost.add(dec(item.unitCost).times(item.qty));
          }
        }
      }
      continue;
    }

    recognizedOrders += 1;
    grossProductSales = grossProductSales.add(order.subtotal);
    shippingRevenue = shippingRevenue.add(order.shipping);
    discounts = discounts.add(order.discountAmount).add(order.shippingDiscount ?? 0);
    let lineCost = ZERO;
    for (const item of order.items) {
      if (item.unitCost === null) {
        uncostedSoldQty += item.qty;
      } else {
        lineCost = lineCost.add(dec(item.unitCost).times(item.qty));
      }
    }
    cogs = cogs.add(lineCost);
    fulfillmentCosts = fulfillmentCosts
      .add(order.shippingCost ?? 0)
      .add(order.paymentFee ?? 0);
    if (order.status === 'DELIVERED') deliveredOrders += 1;

    const attributedPlatform = adPlatformFromOrder(order);
    if (attributedPlatform) {
      const bucket = firstPartyByPlatform.get(attributedPlatform) || {
        orders: 0,
        confirmed: 0,
        delivered: 0,
        revenue: ZERO,
        collected: ZERO,
      };
      bucket.orders += 1;
      if (CONFIRMED_SET.has(order.status)) bucket.confirmed += 1;
      if (order.status === 'DELIVERED') bucket.delivered += 1;
      bucket.revenue = bucket.revenue.add(order.total);
      if (order.collectedAt && ['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
        bucket.collected = bucket.collected.add(order.total);
      }
      firstPartyByPlatform.set(attributedPlatform, bucket);
    }

    if (isMetaTracked(order)) {
      trackedOrders += 1;
      trackedRevenue = trackedRevenue.add(order.total);
      if (CONFIRMED_SET.has(order.status)) confirmedTrackedOrders += 1;
      if (order.status === 'DELIVERED') deliveredTrackedOrders += 1;
      if (order.collectedAt && ['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
        trackedCollectedRevenue = trackedCollectedRevenue.add(order.total);
      }
      if (order.customerId && order.customer?.firstOrderAt) {
        if (order.customer.firstOrderAt >= data.start && order.customer.firstOrderAt < data.endExclusive) {
          trackedNewCustomerIds.add(order.customerId);
        }
      }
    }
  }

  const partialRefundRows = data.refunds.filter(
    (refund) =>
      refund.order &&
      refund.order.status !== 'CANCELLED' &&
      !REVERSED_SET.has(refund.order.status),
  );
  partialRefunds = sumDecimals(partialRefundRows, (r) => r.amount);

  const grossRevenue = grossProductSales.add(shippingRevenue);
  const netRevenue = grossRevenue.sub(discounts).sub(partialRefunds);

  const marketingExpenses = sumDecimals(
    data.expenses.filter((expense) => expense.category === 'MARKETING'),
    (expense) => expense.amount,
  );
  const manualOperatingExpenses = sumDecimals(
    data.expenses.filter((expense) => expense.category !== 'MARKETING'),
    (expense) => expense.amount,
  );

  const egpMetaRows = data.metaRows.filter((row) => (row.currency || 'EGP').toUpperCase() === 'EGP');
  const metaSpend = sumDecimals(egpMetaRows, (row) => row.spend);
  const metaPurchaseValue = sumDecimals(egpMetaRows, (row) => row.purchaseValue);
  const metaImpressions = egpMetaRows.reduce((sum, row) => sum + row.impressions, 0);
  const metaReach = egpMetaRows.reduce((sum, row) => sum + row.reach, 0);
  const metaClicks = egpMetaRows.reduce((sum, row) => sum + row.clicks, 0);
  const metaLinkClicks = egpMetaRows.reduce((sum, row) => sum + row.linkClicks, 0);

  const egpManualAdExpenses = data.adExpenses.filter((row) => (row.currency || 'EGP').toUpperCase() === 'EGP');
  const manualAdSpend = sumDecimals(egpManualAdExpenses, (row) => row.amount);
  const manualAttributedRevenue = sumDecimals(egpManualAdExpenses, (row) => row.attributedRevenue);

  const advertisingSpend = metaSpend.add(manualAdSpend).add(marketingExpenses);
  const attributedRevenue = metaPurchaseValue.add(manualAttributedRevenue);

  const platformSpend = new Map<string, Prisma.Decimal>();
  const platformAttributed = new Map<string, Prisma.Decimal>();
  for (const row of egpManualAdExpenses) {
    const platform = (row.platform || 'MANUAL').toUpperCase();
    platformSpend.set(platform, (platformSpend.get(platform) || ZERO).add(row.amount));
    platformAttributed.set(platform, (platformAttributed.get(platform) || ZERO).add(row.attributedRevenue));
  }
  platformSpend.set('META', (platformSpend.get('META') || ZERO).add(metaSpend));
  platformAttributed.set('META', (platformAttributed.get('META') || ZERO).add(metaPurchaseValue));
  const platformKeys = new Set<string>([...platformSpend.keys(), ...platformAttributed.keys(), ...firstPartyByPlatform.keys()]);
  const platforms = [...platformKeys]
    .map((platform) => {
      const spend = platformSpend.get(platform) || ZERO;
      const attributed = platformAttributed.get(platform) || ZERO;
      const fp = firstPartyByPlatform.get(platform);
      const firstPartyRevenue = fp?.revenue || ZERO;
      return {
        platform,
        spend,
        attributedRevenue: attributed,
        platformRoas: ratio(attributed, spend, 4),
        firstPartyOrders: fp?.orders || 0,
        firstPartyConfirmed: fp?.confirmed || 0,
        firstPartyDelivered: fp?.delivered || 0,
        firstPartyRevenue,
        firstPartyCollected: fp?.collected || ZERO,
        firstPartyRoas: ratio(firstPartyRevenue, spend, 4),
      };
    })
    .filter((row) => row.spend.greaterThan(0) || row.attributedRevenue.greaterThan(0) || row.firstPartyOrders > 0)
    .sort((a, b) => b.spend.minus(a.spend).toNumber() || b.firstPartyRevenue.minus(a.firstPartyRevenue).toNumber());

  const operatingExpenses = fulfillmentCosts.add(manualOperatingExpenses).add(inventoryLossCost);
  const grossProfit = netRevenue.sub(cogs);
  const operatingProfit = grossProfit.sub(operatingExpenses);
  const netProfit = operatingProfit.sub(advertisingSpend);

  const contributionMargin = netRevenue.sub(cogs).sub(fulfillmentCosts);
  const breakEvenRoas = contributionMargin.greaterThan(0) ? ratio(netRevenue, contributionMargin, 4) : null;
  const roas = ratio(attributedRevenue, advertisingSpend, 4);
  const metaRoas = ratio(metaPurchaseValue, metaSpend, 4);
  const aov = ratio(netRevenue, recognizedOrders, 2);
  const profitMarginPct = ratio(netProfit.times(100), netRevenue, 2);
  const grossMarginPct = ratio(grossProfit.times(100), netRevenue, 2);

  return {
    grossProductSales,
    shippingRevenue,
    grossRevenue,
    discounts,
    refunds: partialRefunds,
    partialRefunds,
    partialRefundCount: partialRefundRows.length,
    netRevenue,
    cogs,
    grossProfit,
    fulfillmentCosts,
    operatingExpensesManual: manualOperatingExpenses,
    inventoryLossCost,
    operatingExpenses,
    operatingProfit,
    metaSpend,
    manualAdSpend,
    marketingExpenses,
    advertisingSpend,
    metaPurchaseValue,
    manualAttributedRevenue,
    attributedRevenue,
    netProfit,
    profitMarginPct,
    grossMarginPct,
    roas,
    metaRoas,
    breakEvenRoas,
    contributionMargin,
    aov,
    recognizedOrders,
    cancelledOrders,
    returnedOrRefundedOrders,
    deliveredOrders,
    totalOrders: data.orders.length,
    trackedOrders,
    confirmedTrackedOrders,
    deliveredTrackedOrders,
    trackedRevenue,
    trackedCollectedRevenue,
    trackedNewCustomerIds,
    platforms,
    metaImpressions,
    metaReach,
    metaClicks,
    metaLinkClicks,
    uncostedSoldQty,
    uncostedReturnedQty,
    nonEgpMetaCurrencies: data.nonEgpMetaCurrencies,
  };
}

type PnlComputed = ReturnType<typeof computePnl>;

async function getInventoryValuation() {
  const products = await prisma.product.findMany({
    where: { active: true },
    include: { sizes: { orderBy: { size: 'asc' } } },
    orderBy: [{ name: 'asc' }],
  });
  let totalQty = 0;
  let totalCostValue = ZERO;
  let totalRetailValue = ZERO;
  let uncostedQty = 0;
  const byProduct = products.map((product) => {
    let productQty = 0;
    let productCost = ZERO;
    let productRetail = ZERO;
    let productUncostedQty = 0;
    const variants = product.sizes.map((variant) => {
      const qty = variant.stock;
      const unitCost = variant.costOverride ?? product.cost ?? null;
      const effectivePrice = variant.priceOverride ?? product.price;
      const costValue = unitCost === null ? ZERO : dec(unitCost).times(qty);
      const retailValue = dec(effectivePrice).times(qty);
      productQty += qty;
      if (unitCost === null) {
        productUncostedQty += qty;
      } else {
        productCost = productCost.add(costValue);
      }
      productRetail = productRetail.add(retailValue);
      return {
        id: variant.id,
        size: variant.size,
        sku: variant.sku,
        stock: qty,
        active: variant.active,
        unitCost: unitCost === null ? null : moneyText(unitCost),
        costValue: unitCost === null ? null : moneyText(costValue),
        unitPrice: effectivePrice,
        retailValue: moneyText(retailValue),
        uncosted: unitCost === null,
      };
    });
    totalQty += productQty;
    totalCostValue = totalCostValue.add(productCost);
    totalRetailValue = totalRetailValue.add(productRetail);
    uncostedQty += productUncostedQty;
    return {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      price: product.price,
      cost: product.cost === null ? null : moneyText(product.cost),
      quantity: productQty,
      costValue: moneyText(productCost),
      retailValue: moneyText(productRetail),
      uncostedQty: productUncostedQty,
      uncosted: productUncostedQty > 0,
      variants,
    };
  });
  return {
    totalQuantity: totalQty,
    costValue: totalCostValue,
    retailValue: totalRetailValue,
    uncostedQty,
    uncosted: uncostedQty > 0,
    byProduct,
  };
}

async function capitalSumsBefore(cutoff: Date) {
  const rows = await prisma.capitalMovement.findMany({
    where: { voidedAt: null, date: { lt: cutoff } },
    select: { type: true, amount: true },
  });
  let inflows = ZERO;
  let outflows = ZERO;
  for (const row of rows) {
    if (['INITIAL_CAPITAL', 'ADDITIONAL_CAPITAL'].includes(row.type)) inflows = inflows.add(row.amount);
    else if (['WITHDRAWAL', 'INVENTORY_INVESTMENT'].includes(row.type)) outflows = outflows.add(row.amount);
  }
  return { inflows, outflows };
}

async function cashBefore(cutoff: Date): Promise<Prisma.Decimal> {
  const [capital, collections, refunds, paidExpenses, paidAdExpenses] = await Promise.all([
    capitalSumsBefore(cutoff),
    prisma.order.aggregate({
      _sum: { total: true },
      where: {
        collectedAt: { not: null, lt: cutoff },
        paymentStatus: { in: ['PAID', 'REFUNDED'] },
      },
    }),
    prisma.refund.aggregate({ _sum: { amount: true }, where: { createdAt: { lt: cutoff } } }),
    prisma.expense.aggregate({
      _sum: { amount: true },
      where: { voidedAt: null, paymentStatus: 'PAID', paidAt: { lt: cutoff } },
    }),
    prisma.adExpense.aggregate({
      _sum: { amount: true },
      where: {
        voidedAt: null,
        paymentStatus: 'PAID',
        currency: 'EGP',
        paidAt: { lt: cutoff },
      },
    }),
  ]);
  return capital.inflows
    .sub(capital.outflows)
    .add(dec(collections._sum.total))
    .sub(dec(refunds._sum.amount))
    .sub(dec(paidExpenses._sum.amount))
    .sub(dec(paidAdExpenses._sum.amount));
}

async function getCashFlow(range: DateRange) {
  const start = range.start;
  const end = range.endExclusive;
  const [openingCash, collections, paidExpenseGroups, paidAdAgg, allCapital, refundsAgg] = await Promise.all([
    cashBefore(start),
    prisma.order.findMany({
      where: {
        collectedAt: { gte: start, lt: end },
        paymentStatus: { in: ['PAID', 'REFUNDED'] },
      },
      select: {
        id: true,
        number: true,
        total: true,
        paymentMethod: true,
        paymentStatus: true,
        status: true,
        collectedAt: true,
      },
      orderBy: { collectedAt: 'desc' },
    }),
    prisma.expense.groupBy({
      by: ['category'],
      where: {
        voidedAt: null,
        paymentStatus: 'PAID',
        paidAt: { gte: start, lt: end },
      },
      _sum: { amount: true },
    }),
    prisma.adExpense.aggregate({
      _sum: { amount: true },
      where: {
        voidedAt: null,
        paymentStatus: 'PAID',
        currency: 'EGP',
        paidAt: { gte: start, lt: end },
      },
    }),
    prisma.capitalMovement.findMany({
      where: { voidedAt: null, date: { gte: start, lt: end } },
      select: { type: true, amount: true },
    }),
    prisma.refund.aggregate({
      _sum: { amount: true },
      where: { createdAt: { gte: start, lt: end } },
    }),
  ]);

  const incomeCollections = collections.filter((o) => o.paymentMethod !== 'COD');
  const codCollections = collections.filter((o) => o.paymentMethod === 'COD');
  const customerPaymentsReceived = sumDecimals(incomeCollections, (o) => o.total);
  const codCollectionsTotal = sumDecimals(codCollections, (o) => o.total);
  const refundsPaid = dec(refundsAgg._sum.amount);

  const expenseByCategory = new Map<string, Prisma.Decimal>();
  for (const row of paidExpenseGroups) {
    expenseByCategory.set(row.category, dec(row._sum.amount));
  }
  const sumCats = (cats: string[]) =>
    cats.reduce((sum, cat) => sum.add(expenseByCategory.get(cat) ?? ZERO), ZERO);

  const inventoryInvested = sumDecimals(
    allCapital.filter((row) => row.type === 'INVENTORY_INVESTMENT'),
    (row) => row.amount,
  );
  const supplierPayments = sumCats(['MANUFACTURING']).add(inventoryInvested);
  const advertisingPayments = sumCats(['MARKETING']).add(dec(paidAdAgg._sum.amount));
  const shippingPayments = sumCats(['SHIPPING']);
  const otherExpenseCategories = [...expenseByCategory.keys()].filter(
    (cat) => !['MANUFACTURING', 'MARKETING', 'SHIPPING'].includes(cat),
  );
  const operatingExpensesPaid = sumCats(otherExpenseCategories);
  const ownerWithdrawals = sumDecimals(
    allCapital.filter((row) => row.type === 'WITHDRAWAL'),
    (row) => row.amount,
  );
  const capitalInjections = sumDecimals(
    allCapital.filter((row) => ['INITIAL_CAPITAL', 'ADDITIONAL_CAPITAL'].includes(row.type)),
    (row) => row.amount,
  );

  const totalInflows = customerPaymentsReceived.add(codCollectionsTotal).add(capitalInjections);
  const totalOutflows = refundsPaid
    .add(supplierPayments)
    .add(advertisingPayments)
    .add(shippingPayments)
    .add(operatingExpensesPaid)
    .add(ownerWithdrawals);
  const netCashFlow = totalInflows.sub(totalOutflows);
  const closingCash = openingCash.add(netCashFlow);

  return {
    openingCash,
    closingCash,
    netCashFlow,
    customerPaymentsReceived,
    codCollections: codCollectionsTotal,
    capitalInjections,
    refundsPaid,
    supplierPayments,
    advertisingPayments,
    shippingPayments,
    operatingExpensesPaid,
    ownerWithdrawals,
    totalInflows,
    totalOutflows,
    collections,
    expenseByCategory,
  };
}

async function getReceivablesAndPayables(periodEndExclusive: Date) {
  const [receivableAgg, unpaidExpenses, unpaidAds, refundOrders, orderRefundSum] = await Promise.all([
    prisma.order.aggregate({
      _sum: { total: true },
      _count: { _all: true },
      where: {
        createdAt: { lt: periodEndExclusive },
        status: { notIn: ['CANCELLED', 'RETURNED', 'REFUNDED', 'AWAITING_PAYMENT'] },
        paymentStatus: { notIn: ['PAID', 'REFUNDED'] },
      },
    }),
    prisma.expense.aggregate({
      _sum: { amount: true },
      where: { voidedAt: null, paymentStatus: 'UNPAID', date: { lt: periodEndExclusive } },
    }),
    prisma.adExpense.aggregate({
      _sum: { amount: true },
      where: {
        voidedAt: null,
        paymentStatus: 'UNPAID',
        currency: 'EGP',
        date: { lt: periodEndExclusive },
      },
    }),
    prisma.order.findMany({
      where: {
        collectedAt: { not: null, lt: periodEndExclusive },
        status: { in: ['CANCELLED', 'RETURNED', 'REFUNDED'] },
      },
      select: { id: true, total: true },
    }),
    prisma.refund.groupBy({
      by: ['orderId'],
      where: { createdAt: { lt: periodEndExclusive } },
      _sum: { amount: true },
    }),
  ]);
  const refundsByOrder = new Map(orderRefundSum.map((row) => [row.orderId, dec(row._sum.amount)]));
  let refundsDue = ZERO;
  for (const order of refundOrders) {
    const already = refundsByOrder.get(order.id) ?? ZERO;
    const due = dec(order.total).sub(already);
    if (due.greaterThan(0)) refundsDue = refundsDue.add(due);
  }
  const outstandingReceivables = dec(receivableAgg._sum.total);
  const overdueExpenses = dec(unpaidExpenses._sum.amount);
  const overdueAds = dec(unpaidAds._sum.amount);
  const outstandingPayables = overdueExpenses.add(overdueAds).add(refundsDue);
  return {
    outstandingReceivables,
    receivablesCount: receivableAgg._count._all,
    outstandingPayables,
    unpaidExpenses: overdueExpenses,
    unpaidAdExpenses: overdueAds,
    refundsDue,
  };
}

async function getMetaDashboardTotals(range: DateRange) {
  const [newCustomers, trackedCampaigns] = await Promise.all([
    prisma.customer.count({
      where: { firstOrderAt: { gte: range.start, lt: range.endExclusive } },
    }),
    prisma.metaInsightDaily.findMany({
      where: { level: 'CAMPAIGN', date: { gte: range.from, lte: range.to } },
      select: { currency: true, spend: true, purchaseValue: true, linkClicks: true },
    }),
  ]);
  const egpRows = trackedCampaigns.filter((row) => (row.currency || 'EGP').toUpperCase() === 'EGP');
  const spend = sumDecimals(egpRows, (row) => row.spend);
  const purchaseValue = sumDecimals(egpRows, (row) => row.purchaseValue);
  const linkClicks = egpRows.reduce((sum, row) => sum + row.linkClicks, 0);
  return { newCustomers, spend, purchaseValue, linkClicks };
}

export async function getProfitAndLossForRange(range: DateRange) {
  const data = await loadPnlData(range);
  const pnl = computePnl(data);
  return {
    grossProductSales: moneyText(pnl.grossProductSales),
    shippingRevenue: moneyText(pnl.shippingRevenue),
    grossRevenue: moneyText(pnl.grossRevenue),
    discounts: moneyText(pnl.discounts),
    refunds: moneyText(pnl.partialRefunds),
    netRevenue: moneyText(pnl.netRevenue),
    cogs: moneyText(pnl.cogs),
    grossProfit: moneyText(pnl.grossProfit),
    grossMarginPct: profitMarginPctText(pnl.grossMarginPct),
    profitMarginPct: profitMarginPctText(pnl.profitMarginPct),
    fulfillmentCosts: moneyText(pnl.fulfillmentCosts),
    operatingExpensesManual: moneyText(pnl.operatingExpensesManual),
    inventoryLossCost: moneyText(pnl.inventoryLossCost),
    operatingExpenses: moneyText(pnl.operatingExpenses),
    operatingProfit: moneyText(pnl.operatingProfit),
    advertisingSpend: moneyText(pnl.advertisingSpend),
    netProfit: moneyText(pnl.netProfit),
    totalOrders: pnl.totalOrders,
    recognizedOrders: pnl.recognizedOrders,
    cancelledOrders: pnl.cancelledOrders,
    returnedOrRefundedOrders: pnl.returnedOrRefundedOrders,
    deliveredOrders: pnl.deliveredOrders,
    averageOrderValue: moneyText(pnl.aov ?? ZERO),
    uncostedSoldQty: pnl.uncostedSoldQty,
    uncostedReturnedQty: pnl.uncostedReturnedQty,
  };
}

export async function getFinanceDashboard(range: DateRange) {
  // Cumulative net profit (used for retained / reinvested profits in capital management).
  const cumulativeRange: DateRange = {
    ...range,
    from: '2000-01-01',
    start: minDateStart(),
    endExclusive: range.endExclusive,
    label: 'تراكمي',
  };

  // Every independent block loads in one parallel wave instead of six sequential waits.
  const [data, inventory, cashFlow, receivables, metaTotals, cumulativeData, allCapitalRows] = await Promise.all([
    loadPnlData(range),
    getInventoryValuation(),
    getCashFlow(range),
    getReceivablesAndPayables(range.endExclusive),
    getMetaDashboardTotals(range),
    loadPnlData(cumulativeRange),
    prisma.capitalMovement.findMany({
      where: { voidedAt: null, date: { lt: range.endExclusive } },
      select: { type: true, amount: true },
    }),
  ]);
  const pnl = computePnl(data);
  const cumulativePnl = computePnl(cumulativeData);
  const initialCapital = sumDecimals(
    allCapitalRows.filter((row) => row.type === 'INITIAL_CAPITAL'),
    (row) => row.amount,
  );
  const additionalCapital = sumDecimals(
    allCapitalRows.filter((row) => row.type === 'ADDITIONAL_CAPITAL'),
    (row) => row.amount,
  );
  const withdrawals = sumDecimals(
    allCapitalRows.filter((row) => row.type === 'WITHDRAWAL'),
    (row) => row.amount,
  );
  const inventoryInvestmentCash = sumDecimals(
    allCapitalRows.filter((row) => row.type === 'INVENTORY_INVESTMENT'),
    (row) => row.amount,
  );
  const contributedCapital = initialCapital.add(additionalCapital);
  const reinvestedProfits = cumulativePnl.netProfit.sub(withdrawals);
  const totalInvestedCapital = contributedCapital.add(reinvestedProfits);

  const acquiredCustomers = pnl.trackedNewCustomerIds.size;
  const cpa = ratio(pnl.advertisingSpend, acquiredCustomers, 2);
  const cac = ratio(pnl.advertisingSpend, metaTotals.newCustomers, 2);
  const costPerOrder = ratio(pnl.advertisingSpend, pnl.confirmedTrackedOrders, 2);
  const conversionRatePct =
    metaTotals.linkClicks > 0 ? ratio(pnl.confirmedTrackedOrders * 100, metaTotals.linkClicks, 2) : null;

  const netCustomerCash = cashFlow.customerPaymentsReceived
    .add(cashFlow.codCollections)
    .sub(cashFlow.refundsPaid);

  return {
    currency: 'EGP',
    range: {
      period: range.period,
      from: range.from,
      to: range.to,
      label: range.label,
    },
    overview: {
      grossRevenue: moneyText(pnl.grossRevenue),
      netRevenue: moneyText(pnl.netRevenue),
      cogs: moneyText(pnl.cogs),
      grossProfit: moneyText(pnl.grossProfit),
      operatingExpenses: moneyText(pnl.operatingExpenses),
      advertisingSpend: moneyText(pnl.advertisingSpend),
      netProfit: moneyText(pnl.netProfit),
      profitMarginPct: profitMarginPctText(pnl.profitMarginPct),
      totalOrders: pnl.totalOrders,
      recognizedOrders: pnl.recognizedOrders,
      averageOrderValue: moneyText(pnl.aov ?? ZERO),
      roas: ratioText(pnl.attributedRevenue, pnl.advertisingSpend, 4),
      availableCash: moneyText(cashFlow.closingCash),
      inventoryValuation: moneyText(inventory.costValue),
      totalInvestedCapital: moneyText(totalInvestedCapital),
      collectedRevenue: moneyText(netCustomerCash),
      uncostedWarnings: {
        soldQty: pnl.uncostedSoldQty,
        returnedQty: pnl.uncostedReturnedQty,
        inventoryQty: inventory.uncostedQty,
        nonEgpMetaCurrencies: pnl.nonEgpMetaCurrencies,
      },
    },
    pnl: {
      grossProductSales: moneyText(pnl.grossProductSales),
      shippingRevenue: moneyText(pnl.shippingRevenue),
      grossRevenue: moneyText(pnl.grossRevenue),
      discounts: moneyText(pnl.discounts),
      refunds: moneyText(pnl.partialRefunds),
      partialRefundCount: pnl.partialRefundCount,
      netRevenue: moneyText(pnl.netRevenue),
      cogs: moneyText(pnl.cogs),
      grossProfit: moneyText(pnl.grossProfit),
      grossMarginPct: profitMarginPctText(pnl.grossMarginPct),
      fulfillmentCosts: moneyText(pnl.fulfillmentCosts),
      operatingExpensesManual: moneyText(pnl.operatingExpensesManual),
      inventoryLossCost: moneyText(pnl.inventoryLossCost),
      operatingExpenses: moneyText(pnl.operatingExpenses),
      operatingProfit: moneyText(pnl.operatingProfit),
      advertisingSpend: moneyText(pnl.advertisingSpend),
      netProfit: moneyText(pnl.netProfit),
      profitMarginPct: profitMarginPctText(pnl.profitMarginPct),
      contributionMargin: moneyText(pnl.contributionMargin),
      breakEvenRoas: ratioTextDecimal(pnl.breakEvenRoas, 4),
      totalOrders: pnl.totalOrders,
      recognizedOrders: pnl.recognizedOrders,
      cancelledOrders: pnl.cancelledOrders,
      returnedOrRefundedOrders: pnl.returnedOrRefundedOrders,
      deliveredOrders: pnl.deliveredOrders,
      averageOrderValue: moneyText(pnl.aov ?? ZERO),
      partialRefunds: moneyText(pnl.partialRefunds),
    },
    marketing: {
      adSpend: moneyText(pnl.advertisingSpend),
      metaSpend: moneyText(pnl.metaSpend),
      manualAdSpend: moneyText(pnl.manualAdSpend),
      marketingExpenses: moneyText(pnl.marketingExpenses),
      attributedRevenue: moneyText(pnl.attributedRevenue),
      metaAttributedRevenue: moneyText(pnl.metaPurchaseValue),
      manualAttributedRevenue: moneyText(pnl.manualAttributedRevenue),
      roas: ratioText(pnl.attributedRevenue, pnl.advertisingSpend, 4),
      metaRoas: ratioText(pnl.metaPurchaseValue, pnl.metaSpend, 4),
      cpa: ratioTextDecimal(cpa, 2),
      cac: ratioTextDecimal(cac, 2),
      costPerOrder: ratioTextDecimal(costPerOrder, 2),
      averageOrderValue: moneyText(pnl.aov ?? ZERO),
      conversionRatePct: profitMarginPctText(conversionRatePct),
      breakEvenRoas: ratioTextDecimal(pnl.breakEvenRoas, 4),
      newCustomers: metaTotals.newCustomers,
      acquiredCustomers,
      trackedOrders: pnl.trackedOrders,
      confirmedOrders: pnl.confirmedTrackedOrders,
      deliveredOrders: pnl.deliveredTrackedOrders,
      trackedRevenue: moneyText(pnl.trackedRevenue),
      trackedCollectedRevenue: moneyText(pnl.trackedCollectedRevenue),
      metaImpressions: pnl.metaImpressions,
      metaReach: pnl.metaReach,
      metaClicks: pnl.metaClicks,
      metaLinkClicks: pnl.metaLinkClicks,
      manualAttribution: true,
      platforms: pnl.platforms.map((row) => ({
        platform: row.platform,
        spend: moneyText(row.spend),
        attributedRevenue: moneyText(row.attributedRevenue),
        platformRoas: ratioTextDecimal(row.platformRoas, 4),
        firstPartyOrders: row.firstPartyOrders,
        firstPartyConfirmed: row.firstPartyConfirmed,
        firstPartyDelivered: row.firstPartyDelivered,
        firstPartyRevenue: moneyText(row.firstPartyRevenue),
        firstPartyCollected: moneyText(row.firstPartyCollected),
        firstPartyRoas: ratioTextDecimal(row.firstPartyRoas, 4),
      })),
    },
    capital: {
      initialCapital: moneyText(initialCapital),
      additionalCapital: moneyText(additionalCapital),
      contributedCapital: moneyText(contributedCapital),
      withdrawals: moneyText(withdrawals),
      inventoryInvestment: moneyText(inventory.costValue),
      inventoryInvestmentCash: moneyText(inventoryInvestmentCash),
      marketingInvestment: moneyText(pnl.advertisingSpend),
      operatingExpenses: moneyText(pnl.operatingExpenses),
      reinvestedProfits: moneyText(reinvestedProfits),
      currentCashBalance: moneyText(cashFlow.closingCash),
      outstandingReceivables: moneyText(receivables.outstandingReceivables),
      receivablesCount: receivables.receivablesCount,
      outstandingPayables: moneyText(receivables.outstandingPayables),
      unpaidExpenses: moneyText(receivables.unpaidExpenses),
      unpaidAdExpenses: moneyText(receivables.unpaidAdExpenses),
      refundsDue: moneyText(receivables.refundsDue),
      totalInvestedCapital: moneyText(totalInvestedCapital),
    },
    cashFlow: {
      openingCash: moneyText(cashFlow.openingCash),
      closingCash: moneyText(cashFlow.closingCash),
      netCashFlow: moneyText(cashFlow.netCashFlow),
      customerPaymentsReceived: moneyText(cashFlow.customerPaymentsReceived),
      codCollections: moneyText(cashFlow.codCollections),
      refundsPaid: moneyText(cashFlow.refundsPaid),
      supplierPayments: moneyText(cashFlow.supplierPayments),
      advertisingPayments: moneyText(cashFlow.advertisingPayments),
      shippingPayments: moneyText(cashFlow.shippingPayments),
      operatingExpensesPaid: moneyText(cashFlow.operatingExpensesPaid),
      capitalInjections: moneyText(cashFlow.capitalInjections),
      ownerWithdrawals: moneyText(cashFlow.ownerWithdrawals),
      totalInflows: moneyText(cashFlow.totalInflows),
      totalOutflows: moneyText(cashFlow.totalOutflows),
      collections: cashFlow.collections.map((order) => ({
        id: order.id,
        number: order.number,
        total: moneyText(order.total),
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        status: order.status,
        collectedAt: order.collectedAt,
      })),
    },
    receivables: {
      outstandingReceivables: moneyText(receivables.outstandingReceivables),
      receivablesCount: receivables.receivablesCount,
      outstandingPayables: moneyText(receivables.outstandingPayables),
      unpaidExpenses: moneyText(receivables.unpaidExpenses),
      unpaidAdExpenses: moneyText(receivables.unpaidAdExpenses),
      refundsDue: moneyText(receivables.refundsDue),
    },
    inventory: {
      totalQuantity: inventory.totalQuantity,
      costValue: moneyText(inventory.costValue),
      retailValue: moneyText(inventory.retailValue),
      uncostedQty: inventory.uncostedQty,
      uncosted: inventory.uncosted,
      soldCost: moneyText(pnl.cogs),
      damagedLostCost: moneyText(pnl.inventoryLossCost),
      byProduct: inventory.byProduct,
    },
    auditFlags: {
      uncostedSoldQty: pnl.uncostedSoldQty,
      uncostedReturnedQty: pnl.uncostedReturnedQty,
      uncostedInventoryQty: inventory.uncostedQty,
      nonEgpMetaCurrencies: pnl.nonEgpMetaCurrencies,
    },
  };
}

function profitMarginPctText(value: Prisma.Decimal | null): string | null {
  return value ? value.toFixed(2) : null;
}

function ratioTextDecimal(value: Prisma.Decimal | null, scale: number): string | null {
  return value ? value.toFixed(scale) : null;
}

export async function recordOrderRefund(input: {
  orderId: string;
  adminId: string;
  amount: unknown;
  reason: string;
  restock?: boolean;
  idempotencyKey?: string | null;
}) {
  const amount = parseMoneyInput(input.amount, { allowZero: false, max: '999999999999.99' });
  if (!amount) throw new FinanceError('قيمة الاسترداد مطلوبة');
  const reason = String(input.reason || '').trim();
  if (reason.length < 2) throw new FinanceError('يرجى كتابة سبب الاسترداد');
  if (reason.length > 500) throw new FinanceError('سبب الاسترداد طويل جدًا');
  const idempotencyKey = input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 120) : null;

  if (idempotencyKey) {
    const existing = await prisma.refund.findUnique({ where: { idempotencyKey } });
    if (existing) {
      if (existing.orderId !== input.orderId) throw new FinanceError('مفتاح العملية مستخدم لطلب آخر', 409);
      return existing;
    }
  }

  const now = new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      // Serialize refunds for the same order so concurrent requests cannot exceed its total.
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${input.orderId} FOR UPDATE`;
      if (idempotencyKey) {
        const existing = await tx.refund.findUnique({ where: { idempotencyKey } });
        if (existing) {
          if (existing.orderId !== input.orderId) throw new FinanceError('مفتاح العملية مستخدم لطلب آخر', 409);
          return existing;
        }
      }
      const order = await tx.order.findUnique({
        where: { id: input.orderId },
        include: { items: true, refunds: true },
      });
      if (!order) throw new FinanceError('الطلب غير موجود', 404);
      if (!['PAID', 'REFUNDED'].includes(order.paymentStatus)) {
        throw new FinanceError('لا يمكن تسجيل استرداد لطلب غير محصّل', 409);
      }
      const alreadyRefunded = sumDecimals(order.refunds, (refund) => refund.amount);
      const remaining = dec(order.total).sub(alreadyRefunded);
      if (remaining.lessThanOrEqualTo(0)) throw new FinanceError('تم استرداد كامل قيمة الطلب بالفعل', 409);
      if (amount.greaterThan(remaining)) {
        throw new FinanceError(`قيمة الاسترداد أكبر من المتبقي (${moneyText(remaining)} EGP)`, 400);
      }
      const isFull = amount.equals(remaining);
      const restock =
        Boolean(input.restock) && isFull && !order.restockedAt && order.status !== 'CANCELLED';
      const refund = await tx.refund.create({
        data: {
          orderId: order.id,
          amount,
          reason,
          restock,
          idempotencyKey,
          createdById: input.adminId,
          createdAt: now,
        },
      });
      const orderUpdate: {
        status?: string;
        refundedAt?: Date;
        paymentStatus?: string;
        restockedAt?: Date;
      } = {};
      if (restock) {
        await restoreStockForOrder(tx, order, 'REFUND_RESTOCK', input.adminId);
        orderUpdate.restockedAt = order.restockedAt ?? now;
      }
      if (isFull) {
        if (order.status !== 'CANCELLED' && order.status !== 'REFUNDED') {
          await tx.orderEvent.create({
            data: {
              orderId: order.id,
              type: 'STATUS_CHANGED',
              fromStatus: order.status,
              toStatus: 'REFUNDED',
              visibility: 'CUSTOMER',
              actorType: 'ADMIN',
              adminId: input.adminId,
              note: `استرداد كامل: ${reason}`,
            },
          });
          orderUpdate.status = 'REFUNDED';
        }
        orderUpdate.refundedAt = now;
        orderUpdate.paymentStatus = 'REFUNDED';
      }
      if (Object.keys(orderUpdate).length > 0) {
        await tx.order.update({ where: { id: order.id }, data: orderUpdate });
      }
      return refund;
    });
  } catch (error) {
    if (idempotencyKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.refund.findUnique({ where: { idempotencyKey } });
      if (existing) {
        if (existing.orderId !== input.orderId) throw new FinanceError('مفتاح العملية مستخدم لطلب آخر', 409);
        return existing;
      }
    }
    throw error;
  }
}

export async function getFinanceSummaryForRange(input: {
  period?: string | null;
  from?: string | null;
  to?: string | null;
}) {
  const range = resolveDateRange(input);
  return getFinanceDashboard(range);
}

export function monthRangeForSlice(from: string, to: string): DateRange {
  return resolveDateRange({ period: 'custom', from, to });
}

export function monthLabelForDate(from: string): string {
  return monthLabel(from.slice(0, 8) + '01');
}

export function isoDay(date: Date): string {
  return cairoDateOf(date);
}
