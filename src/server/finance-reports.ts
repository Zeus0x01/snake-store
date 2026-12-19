import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { cairoDateOf, monthLabel, monthRangeSlices, type DateRange } from '@/lib/dates';
import { dec, moneyText } from '@/lib/decimal';
import {
  AD_PLATFORM_LABELS,
  CAPITAL_TYPE_LABELS,
  EXPENSE_CATEGORY_LABELS,
  FINANCE_REPORT_LABELS,
  type FinanceReportType,
} from '@/lib/finance-types';
import {
  getFinanceDashboard,
  getProfitAndLossForRange,
} from '@/server/finance';

export type ReportFormat = 'csv' | 'xls';

type CsvValue = string | number | null | undefined;

export function csvCell(value: CsvValue) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-\d+(\.\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function htmlCell(value: CsvValue) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-\d+(\.\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderReportText(rows: Array<Array<string | number | null | undefined>>, format: ReportFormat): string {
  return render(rows, format);
}

function render(rows: CsvValue[][], format: ReportFormat): string {
  if (format === 'xls') {
    const body = rows
      .map((row) => `<tr>${row.map((cell) => `<td>${htmlCell(cell)}</td>`).join('')}</tr>`)
      .join('');
    return `\uFEFF<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8" /></head><body><table border="1">${body}</table></body></html>`;
  }
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

function summaryRows(reportName: string, range: DateRange, pairs: [string, CsvValue][]): CsvValue[][] {
  return [
    ['التقرير', reportName],
    ['من', range.from],
    ['إلى', range.to],
    ['العملة', 'EGP'],
    [],
    ['المؤشر', 'القيمة'],
    ...pairs.map(([label, value]) => [label, value] as CsvValue[]),
    [],
  ];
}

function expenseLabel(category: string): string {
  return EXPENSE_CATEGORY_LABELS[category] || category;
}

function capitalLabel(type: string): string {
  return CAPITAL_TYPE_LABELS[type] || type;
}

export async function buildFinanceReport(input: {
  type: FinanceReportType;
  range: DateRange;
  format: ReportFormat;
}): Promise<{ filename: string; contentType: string; content: string }> {
  const { type, range, format } = input;
  const rows: CsvValue[][] = [];

  if (type === 'monthly_pnl') {
    rows.push(['الشهر', 'من', 'إلى', 'إجمالي الإيرادات', 'الخصومات', 'المرتجعات الجزئية', 'صافي الإيرادات', 'تكلفة البضاعة المباعة', 'الربح الإجمالي', 'هامش الربح الإجمالي %', 'مصروفات تشغيلية', 'الربح التشغيلي', 'الإنفاق الإعلاني', 'صافي الربح', 'هامش الربح %', 'الطلبات المعترف بها']);
    let totalNet = dec(0);
    const slices = monthRangeSlices(range);
    for (const slice of slices) {
      const pnl = await getProfitAndLossForRange(slice);
      totalNet = totalNet.add(pnl.netProfit);
      rows.push([
        monthLabel(`${slice.from.slice(0, 7)}-01`),
        slice.from,
        slice.to,
        pnl.grossRevenue,
        pnl.discounts,
        pnl.refunds,
        pnl.netRevenue,
        pnl.cogs,
        pnl.grossProfit,
        pnl.grossMarginPct ?? '',
        pnl.operatingExpenses,
        pnl.operatingProfit,
        pnl.advertisingSpend,
        pnl.netProfit,
        pnl.profitMarginPct ?? '',
        pnl.recognizedOrders,
      ]);
    }
    rows.push(['الإجمالي', range.from, range.to, '', '', '', '', '', '', '', '', '', '', moneyText(totalNet), '', '']);
  } else if (type === 'revenue') {
    const [dashboard, orders, refunds] = await Promise.all([
      getFinanceDashboard(range),
      prisma.order.findMany({
        where: { createdAt: { gte: range.start, lt: range.endExclusive } },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.refund.findMany({
        where: { createdAt: { gte: range.start, lt: range.endExclusive } },
        select: { orderId: true, amount: true },
      }),
    ]);
    rows.push(...summaryRows(FINANCE_REPORT_LABELS[type], range, [
      ['إجمالي مبيعات المنتجات', dashboard.pnl.grossProductSales],
      ['إيراد الشحن المحصل من العميل', dashboard.pnl.shippingRevenue],
      ['إجمالي الإيرادات', dashboard.overview.grossRevenue],
      ['الخصومات', dashboard.pnl.discounts],
      ['مرتجعات جزئية', dashboard.pnl.refunds],
      ['صافي الإيرادات', dashboard.overview.netRevenue],
      ['تكلفة البضاعة المباعة', dashboard.overview.cogs],
      ['الربح الإجمالي', dashboard.overview.grossProfit],
    ]));
    rows.push(['رقم الطلب', 'التاريخ', 'الحالة', 'طريقة الدفع', 'حالة الدفع', 'إجمالي المنتجات', 'الخصم', 'الشحن', 'إجمالي الطلب', 'مسترد جزئي', 'صافي الإيراد المعترف به', 'تكلفة البضاعة', 'الربح الإجمالي']);
    const refundByOrder = new Map<string, Prisma.Decimal>();
    for (const refund of refunds) {
      refundByOrder.set(refund.orderId, (refundByOrder.get(refund.orderId) ?? dec(0)).add(refund.amount));
    }
    for (const order of orders) {
      const reversed = ['CANCELLED', 'RETURNED', 'REFUNDED'].includes(order.status);
      const partial = reversed ? dec(0) : refundByOrder.get(order.id) ?? dec(0);
      const recognized = reversed ? dec(0) : dec(order.subtotal).add(order.shipping).sub(order.discountAmount).sub(partial);
      const cost = reversed
        ? dec(0)
        : order.items.reduce((sum, item) => sum.add(item.unitCost === null ? dec(0) : dec(item.unitCost).times(item.qty)), dec(0));
      rows.push([
        order.number,
        cairoDateOf(order.createdAt),
        order.status,
        order.paymentMethod,
        order.paymentStatus,
        moneyText(order.subtotal),
        moneyText(order.discountAmount),
        moneyText(order.shipping),
        moneyText(order.total),
        moneyText(partial),
        moneyText(recognized),
        moneyText(cost),
        moneyText(recognized.sub(cost)),
      ]);
    }
  } else if (type === 'expenses') {
    const [dashboard, expenses] = await Promise.all([
      getFinanceDashboard(range),
      prisma.expense.findMany({
        where: { date: { gte: range.start, lt: range.endExclusive }, voidedAt: null },
        orderBy: { date: 'desc' },
      }),
    ]);
    const totalExpenses = expenses.reduce((sum, row) => sum.add(row.amount), dec(0));
    rows.push(...summaryRows(FINANCE_REPORT_LABELS[type], range, [
      ['مصروفات تشغيلية يدوية', dashboard.pnl.operatingExpensesManual],
      ['مصروفات تسويق (ضمن الإنفاق الإعلاني)', dashboard.marketing.marketingExpenses],
      ['إجمالي المصروفات المسجلة خلال الفترة', moneyText(totalExpenses)],
      ['إجمالي المصروفات التشغيلية في قائمة الأرباح والخسائر', dashboard.overview.operatingExpenses],
      ['إجمالي الإنفاق الإعلاني', dashboard.overview.advertisingSpend],
    ]));
    rows.push(['التاريخ', 'التصنيف', 'التصنيف (عربي)', 'الوصف', 'المورد/الجهة', 'المرجع', 'حالة السداد', 'تاريخ السداد', 'المبلغ (EGP)']);
    for (const expense of expenses) {
      rows.push([
        cairoDateOf(expense.date),
        expense.category,
        expenseLabel(expense.category),
        expense.description,
        expense.vendor ?? '',
        expense.reference ?? '',
        expense.paymentStatus === 'PAID' ? 'مدفوع' : 'غير مدفوع',
        expense.paidAt ? cairoDateOf(expense.paidAt) : '',
        moneyText(expense.amount),
      ]);
    }
  } else if (type === 'marketing') {
    const [dashboard, manualAds, metaRows] = await Promise.all([
      getFinanceDashboard(range),
      prisma.adExpense.findMany({
        where: { date: { gte: range.start, lt: range.endExclusive }, voidedAt: null },
        orderBy: { date: 'desc' },
      }),
      prisma.metaInsightDaily.findMany({
        where: { level: 'CAMPAIGN', date: { gte: range.from, lte: range.to } },
        orderBy: { date: 'asc' },
      }),
    ]);
    rows.push(...summaryRows(FINANCE_REPORT_LABELS[type], range, [
      ['إجمالي الإنفاق الإعلاني', dashboard.marketing.adSpend],
      ['إنفاق Meta المتزامن (EGP)', dashboard.marketing.metaSpend],
      ['إنفاق حملات يدوية (EGP)', dashboard.marketing.manualAdSpend],
      ['مصروفات تسويق أخرى (EGP)', dashboard.marketing.marketingExpenses],
      ['الإيراد المنسوب (Meta + يدوي)', dashboard.marketing.attributedRevenue],
      ['إيراد Meta المعلن', dashboard.marketing.metaAttributedRevenue],
      ['إيراد منسوب يدويًا', dashboard.marketing.manualAttributedRevenue],
      ['ROAS', dashboard.marketing.roas ?? ''],
      ['Meta ROAS المعلن', dashboard.marketing.metaRoas ?? ''],
      ['إجمالي ROAS التعادل', dashboard.marketing.breakEvenRoas ?? ''],
      ['CPA', dashboard.marketing.cpa ?? ''],
      ['CAC', dashboard.marketing.cac ?? ''],
      ['تكلفة الطلب', dashboard.marketing.costPerOrder ?? ''],
      ['طلبات SNAKE المنسوبة', dashboard.marketing.trackedOrders],
      ['طلبات مؤكدة منسوبة', dashboard.marketing.confirmedOrders],
      ['طلبات موصلة منسوبة', dashboard.marketing.deliveredOrders],
      ['إيراد الطلبات المنسوبة', dashboard.marketing.trackedRevenue],
      ['المحصل من الطلبات المنسوبة', dashboard.marketing.trackedCollectedRevenue],
      ['ملاحظة', 'الإيراد المنسوب اليدوي وبيانات Meta المعلنة تقديرية ولا تساوي بالضرورة التحصيل الفعلي'],
    ]));
    rows.push(['جدول الإنفاق اليدوي (تنسيب يدوي)']);
    rows.push(['التاريخ', 'المنصة', 'الحملة', 'المبلغ', 'الإيراد المنسوب يدويًا', 'العملة', 'حالة السداد', 'ملاحظات']);
    for (const ad of manualAds) {
      rows.push([
        cairoDateOf(ad.date),
        AD_PLATFORM_LABELS[ad.platform] || ad.platform,
        ad.campaignName,
        moneyText(ad.amount),
        moneyText(ad.attributedRevenue),
        ad.currency,
        ad.paymentStatus === 'PAID' ? 'مدفوع' : 'غير مدفوع',
        ad.notes ?? '',
      ]);
    }
    rows.push([]);
    rows.push(['جدول حملات Meta (بيانات Meta المعلنة)']);
    rows.push(['اسم الحملة', 'معرف الحملة', 'العملة', 'الإنفاق', 'مرات الظهور', 'النقرات على الرابط', 'المشتريات المعلنة', 'قيمة الشراء المعلنة', 'Meta ROAS']);
    const campaigns = new Map<string, { name: string; currency: string; spend: Prisma.Decimal; impressions: number; linkClicks: number; purchases: number; purchaseValue: Prisma.Decimal }>();
    for (const row of metaRows) {
      const key = row.objectId;
      const current = campaigns.get(key) || {
        name: row.objectName,
        currency: row.currency || 'EGP',
        spend: dec(0),
        impressions: 0,
        linkClicks: 0,
        purchases: 0,
        purchaseValue: dec(0),
      };
      current.name = row.objectName || current.name;
      current.currency = row.currency || current.currency;
      current.spend = current.spend.add(row.spend);
      current.impressions += row.impressions;
      current.linkClicks += row.linkClicks;
      current.purchases += row.purchases;
      current.purchaseValue = current.purchaseValue.add(row.purchaseValue);
      campaigns.set(key, current);
    }
    for (const [id, campaign] of campaigns) {
      rows.push([
        campaign.name,
        id,
        campaign.currency,
        moneyText(campaign.spend),
        campaign.impressions,
        campaign.linkClicks,
        campaign.purchases,
        moneyText(campaign.purchaseValue),
        campaign.spend.isZero() ? '' : moneyText(campaign.purchaseValue.div(campaign.spend)),
      ]);
    }
  } else if (type === 'inventory') {
    const dashboard = await getFinanceDashboard(range);
    rows.push(...summaryRows(FINANCE_REPORT_LABELS[type], range, [
      ['إجمالي الكمية بالمخزون', dashboard.inventory.totalQuantity],
      ['قيمة المخزون بالتكلفة', dashboard.inventory.costValue],
      ['القيمة البيعية التقديرية', dashboard.inventory.retailValue],
      ['تكلفة البضاعة المباعة خلال الفترة', dashboard.inventory.soldCost],
      ['تكلفة تالف/فاقد خلال الفترة', dashboard.inventory.damagedLostCost],
      ['كميات بدون تكلفة محددة', dashboard.inventory.uncostedQty],
    ]));
    rows.push(['المنتج', 'المقاس', 'SKU', 'الكمية', 'تكلفة الوحدة', 'قيمة التكلفة', 'سعر البيع', 'القيمة البيعية التقديرية', 'حالة التكلفة']);
    for (const product of dashboard.inventory.byProduct) {
      for (const variant of product.variants) {
        rows.push([
          product.name,
          variant.size,
          variant.sku ?? '',
          variant.stock,
          variant.unitCost ?? '',
          variant.costValue ?? '',
          variant.unitPrice,
          variant.retailValue,
          variant.uncosted ? 'غير محددة' : 'محددة',
        ]);
      }
    }
  } else if (type === 'cashflow') {
    const [dashboard, paidExpenses, capital, refunds] = await Promise.all([
      getFinanceDashboard(range),
      prisma.expense.findMany({
        where: { voidedAt: null, paymentStatus: 'PAID', paidAt: { gte: range.start, lt: range.endExclusive } },
        orderBy: { paidAt: 'desc' },
      }),
      prisma.capitalMovement.findMany({
        where: { voidedAt: null, date: { gte: range.start, lt: range.endExclusive } },
        orderBy: { date: 'desc' },
      }),
      prisma.refund.findMany({
        where: { createdAt: { gte: range.start, lt: range.endExclusive } },
        include: { order: { select: { number: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const cf = dashboard.cashFlow;
    rows.push(...summaryRows(FINANCE_REPORT_LABELS[type], range, [
      ['الرصيد الافتتاحي', cf.openingCash],
      ['مدفوعات العملاء المحصلة (غير COD)', cf.customerPaymentsReceived],
      ['تحصيلات الدفع عند الاستلام', cf.codCollections],
      ['ضخ رأس مال', cf.capitalInjections],
      ['إجمالي التدفقات الداخلة', cf.totalInflows],
      ['استردادات مدفوعة', cf.refundsPaid],
      ['مدفوعات موردين ومخزون', cf.supplierPayments],
      ['مدفوعات إعلانية', cf.advertisingPayments],
      ['مدفوعات شحن', cf.shippingPayments],
      ['مصروفات تشغيلية مدفوعة', cf.operatingExpensesPaid],
      ['مسحوبات المالك', cf.ownerWithdrawals],
      ['إجمالي التدفقات الخارجة', cf.totalOutflows],
      ['صافي التدفق النقدي', cf.netCashFlow],
      ['الرصيد الختامي', cf.closingCash],
    ]));
    rows.push(['تفاصيل التحصيلات']);
    rows.push(['رقم الطلب', 'التاريخ', 'طريقة الدفع', 'المبلغ']);
    for (const order of cf.collections) {
      rows.push([order.number, order.collectedAt ? cairoDateOf(order.collectedAt) : '', order.paymentMethod, order.total]);
    }
    rows.push([]);
    rows.push(['تفاصيل المدفوعات والمصروفات والاستردادات وحركات رأس المال']);
    rows.push(['التاريخ', 'النوع', 'الوصف/المرجع', 'المبلغ']);
    for (const expense of paidExpenses) {
      rows.push([expense.paidAt ? cairoDateOf(expense.paidAt) : '', `مصروف - ${expenseLabel(expense.category)}`, expense.description, moneyText(expense.amount)]);
    }
    for (const refund of refunds) {
      rows.push([cairoDateOf(refund.createdAt), 'استرداد عميل', `طلب ${refund.order?.number || ''} - ${refund.reason}`, moneyText(refund.amount)]);
    }
    for (const movement of capital) {
      rows.push([cairoDateOf(movement.date), `رأس مال - ${capitalLabel(movement.type)}`, movement.description, moneyText(movement.amount)]);
    }
  } else {
    const [dashboard, movements] = await Promise.all([
      getFinanceDashboard(range),
      prisma.capitalMovement.findMany({
        where: { voidedAt: null, date: { gte: range.start, lt: range.endExclusive } },
        orderBy: { date: 'desc' },
      }),
    ]);
    const cap = dashboard.capital;
    rows.push(...summaryRows(FINANCE_REPORT_LABELS[type], range, [
      ['رأس المال الأولي', cap.initialCapital],
      ['ضخ رأس مال إضافي', cap.additionalCapital],
      ['إجمالي رأس المال المدفوع', cap.contributedCapital],
      ['مسحوبات المالك', cap.withdrawals],
      ['استثمار المخزون (قيمة تكلفة المخزون الحالي)', cap.inventoryInvestment],
      ['استثمار تسويقي (إنفاق إعلاني خلال الفترة)', cap.marketingInvestment],
      ['مصروفات تشغيلية (الفترة)', cap.operatingExpenses],
      ['أرباح معاد استثمارها/محتجزة', cap.reinvestedProfits],
      ['الرصيد النقدي الحالي (كما في نهاية الفترة)', cap.currentCashBalance],
      ['مستحقات لدى العملاء', cap.outstandingReceivables],
      ['التزامات مستحقة', cap.outstandingPayables],
      ['إجمالي رأس المال المستثمر', cap.totalInvestedCapital],
    ]));
    rows.push(['تفاصيل حركات رأس المال خلال الفترة']);
    rows.push(['التاريخ', 'النوع', 'التصنيف', 'الوصف', 'المرجع', 'المبلغ']);
    for (const movement of movements) {
      rows.push([
        cairoDateOf(movement.date),
        capitalLabel(movement.type),
        movement.category,
        movement.description,
        movement.reference ?? '',
        moneyText(movement.amount),
      ]);
    }
  }

  const ext = format === 'xls' ? 'xls' : 'csv';
  return {
    filename: `snake-${type.replace(/_/g, '-')}-${range.from}-to-${range.to}.${ext}`,
    contentType:
      format === 'xls'
        ? 'application/vnd.ms-excel; charset=utf-8'
        : 'text/csv; charset=utf-8',
    content: render(rows, format),
  };
}

export function reportMonthTitle(from: string): string {
  return monthLabel(`${from.slice(0, 7)}-01`);
}
