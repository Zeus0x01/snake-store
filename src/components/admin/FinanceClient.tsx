'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminToast, Modal } from '@/components/admin/AdminUI';
import {
  AD_PLATFORM_LABELS,
  AD_PLATFORMS,
  CAPITAL_TYPES,
  CAPITAL_TYPE_LABELS,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  FINANCE_REPORTS,
  FINANCE_REPORT_LABELS,
  type FinanceReportType,
} from '@/lib/finance-types';
import { PERIOD_LABELS, cairoDateOf, todayCairo, type PeriodKey } from '@/lib/dates';

type FinanceRange = { period: string; from: string; to: string; label: string };

function dayInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : cairoDateOf(date);
}
type FinanceData = {
  currency: string;
  range: FinanceRange;
  overview: {
    grossRevenue: string;
    netRevenue: string;
    cogs: string;
    grossProfit: string;
    operatingExpenses: string;
    advertisingSpend: string;
    netProfit: string;
    profitMarginPct: string | null;
    totalOrders: number;
    recognizedOrders: number;
    averageOrderValue: string;
    roas: string | null;
    availableCash: string;
    inventoryValuation: string;
    totalInvestedCapital: string;
    collectedRevenue: string;
    uncostedWarnings: { soldQty: number; returnedQty: number; inventoryQty: number; nonEgpMetaCurrencies: string[] };
  };
  pnl: {
    grossProductSales: string;
    shippingRevenue: string;
    grossRevenue: string;
    discounts: string;
    refunds: string;
    partialRefundCount: number;
    netRevenue: string;
    cogs: string;
    grossProfit: string;
    grossMarginPct: string | null;
    fulfillmentCosts: string;
    operatingExpensesManual: string;
    inventoryLossCost: string;
    operatingExpenses: string;
    operatingProfit: string;
    advertisingSpend: string;
    netProfit: string;
    profitMarginPct: string | null;
    contributionMargin: string;
    breakEvenRoas: string | null;
    totalOrders: number;
    recognizedOrders: number;
    cancelledOrders: number;
    returnedOrRefundedOrders: number;
    deliveredOrders: number;
    averageOrderValue: string;
    partialRefunds: string;
  };
  marketing: {
    adSpend: string;
    metaSpend: string;
    manualAdSpend: string;
    marketingExpenses: string;
    attributedRevenue: string;
    metaAttributedRevenue: string;
    manualAttributedRevenue: string;
    roas: string | null;
    metaRoas: string | null;
    cpa: string | null;
    cac: string | null;
    costPerOrder: string | null;
    averageOrderValue: string;
    conversionRatePct: string | null;
    breakEvenRoas: string | null;
    newCustomers: number;
    acquiredCustomers: number;
    trackedOrders: number;
    confirmedOrders: number;
    deliveredOrders: number;
    trackedRevenue: string;
    trackedCollectedRevenue: string;
    metaImpressions: number;
    metaReach: number;
    metaClicks: number;
    metaLinkClicks: number;
    manualAttribution: boolean;
    platforms: {
      platform: string;
      spend: string;
      attributedRevenue: string;
      platformRoas: string | null;
      firstPartyOrders: number;
      firstPartyConfirmed: number;
      firstPartyDelivered: number;
      firstPartyRevenue: string;
      firstPartyCollected: string;
      firstPartyRoas: string | null;
    }[];
  };
  capital: {
    initialCapital: string;
    additionalCapital: string;
    contributedCapital: string;
    withdrawals: string;
    inventoryInvestment: string;
    inventoryInvestmentCash: string;
    marketingInvestment: string;
    operatingExpenses: string;
    reinvestedProfits: string;
    currentCashBalance: string;
    outstandingReceivables: string;
    receivablesCount: number;
    outstandingPayables: string;
    unpaidExpenses: string;
    unpaidAdExpenses: string;
    refundsDue: string;
    totalInvestedCapital: string;
  };
  cashFlow: {
    openingCash: string;
    closingCash: string;
    netCashFlow: string;
    customerPaymentsReceived: string;
    codCollections: string;
    refundsPaid: string;
    supplierPayments: string;
    advertisingPayments: string;
    shippingPayments: string;
    operatingExpensesPaid: string;
    capitalInjections: string;
    ownerWithdrawals: string;
    totalInflows: string;
    totalOutflows: string;
    collections: {
      id: string;
      number: string;
      total: string;
      paymentMethod: string;
      paymentStatus: string;
      status: string;
      collectedAt: string | null;
    }[];
  };
  receivables: {
    outstandingReceivables: string;
    receivablesCount: number;
    outstandingPayables: string;
    unpaidExpenses: string;
    unpaidAdExpenses: string;
    refundsDue: string;
  };
  inventory: {
    totalQuantity: number;
    costValue: string;
    retailValue: string;
    uncostedQty: number;
    uncosted: boolean;
    soldCost: string;
    damagedLostCost: string;
    byProduct: {
      productId: string;
      slug: string;
      name: string;
      price: number;
      cost: string | null;
      quantity: number;
      costValue: string;
      retailValue: string;
      uncostedQty: number;
      uncosted: boolean;
      variants: {
        id: string;
        size: string;
        sku: string | null;
        stock: number;
        active: boolean;
        unitCost: string | null;
        costValue: string | null;
        unitPrice: number;
        retailValue: string;
        uncosted: boolean;
      }[];
    }[];
  };
  auditFlags: {
    uncostedSoldQty: number;
    uncostedReturnedQty: number;
    uncostedInventoryQty: number;
    nonEgpMetaCurrencies: string[];
  };
};

type ExpenseRow = {
  id: string;
  date: string;
  category: string;
  amount: string;
  description: string;
  note: string | null;
  reference: string | null;
  vendor: string | null;
  paymentStatus: string;
  paidAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

type CapitalRow = {
  id: string;
  date: string;
  type: string;
  category: string;
  amount: string;
  description: string;
  reference: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

type AdRow = {
  id: string;
  platform: string;
  campaignName: string;
  date: string;
  amount: string;
  attributedRevenue: string;
  currency: string;
  paymentStatus: string;
  paidAt: string | null;
  notes: string | null;
  reference: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

type TabKey = 'overview' | 'pnl' | 'marketing' | 'capital' | 'expenses' | 'inventory' | 'cashflow' | 'reports';

const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'overview', label: 'نظرة عامة', icon: '▦' },
  { key: 'pnl', label: 'الأرباح والخسائر', icon: '▤' },
  { key: 'marketing', label: 'التسويق و ROAS', icon: '◉' },
  { key: 'capital', label: 'رأس المال', icon: '◈' },
  { key: 'expenses', label: 'المصروفات', icon: '▣' },
  { key: 'inventory', label: 'تقييم المخزون', icon: '◫' },
  { key: 'cashflow', label: 'التدفق النقدي', icon: '⇄' },
  { key: 'reports', label: 'التقارير', icon: '↓' },
];

const PERIODS: PeriodKey[] = ['today', '7d', '30d', 'month', 'last_month', 'custom'];

function money(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return `${n.toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;
}

function ratio(value: string | null | undefined, suffix = ''): string {
  if (value === null || value === undefined || value === '') return '—';
  return `${value}${suffix}`;
}

function pct(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return `${value}%`;
}

function dayOf(value: string | Date | null): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

function idemKey(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function Stat({
  label,
  value,
  sub,
  tone = '',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: '' | 'green' | 'amber' | 'red';
}) {
  return (
    <div className={`ad-stat${tone ? ` ad-stat--${tone}` : ''}`}>
      <span className="ad-stat-label">{label}</span>
      <span className="ad-stat-value">{value}</span>
      {sub && <span className="ad-stat-sub">{sub}</span>}
    </div>
  );
}

export default function FinanceClient({
  permissions,
  initialTab,
}: {
  permissions: { canExpenses: boolean; canCapital: boolean; canManage: boolean; canExport: boolean };
  initialTab?: string;
}) {
  const toast = useAdminToast();
  const validInitialTab = TABS.some((t) => t.key === initialTab) ? (initialTab as TabKey) : 'overview';
  const [tab, setTab] = useState<TabKey>(validInitialTab);
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [capital, setCapital] = useState<CapitalRow[]>([]);
  const [ads, setAds] = useState<AdRow[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [includeVoided, setIncludeVoided] = useState(false);
  const [expenseModal, setExpenseModal] = useState<{ open: boolean; editing: ExpenseRow | null }>({ open: false, editing: null });
  const [capitalModal, setCapitalModal] = useState<{ open: boolean; editing: CapitalRow | null }>({ open: false, editing: null });
  const [adModal, setAdModal] = useState<{ open: boolean; editing: AdRow | null }>({ open: false, editing: null });
  const [feePercent, setFeePercent] = useState('0');
  const [feeFixed, setFeeFixed] = useState('0');
  const [feeBusy, setFeeBusy] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const rangeQuery = useMemo(() => {
    const p = new URLSearchParams();
    if (period === 'custom') {
      p.set('period', 'custom');
      p.set('from', from);
      p.set('to', to);
    } else {
      p.set('period', period);
    }
    return p.toString();
  }, [period, from, to]);

  const loadDashboard = useCallback(async () => {
    if (period === 'custom' && (!from || !to)) {
      toast('يرجى تحديد تاريخ البداية والنهاية', true);
      return;
    }
    setLoading(true);
    const res = await adminFetch<{ finance?: FinanceData }>(`/api/admin/finance?${rangeQuery}`);
    if (res.ok && res.data.finance) {
      setData(res.data.finance);
    } else {
      toast(res.data.error || 'تعذّر تحميل البيانات المالية', true);
    }
    setLoading(false);
  }, [rangeQuery, period, from, to, toast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const loadExpenses = useCallback(async () => {
    if (!data) return;
    setListLoading(true);
    const p = new URLSearchParams({ from: data.range.from, to: data.range.to });
    if (includeVoided) p.set('includeVoided', '1');
    const res = await adminFetch<{ expenses?: ExpenseRow[] }>(`/api/admin/finance/expenses?${p.toString()}`);
    if (res.ok && res.data.expenses) setExpenses(res.data.expenses);
    else toast(res.data.error || 'تعذّر تحميل المصروفات', true);
    setListLoading(false);
  }, [data, includeVoided, toast]);

  const loadCapital = useCallback(async () => {
    setListLoading(true);
    const res = await adminFetch<{ movements?: CapitalRow[] }>(
      `/api/admin/finance/capital?${includeVoided ? 'includeVoided=1' : ''}`,
    );
    if (res.ok && res.data.movements) setCapital(res.data.movements);
    else toast(res.data.error || 'تعذّر تحميل حركات رأس المال', true);
    setListLoading(false);
  }, [includeVoided, toast]);

  const loadAds = useCallback(async () => {
    setListLoading(true);
    const res = await adminFetch<{ ads?: AdRow[] }>(
      `/api/admin/finance/ads?${includeVoided ? 'includeVoided=1' : ''}`,
    );
    if (res.ok && res.data.ads) setAds(res.data.ads);
    else toast(res.data.error || 'تعذّر تحميل الحملات', true);
    setListLoading(false);
  }, [includeVoided, toast]);

  const loadSettings = useCallback(async () => {
    if (settingsLoaded) return;
    const res = await adminFetch<{ settings?: { paymentFeePercent: string; paymentFeeFixed: string } }>(
      '/api/admin/finance/settings',
    );
    if (res.ok && res.data.settings) {
      setFeePercent(res.data.settings.paymentFeePercent);
      setFeeFixed(res.data.settings.paymentFeeFixed);
      setSettingsLoaded(true);
    }
  }, [settingsLoaded]);

  useEffect(() => {
    if (tab === 'expenses') void loadExpenses();
    if (tab === 'capital') void loadCapital();
    if (tab === 'marketing') void loadAds();
    if (tab === 'reports') void loadSettings();
  }, [tab, loadExpenses, loadCapital, loadAds, loadSettings]);

  async function refreshAll() {
    await loadDashboard();
    if (tab === 'expenses') await loadExpenses();
    if (tab === 'capital') await loadCapital();
    if (tab === 'marketing') await loadAds();
  }

  async function voidExpense(row: ExpenseRow) {
    if (!permissions.canExpenses) return;
    const reason = window.prompt('سبب إلغاء المصروف (لن يُحذف السجل، سيظل في سجل التدقيق):');
    if (!reason || reason.trim().length < 2) return;
    const res = await adminFetch('/api/admin/finance/expenses', {
      method: 'DELETE',
      json: { id: row.id, reason: reason.trim() },
    });
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إلغاء المصروف', true);
      return;
    }
    toast('تم إلغاء المصروف وتسجيله في سجل النشاط');
    await refreshAll();
  }

  async function voidCapital(row: CapitalRow) {
    if (!permissions.canCapital) return;
    const reason = window.prompt('سبب إلغاء حركة رأس المال (لن تُحذف، ستظل في سجل التدقيق):');
    if (!reason || reason.trim().length < 2) return;
    const res = await adminFetch('/api/admin/finance/capital', {
      method: 'DELETE',
      json: { id: row.id, reason: reason.trim() },
    });
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إلغاء الحركة', true);
      return;
    }
    toast('تم إلغاء حركة رأس المال');
    await refreshAll();
  }

  async function voidAd(row: AdRow) {
    if (!permissions.canExpenses) return;
    const reason = window.prompt('سبب إلغاء سجل الإنفاق الإعلاني:');
    if (!reason || reason.trim().length < 2) return;
    const res = await adminFetch('/api/admin/finance/ads', {
      method: 'DELETE',
      json: { id: row.id, reason: reason.trim() },
    });
    if (!res.ok) {
      toast(res.data.error || 'تعذّر إلغاء السجل', true);
      return;
    }
    toast('تم إلغاء سجل الإنفاق الإعلاني');
    await refreshAll();
  }

  async function saveFeeSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!permissions.canManage) return;
    setFeeBusy(true);
    const res = await adminFetch('/api/admin/finance/settings', {
      method: 'PATCH',
      json: { paymentFeePercent: feePercent, paymentFeeFixed: feeFixed },
    });
    setFeeBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ الإعدادات', true);
      return;
    }
    toast('تم حفظ إعدادات رسوم الدفع');
    await loadDashboard();
  }

  function downloadReport(type: FinanceReportType, format: 'csv' | 'xls') {
    if (!permissions.canExport || !data) return;
    const p = new URLSearchParams(rangeQuery);
    p.set('type', type);
    p.set('format', format);
    const a = document.createElement('a');
    a.href = `/api/admin/finance/reports?${p.toString()}`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const warnings: string[] = [];
  if (data) {
    if (data.auditFlags.uncostedSoldQty > 0) {
      warnings.push(`توجد ${data.auditFlags.uncostedSoldQty} قطعة مباعة بدون تكلفة محددة؛ لم يتم استبدال تكلفتها بسعر البيع ولذلك قد تكون تكلفة البضاعة المباعة أقل من الحقيقة.`);
    }
    if (data.auditFlags.uncostedReturnedQty > 0) {
      warnings.push(`توجد ${data.auditFlags.uncostedReturnedQty} قطعة مرتجعة/مستردة بدون تكلفة محددة؛ لم يتم تقدير خسارتها.`);
    }
    if (data.auditFlags.uncostedInventoryQty > 0) {
      warnings.push(`يوجد ${data.auditFlags.uncostedInventoryQty} قطعة بالمخزون بدون تكلفة محددة؛ قيمتها بالتكلفة غير مكتملة.`);
    }
    if (data.auditFlags.nonEgpMetaCurrencies.length) {
      warnings.push(`توجد بيانات Meta بعملات غير EGP (${data.auditFlags.nonEgpMetaCurrencies.join('، ')}) — تُعرض في صفحة Meta بعملتها ولا تُضاف لإجماليات المالية دون تحويل عملة حقيقي.`);
    }
  }

  const rangeBar = (
    <div className="ad-actions" style={{ flexWrap: 'wrap' }}>
      {PERIODS.map((p) => (
        <button
          key={p}
          type="button"
          className={`ad-chip${period === p ? ' is-active' : ''}`}
          onClick={() => setPeriod(p)}
        >
          {PERIOD_LABELS[p]}
        </button>
      ))}
      {period === 'custom' && (
        <>
          <input className="ad-input ad-input-ltr" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="من تاريخ" />
          <input className="ad-input ad-input-ltr" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="إلى تاريخ" />
          <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => void loadDashboard()} disabled={loading}>
            تطبيق
          </button>
        </>
      )}
      <button type="button" className="ad-btn ad-btn--sm" onClick={() => void refreshAll()} disabled={loading}>⟳ تحديث</button>
    </div>
  );

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>المالية والربحية</h1>
          <p>
            جميع الأرقام من سجلات SNAKE الفعلية بعملة EGP. الأرباح والخسائر على أساس الاستحقاق المحاسبي (الطلبات المعترف بها)،
            والتدفق النقدي على أساس التحصيل والمدفوعات الفعلية. ضخ رأس المال ليس إيرادًا، والمخزون ليس نقدية.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {rangeBar}
          <div style={{ position: 'relative' }}>
            <button type="button" className="ad-btn ad-btn--dark" onClick={() => setAddMenuOpen((v) => !v)}>
              + إضافة
            </button>
            {addMenuOpen && (
              <div className="ad-card" style={{ position: 'absolute', top: '100%', right: 0, zIndex: 20, minWidth: 220, marginTop: 6, padding: 6 }}>
                {permissions.canCapital && (
                  <button type="button" className="ad-btn ad-btn--sm" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => { setCapitalModal({ open: true, editing: null }); setAddMenuOpen(false); }}>
                    إضافة رأس مال
                  </button>
                )}
                {permissions.canExpenses && (
                  <button type="button" className="ad-btn ad-btn--sm" style={{ width: '100%', justifyContent: 'flex-start', marginTop: 4 }} onClick={() => { setExpenseModal({ open: true, editing: null }); setAddMenuOpen(false); }}>
                    إضافة مصروف
                  </button>
                )}
                {permissions.canExpenses && (
                  <button type="button" className="ad-btn ad-btn--sm" style={{ width: '100%', justifyContent: 'flex-start', marginTop: 4 }} onClick={() => { setAdModal({ open: true, editing: null }); setAddMenuOpen(false); }}>
                    إضافة إنفاق إعلاني
                  </button>
                )}
                <button type="button" className="ad-btn ad-btn--sm" style={{ width: '100%', justifyContent: 'flex-start', marginTop: 4 }} onClick={() => { window.location.href = '/admin/products'; }}>
                  إدارة تكلفة المنتجات (الخامات)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="ad-tabs" role="tablist" style={{ marginBottom: 14 }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`ad-tab${tab === t.key ? ' is-active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {warnings.length > 0 && (
        <div className="ad-card" style={{ marginBottom: 14, borderColor: '#b7791f', background: '#fffaf0' }}>
          <div className="ad-card-body">
            <b>تنبيهات دقة البيانات</b>
            <ul style={{ margin: '8px 0 0', paddingInlineStart: 20 }}>
              {warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </div>
        </div>
      )}

      {loading && !data ? (
        <div className="ad-card"><div className="ad-empty">جاري تحميل البيانات المالية…</div></div>
      ) : !data ? (
        <div className="ad-card"><div className="ad-empty">لا توجد بيانات مالية لهذه الفترة.</div></div>
      ) : (
        <>
          {data.range && (
            <div className="ad-card" style={{ marginBottom: 14 }}>
              <div className="ad-card-body ad-row ad-row--between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span><b>الفترة:</b> {data.range.label} — من {data.range.from} إلى {data.range.to} (توقيت القاهرة)</span>
                <span className="ad-muted">العملة: EGP · الطلبات المعترف بها: {data.overview.recognizedOrders}</span>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إجمالي الإيرادات (مستحق)" value={money(data.overview.grossRevenue)} sub="مبيعات المنتجات + الشحن المحصل من العميل" />
                <Stat label="صافي الإيرادات" value={money(data.overview.netRevenue)} sub="بعد الخصومات والمرتجعات الجزئية" />
                <Stat label="تكلفة البضاعة المباعة" value={money(data.overview.cogs)} sub="تكلفة تاريخية مجمدة وقت الطلب" />
                <Stat label="الربح الإجمالي" value={money(data.overview.grossProfit)} sub={`هامش ${pct(data.pnl.grossMarginPct)}`} tone="green" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="المصروفات التشغيلية" value={money(data.overview.operatingExpenses)} sub="شحن + رسوم دفع + مصروفات يدوية + خسائر مخزون" />
                <Stat label="الإنفاق الإعلاني" value={money(data.overview.advertisingSpend)} sub="Meta المتزامن + حملات يدوية + مصروفات تسويق" />
                <Stat label="صافي الربح" value={money(data.overview.netProfit)} sub={`هامش صافي ${pct(data.overview.profitMarginPct)}`} tone={Number(data.overview.netProfit) >= 0 ? 'green' : 'red'} />
                <Stat label="ROAS" value={ratio(data.overview.roas)} sub="الإيراد المنسوب ÷ الإنفاق الإعلاني" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="النقدية المتاحة (تقديرية من الحركات المسجلة)" value={money(data.overview.availableCash)} sub="رصيد ختامي للفترة حسب التدفق النقدي" />
                <Stat label="تقييم المخزون بالتكلفة" value={money(data.overview.inventoryValuation)} sub={`${data.inventory.totalQuantity} قطعة · قيمة بيعية تقديرية ${money(data.inventory.retailValue)}`} />
                <Stat label="إجمالي رأس المال المستثمر" value={money(data.overview.totalInvestedCapital)} sub="رأس مال مدفوع + أرباح محتجزة بعد المسحوبات" />
                <Stat label="صافي المحصل من العملاء" value={money(data.overview.collectedRevenue)} sub="تحصيلات الفترة − استردادات مدفوعة" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إجمالي الطلبات" value={String(data.overview.totalOrders)} sub={`معترف بها ${data.overview.recognizedOrders} · ملغاة ${data.pnl.cancelledOrders} · مرتجعة/مستردة ${data.pnl.returnedOrRefundedOrders}`} />
                <Stat label="متوسط قيمة الطلب" value={money(data.overview.averageOrderValue)} sub="صافي الإيرادات ÷ الطلبات المعترف بها" />
                <Stat label="مستحقات لدى العملاء" value={money(data.receivables.outstandingReceivables)} sub={`${data.receivables.receivablesCount} طلب نشط غير محصل`} tone="amber" />
                <Stat label="التزامات مستحقة" value={money(data.receivables.outstandingPayables)} sub={`مصروفات ${money(data.receivables.unpaidExpenses)} · إعلانات ${money(data.receivables.unpaidAdExpenses)} · استردادات ${money(data.receivables.refundsDue)}`} tone="amber" />
              </div>
              <div className="ad-card">
                <div className="ad-card-head">
                  <div>
                    <h2>ملخص المعادلات</h2>
                    <p>الربح الإجمالي = صافي الإيرادات − تكلفة البضاعة المباعة · صافي الربح = الربح التشغيلي − الإنفاق الإعلاني</p>
                  </div>
                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => setTab('pnl')}>عرض قائمة الأرباح والخسائر ←</button>
                </div>
                <div className="ad-card-body">
                  <p className="ad-muted" style={{ margin: 0 }}>
                    تكلفة الشحن الفعلية (shippingCost) ورسوم الدفع (paymentFee) تُخصم ضمن المصروفات التشغيلية عند توثيق الدفع أو إدخال تكلفة الشحن.
                    خسائر المخزون غير المرتجع تُحمّل على الفترة. الطلبات الملغاة/المرتجعة/المستردة بالكامل مستبعدة من الإيرادات.
                  </p>
                </div>
              </div>
            </>
          )}

          {tab === 'pnl' && (
            <>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إجمالي الإيرادات" value={money(data.pnl.grossRevenue)} sub={`مبيعات ${money(data.pnl.grossProductSales)} + شحن ${money(data.pnl.shippingRevenue)}`} />
                <Stat label="الخصومات" value={money(data.pnl.discounts)} sub="كوبونات وخصومات الطلبات" />
                <Stat label="المرتجعات الجزئية" value={money(data.pnl.refunds)} sub={`${data.pnl.partialRefundCount} استرداد جزئي في الفترة`} />
                <Stat label="صافي الإيرادات" value={money(data.pnl.netRevenue)} />
              </div>
              <div className="ad-card">
                <div className="ad-card-head"><div><h2>قائمة الأرباح والخسائر (أساس الاستحقاق)</h2><p>للفترة {data.range.from} → {data.range.to}</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>البند</th><th>المبلغ (EGP)</th><th>الشرح</th></tr></thead>
                      <tbody>
                        <tr><td className="ad-strong" data-label="البند">مبيعات المنتجات</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.grossProductSales}</td><td data-label="الشرح">مجموع subtotal للطلبات المعترف بها</td></tr>
                        <tr><td className="ad-strong" data-label="البند">إيراد الشحن المحصل من العميل</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.shippingRevenue}</td><td data-label="الشرح">شحن محصل ضمن الطلب وليس تكلفة الشحن</td></tr>
                        <tr><td className="ad-strong" data-label="البند">إجمالي الإيرادات</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.grossRevenue}</td><td data-label="الشرح">مبيعات + شحن</td></tr>
                        <tr><td data-label="البند">(−) الخصومات</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.discounts}</td><td data-label="الشرح">خصومات الطلبات</td></tr>
                        <tr><td data-label="البند">(−) المرتجعات الجزئية</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.refunds}</td><td data-label="الشرح">استردادات جزئية مسجلة خلال الفترة</td></tr>
                        <tr><td className="ad-strong" data-label="البند">صافي الإيرادات</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.netRevenue}</td><td data-label="الشرح">إجمالي الإيرادات − الخصومات − المرتجعات الجزئية</td></tr>
                        <tr><td data-label="البند">(−) تكلفة البضاعة المباعة</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.cogs}</td><td data-label="الشرح">لقطات unitCost التاريخية × الكمية</td></tr>
                        <tr><td className="ad-strong" data-label="البند">الربح الإجمالي</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.grossProfit}</td><td data-label="الشرح">هامش {pct(data.pnl.grossMarginPct)}</td></tr>
                        <tr><td data-label="البند">(−) تكاليف الشحن والدفع</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.fulfillmentCosts}</td><td data-label="الشرح">shippingCost + paymentFee للطلبات المعترف بها</td></tr>
                        <tr><td data-label="البند">(−) مصروفات تشغيلية يدوية</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.operatingExpensesManual}</td><td data-label="الشرح">كل التصنيفات ما عدا التسويق</td></tr>
                        <tr><td data-label="البند">(−) خسائر مخزون غير مرتجع</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.inventoryLossCost}</td><td data-label="الشرح">مرتجع/مسترد غير معاد للمخزون بتكلفته التاريخية</td></tr>
                        <tr><td className="ad-strong" data-label="البند">إجمالي المصروفات التشغيلية</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.operatingExpenses}</td><td data-label="الشرح">تكاليف الشحن والدفع + اليدوية + خسائر المخزون</td></tr>
                        <tr><td className="ad-strong" data-label="البند">الربح التشغيلي</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.operatingProfit}</td><td data-label="الشرح">الربح الإجمالي − المصروفات التشغيلية</td></tr>
                        <tr><td data-label="البند">(−) الإنفاق الإعلاني</td><td className="ad-num" data-label="المبلغ (EGP)">{data.pnl.advertisingSpend}</td><td data-label="الشرح">Meta المتزامن + الحملات اليدوية + مصروفات تصنيف التسويق</td></tr>
                        <tr><td className="ad-strong" data-label="البند">صافي الربح</td><td className="ad-num" data-label="المبلغ (EGP)"><b>{data.pnl.netProfit}</b></td><td data-label="الشرح">الربح التشغيلي − الإنفاق الإعلاني · هامش {pct(data.pnl.profitMarginPct)}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="هامش المساهمة" value={money(data.pnl.contributionMargin)} sub="صافي الإيرادات − تكلفة البضاعة − تكاليف الشحن والدفع" />
                <Stat label="ROAS التعادل" value={ratio(data.pnl.breakEvenRoas)} sub="صافي الإيرادات ÷ هامش المساهمة" />
                <Stat label="الطلبات المعترف بها" value={String(data.pnl.recognizedOrders)} sub={`من إجمالي ${data.pnl.totalOrders} · ملغاة ${data.pnl.cancelledOrders}`} />
                <Stat label="الطلبات المرتجعة/المستردة" value={String(data.pnl.returnedOrRefundedOrders)} sub={`تم تسليم ${data.pnl.deliveredOrders} طلب`} />
              </div>
            </>
          )}

          {tab === 'marketing' && (
            <>
              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-body ad-row ad-row--between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <span>
                    مقارنة ما تعلنه Meta مع ما سجّلته SNAKE فعليًا. <b>الإيراد المنسوب تقديري</b> ولا يُساوي المحصل أو المؤكد أو المسلّم.
                    المصروفات التسويقية اليدوية تنسب نفسها بنفسها (Manual Attribution) ولا تُخلط مع أرقام Meta.
                  </span>
                  <Link href="/admin/marketing" className="ad-btn ad-btn--sm">صفحة إعلانات Meta وPixel ←</Link>
                </div>
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إجمالي الإنفاق الإعلاني" value={money(data.marketing.adSpend)} sub={`Meta ${money(data.marketing.metaSpend)} · يدوي ${money(data.marketing.manualAdSpend)} · تسويق ${money(data.marketing.marketingExpenses)}`} />
                <Stat label="الإيراد المنسوب (Meta + يدوي)" value={money(data.marketing.attributedRevenue)} sub={`Meta ${money(data.marketing.metaAttributedRevenue)} · يدوي ${money(data.marketing.manualAttributedRevenue)}`} />
                <Stat label="ROAS" value={ratio(data.marketing.roas)} sub="الإيراد المنسوب ÷ الإنفاق الإعلاني" tone="green" />
                <Stat label="Meta ROAS (معلن)" value={ratio(data.marketing.metaRoas)} sub="قيمة الشراء المعلنة من Meta ÷ إنفاق Meta المتزامن" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="CPA" value={money(data.marketing.cpa)} sub="الإنفاق الإعلاني ÷ العملاء الجدد المنسوبين" />
                <Stat label="CAC" value={money(data.marketing.cac)} sub="الإنفاق الإعلاني ÷ إجمالي العملاء الجدد" />
                <Stat label="تكلفة الطلب" value={money(data.marketing.costPerOrder)} sub="الإنفاق الإعلاني ÷ الطلبات المؤكدة المنسوبة" />
                <Stat label="متوسط قيمة الطلب" value={money(data.marketing.averageOrderValue)} sub="صافي الإيرادات ÷ الطلبات المعترف بها" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="معدل التحويل" value={pct(data.marketing.conversionRatePct)} sub="الطلبات المؤكدة المنسوبة ÷ نقرات روابط Meta" />
                <Stat label="ROAS التعادل" value={ratio(data.marketing.breakEvenRoas)} sub="حد بلا ربح ولا خسارة" />
                <Stat label="عملاء جدد" value={String(data.marketing.newCustomers)} sub={`منهم منسوبون ${data.marketing.acquiredCustomers}`} />
                <Stat label="طلبات SNAKE المنسوبة" value={String(data.marketing.trackedOrders)} sub={`مؤكدة ${data.marketing.confirmedOrders} · موصلة ${data.marketing.deliveredOrders}`} />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إيراد الطلبات المنسوبة" value={money(data.marketing.trackedRevenue)} sub="حسب بيانات SNAKE (UTM/fbclid)" />
                <Stat label="المحصل من الطلبات المنسوبة" value={money(data.marketing.trackedCollectedRevenue)} sub="طلبات مدفوعة ومحصلة" tone="green" />
                <Stat label="ظهورات Meta" value={data.marketing.metaImpressions.toLocaleString('en-EG')} sub={`نقرات ${data.marketing.metaClicks.toLocaleString('en-EG')} · نقرات روابط ${data.marketing.metaLinkClicks.toLocaleString('en-EG')}`} />
                <Stat label="Meta Attributed Revenue" value={money(data.marketing.metaAttributedRevenue)} sub="قيمة الشراء التي تعلنها Meta (ليست تحصيلًا)" />
              </div>

              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head">
                  <div>
                    <h2>أداء المنصات الإعلانية</h2>
                    <p>مقارنة لكل منصة: الإنفاق المسجل (Meta + المنصات المتصلة + اليدوي)، الإيراد المعلن من المنصة، وإيراد SNAKE الفعلي المنسوب من UTM/fbclid بدون أي طرف ثالث.</p>
                  </div>
                </div>
                <div className="ad-card-body ad-card-body--flush">
                  {data.marketing.platforms.length === 0 ? (
                    <div className="ad-empty">لا توجد بيانات إعلانية في هذه الفترة.</div>
                  ) : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead>
                          <tr>
                            <th>المنصة</th>
                            <th>الإنفاق</th>
                            <th>إيراد المنصة المعلن</th>
                            <th>ROAS معلن</th>
                            <th>طلبات SNAKE المنسوبة</th>
                            <th>إيراد SNAKE المنسوب</th>
                            <th>ROAS فعلي (طرف أول)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.marketing.platforms.map((row) => (
                            <tr key={row.platform}>
                              <td className="ad-strong" data-label="المنصة">{AD_PLATFORM_LABELS[row.platform] || row.platform}</td>
                              <td className="ad-num" data-label="الإنفاق">{money(row.spend)}</td>
                              <td className="ad-num" data-label="إيراد المنصة المعلن">{money(row.attributedRevenue)}</td>
                              <td className="ad-num" data-label="ROAS معلن">{ratio(row.platformRoas)}</td>
                              <td className="ad-num" data-label="طلبات SNAKE المنسوبة">{row.firstPartyOrders} <span className="ad-muted">({row.firstPartyConfirmed} مؤكد)</span></td>
                              <td className="ad-num" data-label="إيراد SNAKE المنسوب">{money(row.firstPartyRevenue)}</td>
                              <td className="ad-num" data-label="ROAS فعلي">{ratio(row.firstPartyRoas)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head">
                  <div><h2>حملات إعلانية يدوية (تنسيب يدوي)</h2><p>سجّل إنفاقًا من منصات أخرى أو حملات لا تتم مزامنتها آليًا؛ يُحسب في الإنفاق الإعلاني وفي التدفق النقدي فقط عند السداد.</p></div>
                  {permissions.canExpenses && (
                    <button type="button" className="ad-btn ad-btn--dark" onClick={() => setAdModal({ open: true, editing: null })}>+ إضافة إنفاق يدوي</button>
                  )}
                </div>
                <div className="ad-card-body ad-card-body--flush">
                  {listLoading ? <div className="ad-empty">جاري التحميل…</div> : ads.length === 0 ? (
                    <div className="ad-empty">لا توجد حملات يدوية مسجلة.</div>
                  ) : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>التاريخ</th><th>المنصة</th><th>الحملة</th><th>المبلغ</th><th>الإيراد المنسوب يدويًا</th><th>العملة</th><th>السداد</th><th>الحالة</th><th></th></tr></thead>
                        <tbody>
                          {ads.map((row) => (
                            <tr key={row.id} style={row.voidedAt ? { opacity: 0.55 } : undefined}>
                              <td data-label="التاريخ">{dayOf(row.date)}</td>
                              <td data-label="المنصة">{AD_PLATFORM_LABELS[row.platform] || row.platform}</td>
                              <td className="ad-strong" data-label="الحملة">{row.campaignName}{row.notes ? <div className="ad-muted" style={{ fontSize: 11 }}>{row.notes}</div> : null}</td>
                              <td className="ad-num" data-label="المبلغ">{row.amount}</td>
                              <td className="ad-num" data-label="الإيراد المنسوب يدويًا">{row.attributedRevenue}</td>
                              <td data-label="العملة">{row.currency}</td>
                              <td data-label="السداد">{row.paymentStatus === 'PAID' ? `مدفوع${row.paidAt ? ` · ${dayOf(row.paidAt)}` : ''}` : 'غير مدفوع'}</td>
                              <td data-label="الحالة">{row.voidedAt ? `ملغي: ${row.voidReason || ''}` : 'نشط'}</td>
                              <td data-label="">
                                {!row.voidedAt && permissions.canExpenses && (
                                  <div className="ad-actions">
                                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => setAdModal({ open: true, editing: row })}>تعديل</button>
                                    <button type="button" className="ad-btn ad-btn--sm ad-btn--red" onClick={() => void voidAd(row)}>إلغاء</button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'capital' && (
            <>
              <div className="ad-grid ad-grid--stats">
                <Stat label="رأس المال الأولي" value={money(data.capital.initialCapital)} />
                <Stat label="ضخ رأس مال إضافي" value={money(data.capital.additionalCapital)} />
                <Stat label="إجمالي رأس المال المدفوع" value={money(data.capital.contributedCapital)} sub="ليس إيرادًا ولا يدخل في الأرباح والخسائر" />
                <Stat label="مسحوبات المالك" value={money(data.capital.withdrawals)} sub="تُخصم من النقدية والأرباح المحتجزة" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="استثمار المخزون (قيمة التكلفة الحالية)" value={money(data.capital.inventoryInvestment)} sub={`تدفق نقدي مسجل لاستثمار مخزون ${money(data.capital.inventoryInvestmentCash)}`} />
                <Stat label="استثمار تسويقي (إنفاق الفترة)" value={money(data.capital.marketingInvestment)} />
                <Stat label="مصروفات تشغيلية (الفترة)" value={money(data.capital.operatingExpenses)} />
                <Stat label="أرباح معاد استثمارها / محتجزة" value={money(data.capital.reinvestedProfits)} sub="صافي ربح تراكمي − مسحوبات" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="الرصيد النقدي (نهاية الفترة)" value={money(data.capital.currentCashBalance)} tone="green" />
                <Stat label="مستحقات لدى العملاء" value={money(data.capital.outstandingReceivables)} sub={`${data.capital.receivablesCount} طلب`} tone="amber" />
                <Stat label="التزامات مستحقة" value={money(data.capital.outstandingPayables)} sub={`مصروفات ${money(data.capital.unpaidExpenses)} · إعلانات ${money(data.capital.unpaidAdExpenses)} · استردادات ${money(data.capital.refundsDue)}`} tone="amber" />
                <Stat label="إجمالي رأس المال المستثمر" value={money(data.capital.totalInvestedCapital)} sub="رأس مال مدفوع + أرباح محتجزة" />
              </div>
              <div className="ad-card">
                <div className="ad-card-head">
                  <div><h2>حركات رأس المال</h2><p>كل الحركات قابلة للتتبع ومحمية من التكرار ولا تُحذف فعليًا؛ الإلغاء يسجل سببًا ويبقي السجل للتدقيق.</p></div>
                  {permissions.canCapital && (
                    <button type="button" className="ad-btn ad-btn--dark" onClick={() => setCapitalModal({ open: true, editing: null })}>+ إضافة حركة رأس مال</button>
                  )}
                </div>
                <div className="ad-card-body ad-card-body--flush">
                  {listLoading ? <div className="ad-empty">جاري التحميل…</div> : capital.length === 0 ? (
                    <div className="ad-empty">لم تُسجل حركات رأس مال بعد. ابدأ بإدخال رأس المال الأولي.</div>
                  ) : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>التاريخ</th><th>النوع</th><th>التصنيف</th><th>الوصف</th><th>المرجع</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead>
                        <tbody>
                          {capital.map((row) => (
                            <tr key={row.id} style={row.voidedAt ? { opacity: 0.55 } : undefined}>
                              <td data-label="التاريخ">{dayOf(row.date)}</td>
                              <td className="ad-strong" data-label="النوع">{CAPITAL_TYPE_LABELS[row.type] || row.type}</td>
                              <td data-label="التصنيف">{row.category}</td>
                              <td data-label="الوصف">{row.description}</td>
                              <td data-label="المرجع">{row.reference || '—'}</td>
                              <td className="ad-num" data-label="المبلغ">{row.amount}</td>
                              <td data-label="الحالة">{row.voidedAt ? `ملغي: ${row.voidReason || ''}` : 'نشط'}</td>
                              <td data-label="">
                                {!row.voidedAt && permissions.canCapital && (
                                  <div className="ad-actions">
                                    <button type="button" className="ad-btn ad-btn--sm" onClick={() => setCapitalModal({ open: true, editing: row })}>تعديل</button>
                                    <button type="button" className="ad-btn ad-btn--sm ad-btn--red" onClick={() => void voidCapital(row)}>إلغاء</button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'expenses' && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div><h2>المصروفات التشغيلية</h2><p>المصروفات في نطاق التاريخ المحدد (أساس تاريخ المصروف). المصروفات غير المسددة تظهر كالتزامات ولا تُخصم من النقدية حتى السداد.</p></div>
                <div className="ad-actions">
                  <label className="ad-row" style={{ gap: 6, fontSize: 12 }}>
                    <input type="checkbox" checked={includeVoided} onChange={(e) => setIncludeVoided(e.target.checked)} />
                    إظهار الملغاة
                  </label>
                  {permissions.canExpenses && (
                    <button type="button" className="ad-btn ad-btn--dark" onClick={() => setExpenseModal({ open: true, editing: null })}>+ إضافة مصروف</button>
                  )}
                </div>
              </div>
              <div className="ad-card-body ad-card-body--flush">
                {listLoading ? <div className="ad-empty">جاري التحميل…</div> : expenses.length === 0 ? (
                  <div className="ad-empty">لا توجد مصروفات في هذه الفترة.</div>
                ) : (
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>التاريخ</th><th>التصنيف</th><th>الوصف</th><th>المورد/الجهة</th><th>المرجع</th><th>المبلغ</th><th>السداد</th><th>تاريخ السداد</th><th>الحالة</th><th></th></tr></thead>
                      <tbody>
                        {expenses.map((row) => (
                          <tr key={row.id} style={row.voidedAt ? { opacity: 0.55 } : undefined}>
                            <td data-label="التاريخ">{dayOf(row.date)}</td>
                            <td data-label="التصنيف">{EXPENSE_CATEGORY_LABELS[row.category] || row.category}</td>
                            <td className="ad-strong" data-label="الوصف">{row.description}{row.note ? <div className="ad-muted" style={{ fontSize: 11 }}>{row.note}</div> : null}</td>
                            <td data-label="المورد/الجهة">{row.vendor || '—'}</td>
                            <td data-label="المرجع">{row.reference || '—'}</td>
                            <td className="ad-num" data-label="المبلغ">{row.amount}</td>
                            <td data-label="السداد">{row.paymentStatus === 'PAID' ? 'مدفوع' : 'غير مدفوع'}</td>
                            <td data-label="تاريخ السداد">{row.paidAt ? dayOf(row.paidAt) : '—'}</td>
                            <td data-label="الحالة">{row.voidedAt ? `ملغي: ${row.voidReason || ''}` : 'نشط'}</td>
                            <td data-label="">
                              {!row.voidedAt && permissions.canExpenses && (
                                <div className="ad-actions">
                                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => setExpenseModal({ open: true, editing: row })}>تعديل</button>
                                  <button type="button" className="ad-btn ad-btn--sm ad-btn--red" onClick={() => void voidExpense(row)}>إلغاء</button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'inventory' && (
            <>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إجمالي الكمية بالمخزون" value={data.inventory.totalQuantity.toLocaleString('en-EG')} />
                <Stat label="قيمة المخزون بالتكلفة" value={money(data.inventory.costValue)} sub="سعر شراء/تكلفة الوحدة التاريخية الحالية، وليس سعر البيع" />
                <Stat label="القيمة البيعية التقديرية" value={money(data.inventory.retailValue)} sub="سعر البيع × الكمية — لا تُستخدم كتكلفة" />
                <Stat label="قطع بدون تكلفة" value={String(data.inventory.uncostedQty)} tone={data.inventory.uncosted ? 'amber' : ''} />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="تكلفة البضاعة المباعة (الفترة)" value={money(data.inventory.soldCost)} />
                <Stat label="خسائر مخزون (الفترة)" value={money(data.inventory.damagedLostCost)} sub="مرتجع/مسترد غير معاد للمخزون" />
              </div>
              <div className="ad-card">
                <div className="ad-card-head"><div><h2>تقييم المخزون حسب المنتج والمقاس</h2><p>التكلفة الفعلية = costOverride للمقاس إن وُجد وإلا product.cost؛ القيمة البيعية معلومة منفصلة.</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  {data.inventory.byProduct.length === 0 ? <div className="ad-empty">لا توجد منتجات نشطة.</div> : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>المنتج</th><th>المقاس</th><th>SKU</th><th>الكمية</th><th>تكلفة الوحدة</th><th>قيمة التكلفة</th><th>سعر البيع</th><th>قيمة بيعية تقديرية</th><th>الحالة</th></tr></thead>
                        <tbody>
                          {data.inventory.byProduct.flatMap((p) => p.variants.map((v) => (
                            <tr key={v.id}>
                              <td className="ad-strong" data-label="المنتج">{p.name}</td>
                              <td data-label="المقاس">{v.size}{!v.active ? ' (غير نشط)' : ''}</td>
                              <td data-label="SKU">{v.sku || '—'}</td>
                              <td className="ad-num" data-label="الكمية">{v.stock}</td>
                              <td className="ad-num" data-label="تكلفة الوحدة">{v.unitCost ?? 'غير محددة'}</td>
                              <td className="ad-num" data-label="قيمة التكلفة">{v.costValue ?? '—'}</td>
                              <td className="ad-num" data-label="سعر البيع">{v.unitPrice}</td>
                              <td className="ad-num" data-label="قيمة بيعية تقديرية">{v.retailValue}</td>
                              <td data-label="الحالة">{v.uncosted ? <span style={{ color: '#b7791f' }}>بدون تكلفة</span> : 'محددة'}</td>
                            </tr>
                          )))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'cashflow' && (
            <>
              <div className="ad-grid ad-grid--stats">
                <Stat label="الرصيد الافتتاحي" value={money(data.cashFlow.openingCash)} />
                <Stat label="إجمالي التدفقات الداخلة" value={money(data.cashFlow.totalInflows)} />
                <Stat label="إجمالي التدفقات الخارجة" value={money(data.cashFlow.totalOutflows)} />
                <Stat label="صافي التدفق النقدي" value={money(data.cashFlow.netCashFlow)} tone={Number(data.cashFlow.netCashFlow) >= 0 ? 'green' : 'red'} />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="الرصيد الختامي" value={money(data.cashFlow.closingCash)} sub={`الفترة ${data.range.from} → ${data.range.to}`} tone="green" />
                <Stat label="مستحقات لدى العملاء" value={money(data.receivables.outstandingReceivables)} sub={`${data.receivables.receivablesCount} طلب نشط غير محصل (لا يدخل النقدية)`} tone="amber" />
                <Stat label="التزامات مستحقة" value={money(data.receivables.outstandingPayables)} sub={`مصروفات ${money(data.receivables.unpaidExpenses)} · إعلانات ${money(data.receivables.unpaidAdExpenses)} · استردادات ${money(data.receivables.refundsDue)}`} tone="amber" />
                <Stat label="استثمار المخزون" value={money(data.capital.inventoryInvestment)} sub="أصل مخزون وليس نقدية" />
              </div>
              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head"><div><h2>التدفق النقدي للفترة</h2><p>يعتمد على تاريخ التحصيل (collectedAt) وتاريخ السداد (paidAt) وليس تاريخ الطلب.</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>البند</th><th>المبلغ (EGP)</th><th>الطبيعة</th></tr></thead>
                      <tbody>
                        <tr><td className="ad-strong" data-label="البند">الرصيد الافتتاحي</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.openingCash}</td><td data-label="الطبيعة">ترحيل من قبل بداية الفترة</td></tr>
                        <tr><td data-label="البند">مدفوعات العملاء المحصلة (غير COD)</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.customerPaymentsReceived}</td><td data-label="الطبيعة">تدفق داخل</td></tr>
                        <tr><td data-label="البند">تحصيلات الدفع عند الاستلام</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.codCollections}</td><td data-label="الطبيعة">تدفق داخل عند التحصيل فقط</td></tr>
                        <tr><td data-label="البند">ضخ رأس مال (أولي/إضافي)</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.capitalInjections}</td><td data-label="الطبيعة">تدفق داخل تمويلي — ليس إيرادًا</td></tr>
                        <tr><td className="ad-strong" data-label="البند">إجمالي الداخل</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.totalInflows}</td><td data-label="الطبيعة"></td></tr>
                        <tr><td data-label="البند">استردادات مدفوعة</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.refundsPaid}</td><td data-label="الطبيعة">تدفق خارج</td></tr>
                        <tr><td data-label="البند">مدفوعات موردين واستثمار مخزون</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.supplierPayments}</td><td data-label="الطبيعة">تدفق خارج</td></tr>
                        <tr><td data-label="البند">مدفوعات إعلانية</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.advertisingPayments}</td><td data-label="الطبيعة">تدفق خارج (مصروفات تسويق + حملات يدوية مسددة)</td></tr>
                        <tr><td data-label="البند">مدفوعات شحن</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.shippingPayments}</td><td data-label="الطبيعة">تدفق خارج</td></tr>
                        <tr><td data-label="البند">مصروفات تشغيلية مدفوعة أخرى</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.operatingExpensesPaid}</td><td data-label="الطبيعة">تدفق خارج</td></tr>
                        <tr><td data-label="البند">مسحوبات المالك</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.ownerWithdrawals}</td><td data-label="الطبيعة">تدفق خارج تمويلي</td></tr>
                        <tr><td className="ad-strong" data-label="البند">إجمالي الخارج</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.totalOutflows}</td><td data-label="الطبيعة"></td></tr>
                        <tr><td className="ad-strong" data-label="البند">صافي التدفق النقدي</td><td className="ad-num" data-label="المبلغ (EGP)">{data.cashFlow.netCashFlow}</td><td data-label="الطبيعة">الداخل − الخارج</td></tr>
                        <tr><td className="ad-strong" data-label="البند">الرصيد الختامي</td><td className="ad-num" data-label="المبلغ (EGP)"><b>{data.cashFlow.closingCash}</b></td><td data-label="الطبيعة">الافتتاحي + الصافي</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              <div className="ad-card">
                <div className="ad-card-head"><div><h2>تحصيلات الفترة</h2><p>الطلبات التي سُجل تاريخ تحصيلها خلال الفترة.</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  {data.cashFlow.collections.length === 0 ? <div className="ad-empty">لا توجد تحصيلات في هذه الفترة.</div> : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>رقم الطلب</th><th>تاريخ التحصيل</th><th>طريقة الدفع</th><th>المبلغ</th><th>الحالة</th></tr></thead>
                        <tbody>
                          {data.cashFlow.collections.map((c) => (
                            <tr key={c.id}>
                              <td className="ad-strong" data-label="رقم الطلب">{c.number}</td>
                              <td data-label="تاريخ التحصيل">{c.collectedAt ? dayOf(c.collectedAt) : '—'}</td>
                              <td data-label="طريقة الدفع">{c.paymentMethod}</td>
                              <td className="ad-num" data-label="المبلغ">{c.total}</td>
                              <td data-label="الحالة">{c.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
              <p className="ad-muted" style={{ fontSize: 12 }}>
                ملاحظة: «النقدية المتاحة» رقم تقديري مبني على الحركات المسجلة فقط (التحصيلات، الاستردادات، المصروفات المسددة، الحملات المسددة، وحركات رأس المال).
                لا يشمل تلقائيًا إنفاق Meta المعلن غير المسجل كمدفوع، ولا أرصدة بنكية خارجية. سجّل مدفوعات Meta الفعلية كإنفاق يدوي بحالة «مدفوع» إن رغبت في عكسها نقديًا.
              </p>
            </>
          )}

          {tab === 'reports' && (
            <>
              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head">
                  <div><h2>تصدير التقارير (CSV / Excel)</h2><p>كل تقرير يُبنى من نفس البيانات المحسوبة أعلاه لنفس الفترة؛ التصدير مسجل في سجل النشاط.</p></div>
                </div>
                <div className="ad-card-body ad-card-body--flush">
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>التقرير</th><th>الوصف</th><th>CSV</th><th>Excel (XLS)</th></tr></thead>
                      <tbody>
                        {(FINANCE_REPORTS as readonly FinanceReportType[]).map((r) => (
                          <tr key={r}>
                            <td className="ad-strong" data-label="التقرير">{FINANCE_REPORT_LABELS[r]}</td>
                            <td className="ad-muted" data-label="الوصف">
                              {r === 'monthly_pnl' && 'قائمة أرباح وخسائر لكل شهر ميلادي في الفترة'}
                              {r === 'revenue' && 'تفاصيل الطلبات وإجماليات الإيرادات/التكلفة'}
                              {r === 'expenses' && 'المصروفات المسجلة وإجمالياتها'}
                              {r === 'marketing' && 'الإنفاق والإيراد المنسوب وROAS وحملات Meta واليدوية'}
                              {r === 'inventory' && 'تقييم المخزون بالتكلفة والقيمة البيعية التقديرية'}
                              {r === 'cashflow' && 'الرصيد الافتتاحي والتدفقات والرصيد الختامي'}
                              {r === 'capital' && 'رأس المال والمسحوبات والأرباح المحتجزة والحركات'}
                            </td>
                            <td data-label="CSV"><button type="button" className="ad-btn ad-btn--sm" disabled={!permissions.canExport} onClick={() => downloadReport(r, 'csv')}>↓ CSV</button></td>
                            <td data-label="Excel (XLS)"><button type="button" className="ad-btn ad-btn--sm" disabled={!permissions.canExport} onClick={() => downloadReport(r, 'xls')}>↓ Excel</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="ad-card">
                <div className="ad-card-head">
                  <div><h2>إعدادات المالية</h2><p>تُستخدم نسبة ومبلغ رسوم الدفع عند توثيق أول دفعة مدفوعة للطلب (لقطة تاريخية لا تُعاد كتابتها).</p></div>
                </div>
                <div className="ad-card-body">
                  <form onSubmit={saveFeeSettings} className="ad-grid ad-grid--2" style={{ alignItems: 'end' }}>
                    <label className="ad-field">
                      <span>نسبة رسوم الدفع (%)</span>
                      <input className="ad-input ad-input-ltr" value={feePercent} onChange={(e) => setFeePercent(e.target.value)} inputMode="decimal" disabled={!permissions.canManage} placeholder="0" />
                      <small>مثال: 2.5</small>
                    </label>
                    <label className="ad-field">
                      <span>رسم ثابت لكل عملية (EGP)</span>
                      <input className="ad-input ad-input-ltr" value={feeFixed} onChange={(e) => setFeeFixed(e.target.value)} inputMode="decimal" disabled={!permissions.canManage} placeholder="0" />
                      <small>الافتراضي 0 إن لم تكن هناك رسوم</small>
                    </label>
                    <div>
                      <button type="submit" className="ad-btn ad-btn--dark" disabled={!permissions.canManage || feeBusy}>
                        {feeBusy ? 'جاري الحفظ…' : 'حفظ الإعدادات'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {expenseModal.open && (
        <ExpenseModal
          editing={expenseModal.editing}
          onClose={() => setExpenseModal({ open: false, editing: null })}
          onSaved={async () => {
            setExpenseModal({ open: false, editing: null });
            await refreshAll();
          }}
        />
      )}
      {capitalModal.open && (
        <CapitalModal
          editing={capitalModal.editing}
          onClose={() => setCapitalModal({ open: false, editing: null })}
          onSaved={async () => {
            setCapitalModal({ open: false, editing: null });
            await refreshAll();
          }}
        />
      )}
      {adModal.open && (
        <AdModal
          editing={adModal.editing}
          onClose={() => setAdModal({ open: false, editing: null })}
          onSaved={async () => {
            setAdModal({ open: false, editing: null });
            await refreshAll();
          }}
        />
      )}
    </div>
  );
}

function ExpenseModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: ExpenseRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useAdminToast();
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(editing ? '' : idemKey());
  const [form, setForm] = useState({
    category: editing?.category || 'PACKAGING',
    date: editing ? dayInput(editing.date) : todayCairo(),
    amount: editing?.amount || '',
    description: editing?.description || '',
    note: editing?.note || '',
    vendor: editing?.vendor || '',
    reference: editing?.reference || '',
    paymentStatus: editing?.paymentStatus || 'PAID',
    paidAt: dayInput(editing?.paidAt),
  });
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload: Record<string, unknown> = { ...form };
    if (editing) payload.id = editing.id;
    else payload.idempotencyKey = keyRef.current;
    const res = await adminFetch(editing ? '/api/admin/finance/expenses' : '/api/admin/finance/expenses', {
      method: editing ? 'PATCH' : 'POST',
      json: payload,
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ المصروف', true);
      return;
    }
    toast(editing ? 'تم تعديل المصروف' : 'تم تسجيل المصروف');
    await onSaved();
  }

  return (
    <Modal title={editing ? 'تعديل مصروف' : 'إضافة مصروف'} onClose={onClose}>
      <form onSubmit={submit} className="ad-grid ad-grid--2">
        <label className="ad-field">
          <span>التصنيف</span>
          <select className="ad-select" value={form.category} onChange={(e) => set('category', e.target.value)} required>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[c]}</option>)}
          </select>
        </label>
        <label className="ad-field">
          <span>التاريخ</span>
          <input className="ad-input ad-input-ltr" type="date" value={form.date} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <label className="ad-field">
          <span>المبلغ (EGP)</span>
          <input className="ad-input ad-input-ltr" value={form.amount} onChange={(e) => set('amount', e.target.value)} inputMode="decimal" placeholder="0.00" required />
        </label>
        <label className="ad-field">
          <span>حالة السداد</span>
          <select className="ad-select" value={form.paymentStatus} onChange={(e) => set('paymentStatus', e.target.value)}>
            <option value="PAID">مدفوع (يُخصم من النقدية)</option>
            <option value="UNPAID">غير مدفوع (التزام مستحق)</option>
          </select>
        </label>
        {form.paymentStatus === 'PAID' && (
          <label className="ad-field">
            <span>تاريخ السداد</span>
            <input className="ad-input ad-input-ltr" type="date" value={form.paidAt} onChange={(e) => set('paidAt', e.target.value)} />
            <small>اتركه فارغًا لاستخدام تاريخ المصروف</small>
          </label>
        )}
        <label className="ad-field" style={{ gridColumn: '1 / -1' }}>
          <span>الوصف</span>
          <input className="ad-input" value={form.description} onChange={(e) => set('description', e.target.value)} required />
        </label>
        <label className="ad-field">
          <span>المورد / الجهة</span>
          <input className="ad-input" value={form.vendor} onChange={(e) => set('vendor', e.target.value)} />
        </label>
        <label className="ad-field">
          <span>المرجع / رقم الفاتورة</span>
          <input className="ad-input" value={form.reference} onChange={(e) => set('reference', e.target.value)} />
        </label>
        <label className="ad-field" style={{ gridColumn: '1 / -1' }}>
          <span>ملاحظات</span>
          <textarea className="ad-textarea" value={form.note} onChange={(e) => set('note', e.target.value)} rows={2} />
        </label>
        <div className="ad-row" style={{ gridColumn: '1 / -1', justifyContent: 'flex-end' }}>
          <button type="button" className="ad-btn ad-btn--ghost" onClick={onClose}>إلغاء</button>
          <button type="submit" className="ad-btn ad-btn--dark" disabled={busy}>{busy ? 'جاري الحفظ…' : editing ? 'حفظ التعديل' : 'إضافة المصروف'}</button>
        </div>
      </form>
    </Modal>
  );
}

function CapitalModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: CapitalRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useAdminToast();
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(editing ? '' : idemKey());
  const [form, setForm] = useState({
    type: editing?.type || 'INITIAL_CAPITAL',
    date: editing ? dayInput(editing.date) : todayCairo(),
    amount: editing?.amount || '',
    category: editing?.category || '',
    description: editing?.description || '',
    reference: editing?.reference || '',
  });
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload: Record<string, unknown> = { ...form };
    if (editing) payload.id = editing.id;
    else payload.idempotencyKey = keyRef.current;
    const res = await adminFetch('/api/admin/finance/capital', {
      method: editing ? 'PATCH' : 'POST',
      json: payload,
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ حركة رأس المال', true);
      return;
    }
    toast(editing ? 'تم تعديل الحركة' : 'تم تسجيل حركة رأس المال');
    await onSaved();
  }

  return (
    <Modal title={editing ? 'تعديل حركة رأس مال' : 'إضافة حركة رأس مال'} onClose={onClose}>
      <form onSubmit={submit} className="ad-grid ad-grid--2">
        <label className="ad-field">
          <span>النوع</span>
          <select className="ad-select" value={form.type} onChange={(e) => set('type', e.target.value)} required>
            {CAPITAL_TYPES.map((t) => <option key={t} value={t}>{CAPITAL_TYPE_LABELS[t]}</option>)}
          </select>
        </label>
        <label className="ad-field">
          <span>التاريخ</span>
          <input className="ad-input ad-input-ltr" type="date" value={form.date} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <label className="ad-field">
          <span>المبلغ (EGP)</span>
          <input className="ad-input ad-input-ltr" value={form.amount} onChange={(e) => set('amount', e.target.value)} inputMode="decimal" placeholder="0.00" required />
        </label>
        <label className="ad-field">
          <span>التصنيف (اختياري)</span>
          <input className="ad-input" value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="مثال: رأس مال مؤسس" />
        </label>
        <label className="ad-field" style={{ gridColumn: '1 / -1' }}>
          <span>الوصف</span>
          <input className="ad-input" value={form.description} onChange={(e) => set('description', e.target.value)} required />
        </label>
        <label className="ad-field" style={{ gridColumn: '1 / -1' }}>
          <span>المرجع</span>
          <input className="ad-input" value={form.reference} onChange={(e) => set('reference', e.target.value)} />
        </label>
        <p className="ad-muted" style={{ gridColumn: '1 / -1', margin: 0, fontSize: 12 }}>
          ضخ رأس المال وحركات المالك لا تُسجل كإيرادات. «استثمار في المخزون» يُعامل كتدفق خارج نقدي مقابل أصل مخزون.
        </p>
        <div className="ad-row" style={{ gridColumn: '1 / -1', justifyContent: 'flex-end' }}>
          <button type="button" className="ad-btn ad-btn--ghost" onClick={onClose}>إلغاء</button>
          <button type="submit" className="ad-btn ad-btn--dark" disabled={busy}>{busy ? 'جاري الحفظ…' : editing ? 'حفظ التعديل' : 'إضافة الحركة'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AdModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: AdRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useAdminToast();
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(editing ? '' : idemKey());
  const [form, setForm] = useState({
    platform: editing?.platform || 'MANUAL',
    campaignName: editing?.campaignName || '',
    date: editing ? dayInput(editing.date) : todayCairo(),
    amount: editing?.amount || '',
    attributedRevenue: editing?.attributedRevenue || '0',
    currency: editing?.currency || 'EGP',
    paymentStatus: editing?.paymentStatus || 'PAID',
    paidAt: dayInput(editing?.paidAt),
    notes: editing?.notes || '',
    reference: editing?.reference || '',
  });
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload: Record<string, unknown> = { ...form };
    if (editing) payload.id = editing.id;
    else payload.idempotencyKey = keyRef.current;
    const res = await adminFetch('/api/admin/finance/ads', {
      method: editing ? 'PATCH' : 'POST',
      json: payload,
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ الإنفاق الإعلاني', true);
      return;
    }
    toast(editing ? 'تم تعديل السجل' : 'تم تسجيل الإنفاق الإعلاني');
    await onSaved();
  }

  return (
    <Modal title={editing ? 'تعديل إنفاق إعلاني' : 'إضافة إنفاق إعلاني يدوي'} onClose={onClose}>
      <form onSubmit={submit} className="ad-grid ad-grid--2">
        <label className="ad-field">
          <span>المنصة</span>
          <select className="ad-select" value={form.platform} onChange={(e) => set('platform', e.target.value)}>
            {AD_PLATFORMS.map((p) => <option key={p} value={p}>{AD_PLATFORM_LABELS[p]}</option>)}
          </select>
        </label>
        <label className="ad-field">
          <span>اسم الحملة</span>
          <input className="ad-input" value={form.campaignName} onChange={(e) => set('campaignName', e.target.value)} required />
        </label>
        <label className="ad-field">
          <span>التاريخ</span>
          <input className="ad-input ad-input-ltr" type="date" value={form.date} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <label className="ad-field">
          <span>مبلغ الإنفاق</span>
          <input className="ad-input ad-input-ltr" value={form.amount} onChange={(e) => set('amount', e.target.value)} inputMode="decimal" required />
        </label>
        <label className="ad-field">
          <span>الإيراد المنسوب يدويًا</span>
          <input className="ad-input ad-input-ltr" value={form.attributedRevenue} onChange={(e) => set('attributedRevenue', e.target.value)} inputMode="decimal" />
          <small>يُستخدم في ROAS فقط — ليس إيرادًا محاسبيًا إضافيًا</small>
        </label>
        <label className="ad-field">
          <span>العملة</span>
          <input className="ad-input ad-input-ltr" value={form.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} maxLength={3} />
          <small>غير EGP يُحفظ ويعرض لكنه لا يدخل في الإجماليات</small>
        </label>
        <label className="ad-field">
          <span>حالة السداد</span>
          <select className="ad-select" value={form.paymentStatus} onChange={(e) => set('paymentStatus', e.target.value)}>
            <option value="PAID">مدفوع (يُخصم من النقدية)</option>
            <option value="UNPAID">غير مدفوع (التزام مستحق)</option>
          </select>
        </label>
        {form.paymentStatus === 'PAID' && (
          <label className="ad-field">
            <span>تاريخ السداد</span>
            <input className="ad-input ad-input-ltr" type="date" value={form.paidAt} onChange={(e) => set('paidAt', e.target.value)} />
          </label>
        )}
        <label className="ad-field">
          <span>المرجع</span>
          <input className="ad-input" value={form.reference} onChange={(e) => set('reference', e.target.value)} />
        </label>
        <label className="ad-field" style={{ gridColumn: '1 / -1' }}>
          <span>ملاحظات</span>
          <textarea className="ad-textarea" value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} />
        </label>
        <div className="ad-row" style={{ gridColumn: '1 / -1', justifyContent: 'flex-end' }}>
          <button type="button" className="ad-btn ad-btn--ghost" onClick={onClose}>إلغاء</button>
          <button type="submit" className="ad-btn ad-btn--dark" disabled={busy}>{busy ? 'جاري الحفظ…' : editing ? 'حفظ التعديل' : 'إضافة السجل'}</button>
        </div>
      </form>
    </Modal>
  );
}
