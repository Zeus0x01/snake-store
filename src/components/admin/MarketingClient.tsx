'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { adminFetch, useAdminToast } from '@/components/admin/AdminUI';
import { PERIOD_LABELS, type PeriodKey } from '@/lib/dates';

type Account = { id: string; accountId: string; name: string; currency: string; timezoneName: string; status: number | null };
type Connection = {
  status: string;
  adAccountId: string | null;
  adAccountName: string | null;
  adAccountCurrency: string | null;
  tokenExpiresAt: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  hasAccessToken: boolean;
  hasCapiToken: boolean;
  availableAccounts: Account[];
};
type Config = {
  oauthConfigured: boolean;
  appIdPresent: boolean;
  appSecretPresent: boolean;
  encryptionConfigured: boolean;
  capiEnvConfigured: boolean;
  redirectUri: string;
  graphVersion: string;
  missing: string[];
};
type Summary = {
  spend: string;
  purchaseValue: string;
  purchases: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  ctr: string | null;
  cpc: string | null;
  cpm: string | null;
  frequency: string | null;
  metaRoas: string | null;
  metaCostPerPurchase: string | null;
  currency: string;
  trackedOrders: number;
  trackedRevenue: string;
  confirmedOrders: number;
  deliveredOrders: number;
  collectedRevenue: string;
  attributedTrackedOrders: number;
  unattributedTrackedOrders: number;
};
type PerfRow = {
  id: string;
  name: string;
  status: string | null;
  objective?: string | null;
  dailyBudget?: string | null;
  lifetimeBudget?: string | null;
  campaignId?: string;
  adSetId?: string;
  spend: string;
  purchaseValue: string;
  purchases: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  ctr: string | null;
  cpc: string | null;
  cpm: string | null;
  frequency: string | null;
  metaRoas: string | null;
  metaCostPerPurchase: string | null;
  currency: string;
  trackedOrders?: number;
  trackedRevenue?: string;
  confirmedOrders?: number;
  deliveredOrders?: number;
  collectedRevenue?: string;
};
type SyncRun = {
  id: string;
  trigger: string;
  status: string;
  dateFrom: string;
  dateTo: string;
  startedAt: string;
  finishedAt: string | null;
  rowsSynced: number;
  pagesFetched: number;
  error: string | null;
};
type ConversionEvent = {
  id: string;
  eventId: string;
  orderId: string | null;
  eventName: string;
  status: string;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
};
type MetaData = {
  connection: Connection;
  pixelId: string;
  config: Config;
  lastSync: {
    id: string;
    trigger: string;
    dateFrom: string;
    dateTo: string;
    startedAt: string;
    finishedAt: string | null;
    rowsSynced: number;
    pagesFetched: number;
  } | null;
  syncRuns: SyncRun[];
  conversionEvents: ConversionEvent[];
  range: { period: string; from: string; to: string; label: string };
  account: { id: string | null; name: string | null; currency: string | null } | null;
  currency: string;
  historyNote: string | null;
  summary: Summary | null;
  campaigns: PerfRow[];
  adsets: PerfRow[];
  ads: PerfRow[];
};
type FinanceSlice = {
  range: { period: string; from: string; to: string; label: string };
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
    trackedOrders: number;
    trackedRevenue: string;
    trackedCollectedRevenue: string;
    newCustomers: number;
    acquiredCustomers: number;
    breakEvenRoas: string | null;
  };
  pnl: { breakEvenRoas: string | null; advertisingSpend: string; netProfit: string };
  overview: { advertisingSpend: string; netProfit: string; netRevenue: string; roas: string | null };
};

const PERIODS: PeriodKey[] = ['today', '7d', '30d', 'month', 'last_month', 'custom'];

function money(value: string | number | null | undefined, currency = 'EGP'): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return `${n.toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

function numText(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString('en-EG');
}

function ratio(value: string | null | undefined): string {
  return value === null || value === undefined || value === '' ? '—' : value;
}

function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
}

function Stat({ label, value, sub, tone = '' }: { label: string; value: string; sub?: string; tone?: '' | 'green' | 'amber' | 'red' }) {
  return (
    <div className={`ad-stat${tone ? ` ad-stat--${tone}` : ''}`}>
      <span className="ad-stat-label">{label}</span>
      <span className="ad-stat-value" style={{ fontSize: value.length > 18 ? 18 : undefined }}>{value}</span>
      {sub && <span className="ad-stat-sub">{sub}</span>}
    </div>
  );
}

const NOTICES: Record<string, { text: string; error?: boolean }> = {
  connected: { text: 'تم ربط حساب Meta بنجاح. اختر الحساب الإعلاني ثم نفّذ مزامنة.' },
  denied: { text: 'تم رفض إذن Meta أو إلغاء الربط.', error: true },
  state_error: { text: 'فشل التحقق من حالة OAuth — أعد المحاولة من نفس المتصفح.', error: true },
  missing_code: { text: 'لم يُرجع Meta رمز التفويض.', error: true },
  oauth_error: { text: 'فشل تبادل رمز Meta. راجع إعدادات التطبيق وسجل النشاط.', error: true },
  config_missing: { text: 'إعدادات Meta على الخادم غير مكتملة (META_APP_ID / META_APP_SECRET / META_ENCRYPTION_KEY).', error: true },
};

export default function MarketingClient({
  permissions,
  initialNotice,
}: {
  permissions: { canManage: boolean };
  initialNotice?: string;
}) {
  const toast = useAdminToast();
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<{ meta?: MetaData; finance?: FinanceSlice } | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncBusy, setSyncBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [accountChoice, setAccountChoice] = useState('');
  const [pixelInput, setPixelInput] = useState('');
  const [capiInput, setCapiInput] = useState('');
  const [clearCapi, setClearCapi] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const notice = initialNotice ? NOTICES[initialNotice] : null;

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

  const load = useCallback(async () => {
    if (period === 'custom' && (!from || !to)) {
      toast('يرجى تحديد تاريخ البداية والنهاية', true);
      return;
    }
    setLoading(true);
    const res = await adminFetch<{ meta?: MetaData; finance?: FinanceSlice }>(`/api/admin/meta?${rangeQuery}`);
    if (res.ok && res.data.meta) {
      setData({ meta: res.data.meta, finance: res.data.finance });
      setAccountChoice((prev) => prev || res.data.meta?.connection.adAccountId || res.data.meta?.connection.availableAccounts[0]?.id || '');
      setPixelInput((prev) => prev || res.data.meta?.pixelId || '');
    } else {
      toast(res.data.error || 'تعذّر تحميل بيانات Meta', true);
    }
    setLoading(false);
  }, [rangeQuery, period, from, to, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const meta = data?.meta;
  const finance = data?.finance;
  const connection = meta?.connection;
  const summary = meta?.summary;
  const currency = meta?.currency || connection?.adAccountCurrency || 'EGP';

  async function selectAccount() {
    if (!permissions.canManage || !accountChoice) return;
    setActionBusy(true);
    const res = await adminFetch('/api/admin/meta', {
      method: 'PATCH',
      json: { action: 'select_account', adAccountId: accountChoice },
    });
    setActionBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر اختيار الحساب الإعلاني', true);
      return;
    }
    toast('تم اختيار الحساب الإعلاني');
    await load();
  }

  async function disconnect() {
    if (!permissions.canManage) return;
    if (!window.confirm('فصل تكامل Meta؟ سيتم مسح رموز الوصول المشفرة مع الاحتفاظ بالبيانات التاريخية.')) return;
    setActionBusy(true);
    const res = await adminFetch('/api/admin/meta', { method: 'PATCH', json: { action: 'disconnect' } });
    setActionBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر فصل Meta', true);
      return;
    }
    toast('تم فصل تكامل Meta');
    await load();
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!permissions.canManage) return;
    setSettingsBusy(true);
    const res = await adminFetch('/api/admin/meta', {
      method: 'PATCH',
      json: {
        action: 'settings',
        pixelId: pixelInput,
        capiAccessToken: capiInput || undefined,
        clearCapiToken: clearCapi,
      },
    });
    setSettingsBusy(false);
    setCapiInput('');
    setClearCapi(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حفظ إعدادات Meta', true);
      return;
    }
    toast('تم حفظ إعدادات Pixel وCAPI');
    await load();
  }

  async function manualSync() {
    if (!permissions.canManage) return;
    if (period === 'custom' && (!from || !to)) {
      toast('حدد نطاق التاريخ أولًا', true);
      return;
    }
    setSyncBusy(true);
    const res = await adminFetch<{ rowsSynced?: number; pagesFetched?: number; insightRows?: number }>('/api/admin/meta/sync', {
      method: 'POST',
      json: { from: meta?.range.from, to: meta?.range.to },
    });
    setSyncBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'فشلت مزامنة Meta', true);
      await load();
      return;
    }
    toast(`تمت المزامنة: ${res.data.rowsSynced ?? 0} صف تم حفظه`);
    await load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>إعلانات Meta وPixel وCAPI</h1>
          <p>
            تكامل أصلي مع Meta Marketing API بصلاحية ads_read فقط، مع حفظ تاريخي للإنفاق والظهورات والنقرات والنتائج.
            أرقام Meta المعلنة تُعرض بجانب نتائج SNAKE الفعلية ولا تُستبدل بها ولا يُفترض أنها تحصيل نقدي.
          </p>
        </div>
        <div className="ad-actions">
          <Link href="/admin/integrations#ads-platforms" className="ad-btn ad-btn--sm">Google / TikTok / Snapchat ↗</Link>
          <Link href="/admin/finance" className="ad-btn ad-btn--sm">← العودة إلى المالية</Link>
        </div>
      </div>

      {notice && (
        <div className="ad-card" style={{ marginBottom: 14, borderColor: notice.error ? '#c53030' : '#2f6f4e', background: notice.error ? '#fff5f5' : '#f4fbf6' }}>
          <div className="ad-card-body">{notice.text}</div>
        </div>
      )}

      {loading && !meta ? (
        <div className="ad-card"><div className="ad-empty">جاري تحميل حالة التكامل…</div></div>
      ) : !meta || !connection ? (
        <div className="ad-card"><div className="ad-empty">تعذّر تحميل بيانات Meta.</div></div>
      ) : (
        <>
          <div className="ad-card" style={{ marginBottom: 14 }}>
            <div className="ad-card-head">
              <div>
                <h2>حالة الربط والإعدادات</h2>
                <p>الرموز تُشفّر على الخادم (AES-256-GCM) ولا تُعاد للمتصفح مطلقًا. الربط يطلب ads_read فقط بدون ads_management.</p>
              </div>
              <div className="ad-actions">
                {permissions.canManage && connection.status !== 'CONNECTED' && meta.config.oauthConfigured && (
                  <a href="/api/admin/meta/oauth/start" className="ad-btn ad-btn--dark">ربط حساب Meta عبر OAuth</a>
                )}
                {permissions.canManage && connection.status === 'CONNECTED' && (
                  <button type="button" className="ad-btn ad-btn--red" onClick={() => void disconnect()} disabled={actionBusy}>فصل الربط</button>
                )}
              </div>
            </div>
            <div className="ad-card-body">
              <div className="ad-grid ad-grid--stats" style={{ marginBottom: 14 }}>
                <Stat
                  label="حالة الاتصال"
                  value={connection.status === 'CONNECTED' ? 'متصل' : connection.status === 'EXPIRED' ? 'منتهي الصلاحية' : connection.status === 'ERROR' ? 'خطأ' : 'غير متصل'}
                  sub={connection.hasAccessToken ? 'رمز OAuth مشفر محفوظ' : 'لا يوجد رمز OAuth'}
                  tone={connection.status === 'CONNECTED' ? 'green' : connection.status === 'DISCONNECTED' ? '' : 'amber'}
                />
                <Stat label="انتهاء رمز الوصول" value={dateTime(connection.tokenExpiresAt)} sub={connection.tokenExpiresAt && new Date(connection.tokenExpiresAt).getTime() <= Date.now() ? 'منتهي — أعد الربط' : 'صلاحية طويلة الأجل'} />
                <Stat label="آخر مزامنة ناجحة" value={dateTime(meta.lastSync?.finishedAt || meta.lastSync?.startedAt || connection.lastSyncAt)} sub={meta.lastSync ? `${meta.lastSync.trigger} · ${meta.lastSync.rowsSynced} صف · ${meta.lastSync.pagesFetched} صفحة` : 'لم تتم مزامنة ناجحة بعد'} tone={meta.lastSync ? 'green' : 'amber'} />
                <Stat label="آخر خطأ" value={connection.lastError ? 'يوجد خطأ' : 'لا يوجد'} sub={connection.lastError || '—'} tone={connection.lastError ? 'red' : ''} />
              </div>

              {meta.lastSync && (
                <p className="ad-muted" style={{ marginTop: 0 }}>
                  آخر مزامنة ناجحة غطّت الفترة {meta.lastSync.dateFrom} → {meta.lastSync.dateTo}. الفترات التي لم تُزامَن بعد لا تعرض أصفارًا مضللة — تظهر فارغة.
                </p>
              )}

              {connection.status === 'CONNECTED' && connection.availableAccounts.length > 0 && (
                <div className="ad-row ad-row--between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                  <div>
                    <b>الحساب الإعلاني المحدد:</b>{' '}
                    {connection.adAccountName ? `${connection.adAccountName} (${connection.adAccountCurrency || ''})` : 'لم يتم الاختيار بعد'}
                  </div>
                  {permissions.canManage && (
                    <div className="ad-actions">
                      <select className="ad-select" value={accountChoice} onChange={(e) => setAccountChoice(e.target.value)} style={{ minWidth: 240 }}>
                        {connection.availableAccounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.name} — {a.accountId} ({a.currency})</option>
                        ))}
                      </select>
                      <button type="button" className="ad-btn" onClick={() => void selectAccount()} disabled={actionBusy || !accountChoice}>اختيار الحساب</button>
                    </div>
                  )}
                </div>
              )}

              {meta.config.missing.length > 0 && (
                <div style={{ color: '#b7791f', fontSize: 12, marginBottom: 12 }}>
                  إعدادات ناقصة على الخادم: {meta.config.missing.join(' · ')} — راجع docs/FINANCE_META_SETUP.md.
                </div>
              )}

              {permissions.canManage && (
                <form onSubmit={saveSettings} className="ad-grid ad-grid--2" style={{ alignItems: 'end', borderTop: '1px solid var(--ad-line)', paddingTop: 14 }}>
                  <label className="ad-field">
                    <span>Meta Pixel ID</span>
                    <input className="ad-input ad-input-ltr" value={pixelInput} onChange={(e) => setPixelInput(e.target.value.trim())} inputMode="numeric" placeholder="1234567890" />
                    <small>يُستخدم لمتتبع المتجر (PageView / ViewContent / AddToCart / InitiateCheckout / Purchase + eventID موحّد مع CAPI).</small>
                  </label>
                  <label className="ad-field">
                    <span>رمز Conversions API (اختياري)</span>
                    <input className="ad-input ad-input-ltr" type="password" value={capiInput} onChange={(e) => setCapiInput(e.target.value)} placeholder={connection.hasCapiToken ? '•••••••• (محفوظ مشفرًا)' : 'System User Token أو Dataset Token'} autoComplete="off" />
                    <small>إن تُرك فارغًا يُستخدم META_CAPI_ACCESS_TOKEN أو رمز OAuth المتصل. لا يُعرض الرمز مطلقًا.</small>
                  </label>
                  <label className="ad-row" style={{ gap: 6, fontSize: 12 }}>
                    <input type="checkbox" checked={clearCapi} onChange={(e) => setClearCapi(e.target.checked)} />
                    مسح رمز CAPI المحفوظ
                  </label>
                  <div className="ad-actions" style={{ justifyContent: 'flex-end' }}>
                    <button type="submit" className="ad-btn ad-btn--dark" disabled={settingsBusy}>{settingsBusy ? 'جاري الحفظ…' : 'حفظ إعدادات Pixel/CAPI'}</button>
                  </div>
                </form>
              )}

              {!permissions.canManage && (
                <p className="ad-muted" style={{ marginBottom: 0 }}>لديك صلاحية عرض فقط. إدارة الربط والإعدادات والمزامنة تتطلب صلاحية meta.manage.</p>
              )}
            </div>
          </div>

          <div className="ad-card" style={{ marginBottom: 14 }}>
            <div className="ad-card-body ad-row ad-row--between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div className="ad-actions">
                {PERIODS.map((p) => (
                  <button key={p} type="button" className={`ad-chip${period === p ? ' is-active' : ''}`} onClick={() => setPeriod(p)}>
                    {PERIOD_LABELS[p]}
                  </button>
                ))}
                {period === 'custom' && (
                  <>
                    <input className="ad-input ad-input-ltr" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="من" />
                    <input className="ad-input ad-input-ltr" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="إلى" />
                    <button type="button" className="ad-btn ad-btn--sm ad-btn--dark" onClick={() => void load()} disabled={loading}>تطبيق</button>
                  </>
                )}
              </div>
              <div className="ad-actions">
                <button type="button" className="ad-btn ad-btn--sm" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
                {permissions.canManage && (
                  <button type="button" className="ad-btn ad-btn--sm ad-btn--dark" onClick={() => void manualSync()} disabled={syncBusy || connection.status === 'DISCONNECTED'}>
                    {syncBusy ? 'جاري المزامنة…' : `مزامنة ${meta.range.label}`}
                  </button>
                )}
              </div>
            </div>
          </div>

          {meta.historyNote && (
            <div className="ad-card" style={{ marginBottom: 14, borderColor: '#b7791f', background: '#fffaf0' }}>
              <div className="ad-card-body">{meta.historyNote}</div>
            </div>
          )}

          {!meta.account && (
            <div className="ad-card" style={{ marginBottom: 14 }}>
              <div className="ad-empty">
                {connection.status === 'CONNECTED'
                  ? 'اختر حسابًا إعلانيًا لعرض البيانات ومزامنتها.'
                  : 'اربط حساب Meta عبر OAuth ثم اختر حسابًا إعلانيًا. حتى ذلك الحين لا توجد أرقام Meta حقيقية لعرضها.'}
              </div>
            </div>
          )}

          {meta.account && summary && (
            <>
              <div className="ad-grid ad-grid--stats">
                <Stat label="إنفاق Meta (الفترة)" value={money(summary.spend, currency)} sub={`العملة ${currency} · محفوظ من Marketing API`} />
                <Stat label="قيمة الشراء المعلنة من Meta" value={money(summary.purchaseValue, currency)} sub="ليست إيرادًا محاسبيًا ولا تحصيلًا" />
                <Stat label="مشتريات Meta المعلنة" value={numText(summary.purchases)} sub={`تكلفة الشراء المعلنة ${money(summary.metaCostPerPurchase, currency)}`} />
                <Stat label="ROAS المعلن من Meta" value={ratio(summary.metaRoas)} sub="Purchase Value ÷ Spend (حسب Meta)" />
              </div>
              <div className="ad-grid ad-grid--stats">
                <Stat label="الظهورات Impressions" value={numText(summary.impressions)} sub={`الوصول (مجموع تقارير يومية غير منزوع التكرار) ${numText(summary.reach)}`} />
                <Stat label="النقرات Clicks" value={numText(summary.clicks)} sub={`نقرات الروابط ${numText(summary.linkClicks)}`} />
                <Stat label="CTR / CPC / CPM" value={`${ratio(summary.ctr)}%`} sub={`CPC ${money(summary.cpc, currency)} · CPM ${money(summary.cpm, currency)}`} />
                <Stat label="التكرار Frequency" value={ratio(summary.frequency)} sub="Impressions ÷ Reach (تقديري)" />
              </div>
            </>
          )}

          {finance && (
            <>
              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head">
                  <div><h2>مقارنة: ما تعلنه Meta مقابل ما سجّلته SNAKE</h2><p>الإيراد المنسوب تقديري حسب آخر UTM/fbclid محفوظ مع الطلب. الطلب المؤكد غير المسلّم ليس إيرادًا محققًا، والمحصّل هو الأساس النقدي فقط.</p></div>
                </div>
                <div className="ad-card-body ad-card-body--flush">
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead>
                        <tr><th>المؤشر</th><th>Meta المعلن</th><th>SNAKE — طلبات منسوبة</th><th>ملاحظة</th></tr>
                      </thead>
                      <tbody>
                        <tr><td className="ad-strong" data-label="المؤشر">الإنفاق الإعلاني</td><td className="ad-num" data-label="Meta المعلن">{money(finance.marketing.metaSpend, currency)}</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{money(finance.marketing.adSpend, 'EGP')}</td><td data-label="ملاحظة">إجمالي SNAKE يشمل Meta + حملات يدوية + مصروفات تسويق (EGP فقط)</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">الإيراد / قيمة الشراء</td><td className="ad-num" data-label="Meta المعلن">{money(summary?.purchaseValue || '0', currency)}</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{money(finance.marketing.trackedRevenue, 'EGP')}</td><td data-label="ملاحظة">ليست نفس المقاييس ولا يُفترض تطابقها</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">ROAS</td><td className="ad-num" data-label="Meta المعلن">{ratio(summary?.metaRoas)}</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{ratio(finance.marketing.roas)}</td><td data-label="ملاحظة">ROAS التعادل العام {ratio(finance.marketing.breakEvenRoas)}</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">الطلبات</td><td className="ad-num" data-label="Meta المعلن">{numText(summary?.purchases)} (مشتريات Meta)</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{finance.marketing.trackedOrders} طلب منسوب</td><td data-label="ملاحظة">طلبات SNAKE تُربط بالحملة عبر utm_campaign</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">مؤكدة / مسلّمة</td><td className="ad-num" data-label="Meta المعلن">—</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{numText(summary?.confirmedOrders)} مؤكدة · {numText(summary?.deliveredOrders)} مسلّمة</td><td data-label="ملاحظة">حالات الطلب الفعلية في SNAKE</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">مُحصّل نقديًا</td><td className="ad-num" data-label="Meta المعلن">—</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{money(finance.marketing.trackedCollectedRevenue, 'EGP')}</td><td data-label="ملاحظة">الطلبات المنسوبة التي لها collectedAt فعلي</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">الطلبات المنسوبة بلا مطابقة حملة</td><td className="ad-num" data-label="Meta المعلن">—</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{numText(summary?.unattributedTrackedOrders)}</td><td data-label="ملاحظة">مصدر/كليك Meta موجود لكن utm_campaign لا يطابق حملة متزامنة</td></tr>
                        <tr><td className="ad-strong" data-label="المؤشر">عملاء جدد منسوبون</td><td className="ad-num" data-label="Meta المعلن">—</td><td className="ad-num" data-label="SNAKE — طلبات منسوبة">{finance.marketing.acquiredCustomers} من {finance.marketing.newCustomers}</td><td data-label="ملاحظة">الإجمالي الكلي من SNAKE</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="ad-grid ad-grid--stats">
                <Stat label="إجمالي الإنفاق الإعلاني (SNAKE)" value={money(finance.marketing.adSpend, 'EGP')} sub={`Meta ${money(finance.marketing.metaSpend, 'EGP')} · يدوي ${money(finance.marketing.manualAdSpend, 'EGP')} · تسويق ${money(finance.marketing.marketingExpenses, 'EGP')}`} />
                <Stat label="ROAS (SNAKE)" value={ratio(finance.marketing.roas)} sub="الإيراد المنسوب ÷ إجمالي الإنفاق الإعلاني EGP" tone="green" />
                <Stat label="CPA / CAC" value={money(finance.marketing.cpa, 'EGP')} sub={`CAC ${money(finance.marketing.cac, 'EGP')}`} />
                <Stat label="ROAS التعادل العام" value={ratio(finance.marketing.breakEvenRoas)} sub={`صافي الربح للفترة ${money(finance.pnl.netProfit, 'EGP')}`} />
              </div>
            </>
          )}

          {meta.account && (
            <>
              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head"><div><h2>أداء الحملات (Meta)</h2><p>الإنفاق والقيمة بعملة الحساب {currency}. الحملات التي لم تُزامَن ضمن الفترة تظهر بأصفار — نفّذ مزامنة للفترة.</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  {meta.campaigns.length === 0 ? <div className="ad-empty">لا توجد حملات متزامنة بعد. اضغط «مزامنة» لجلب البيانات.</div> : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>الحملة</th><th>الحالة</th><th>الإنفاق</th><th>قيمة الشراء</th><th>ROAS</th><th>ظهورات</th><th>نقرات</th><th>CTR</th><th>مشتريات</th><th>طلبات SNAKE</th><th>إيراد SNAKE</th><th>مُحصّل</th></tr></thead>
                        <tbody>
                          {meta.campaigns.map((c) => (
                            <tr key={c.id}>
                              <td className="ad-strong" data-label="الحملة">{c.name}<div className="ad-muted" style={{ fontSize: 11 }}>{c.id}{c.objective ? ` · ${c.objective}` : ''}</div></td>
                              <td data-label="الحالة">{c.status || '—'}</td>
                              <td className="ad-num" data-label="الإنفاق">{money(c.spend, c.currency || currency)}</td>
                              <td className="ad-num" data-label="قيمة الشراء">{money(c.purchaseValue, c.currency || currency)}</td>
                              <td className="ad-num" data-label="ROAS">{ratio(c.metaRoas)}</td>
                              <td className="ad-num" data-label="ظهورات">{numText(c.impressions)}</td>
                              <td className="ad-num" data-label="نقرات">{numText(c.clicks)} <span className="ad-muted">({numText(c.linkClicks)} رابط)</span></td>
                              <td className="ad-num" data-label="CTR">{ratio(c.ctr)}%</td>
                              <td className="ad-num" data-label="مشتريات">{numText(c.purchases)}</td>
                              <td className="ad-num" data-label="طلبات SNAKE">{numText(c.trackedOrders)}</td>
                              <td className="ad-num" data-label="إيراد SNAKE">{money(c.trackedRevenue, 'EGP')}</td>
                              <td className="ad-num" data-label="مُحصّل">{money(c.collectedRevenue, 'EGP')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head"><div><h2>المجموعات الإعلانية (Ad Sets)</h2><p>أعلى {Math.min(meta.adsets.length, 25)} مجموعة حسب الإنفاق.</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  {meta.adsets.length === 0 ? <div className="ad-empty">لا توجد مجموعات إعلانية متزامنة.</div> : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>المجموعة</th><th>الحالة</th><th>الميزانية اليومية</th><th>الإنفاق</th><th>قيمة الشراء</th><th>ROAS</th><th>ظهورات</th><th>نقرات رابط</th><th>مشتريات</th></tr></thead>
                        <tbody>
                          {meta.adsets.slice(0, 25).map((a) => (
                            <tr key={a.id}>
                              <td className="ad-strong" data-label="المجموعة">{a.name}<div className="ad-muted" style={{ fontSize: 11 }}>{a.id}</div></td>
                              <td data-label="الحالة">{a.status || '—'}</td>
                              <td className="ad-num" data-label="الميزانية اليومية">{a.dailyBudget ? money(a.dailyBudget, a.currency || currency) : '—'}</td>
                              <td className="ad-num" data-label="الإنفاق">{money(a.spend, a.currency || currency)}</td>
                              <td className="ad-num" data-label="قيمة الشراء">{money(a.purchaseValue, a.currency || currency)}</td>
                              <td className="ad-num" data-label="ROAS">{ratio(a.metaRoas)}</td>
                              <td className="ad-num" data-label="ظهورات">{numText(a.impressions)}</td>
                              <td className="ad-num" data-label="نقرات رابط">{numText(a.linkClicks)}</td>
                              <td className="ad-num" data-label="مشتريات">{numText(a.purchases)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <div className="ad-card" style={{ marginBottom: 14 }}>
                <div className="ad-card-head"><div><h2>الإعلانات (Ads)</h2><p>أعلى {Math.min(meta.ads.length, 25)} إعلان حسب الإنفاق.</p></div></div>
                <div className="ad-card-body ad-card-body--flush">
                  {meta.ads.length === 0 ? <div className="ad-empty">لا توجد إعلانات متزامنة.</div> : (
                    <div className="ad-table-wrap">
                      <table className="ad-table ad-table--cards">
                        <thead><tr><th>الإعلان</th><th>الحالة</th><th>الإنفاق</th><th>قيمة الشراء</th><th>ROAS</th><th>ظهورات</th><th>نقرات رابط</th><th>مشتريات</th></tr></thead>
                        <tbody>
                          {meta.ads.slice(0, 25).map((a) => (
                            <tr key={a.id}>
                              <td className="ad-strong" data-label="الإعلان">{a.name}<div className="ad-muted" style={{ fontSize: 11 }}>{a.id}</div></td>
                              <td data-label="الحالة">{a.status || '—'}</td>
                              <td className="ad-num" data-label="الإنفاق">{money(a.spend, a.currency || currency)}</td>
                              <td className="ad-num" data-label="قيمة الشراء">{money(a.purchaseValue, a.currency || currency)}</td>
                              <td className="ad-num" data-label="ROAS">{ratio(a.metaRoas)}</td>
                              <td className="ad-num" data-label="ظهورات">{numText(a.impressions)}</td>
                              <td className="ad-num" data-label="نقرات رابط">{numText(a.linkClicks)}</td>
                              <td className="ad-num" data-label="مشتريات">{numText(a.purchases)}</td>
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

          <div className="ad-grid ad-grid--2">
            <div className="ad-card">
              <div className="ad-card-head"><div><h2>أحداث Conversions API (Purchase)</h2><p>event_id ثابت purchase_&lt;orderId&gt; لمنع التكرار بين المتصفح والخادم. لا يُعاد الإرسال عند تغيير حالة الطلب.</p></div></div>
              <div className="ad-card-body ad-card-body--flush">
                {meta.conversionEvents.length === 0 ? <div className="ad-empty">لم تُسجّل أحداث CAPI بعد.</div> : (
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>event_id</th><th>الحالة</th><th>المحاولات</th><th>آخر خطأ</th><th>أُرسل</th></tr></thead>
                      <tbody>
                        {meta.conversionEvents.map((ev) => (
                          <tr key={ev.id}>
                            <td className="ad-num" style={{ textAlign: 'right', fontSize: 11 }} data-label="event_id">{ev.eventId}</td>
                            <td data-label="الحالة">{ev.status === 'SENT' ? 'مُرسل' : ev.status === 'FAILED' ? 'فشل' : 'قيد الإرسال'}</td>
                            <td className="ad-num" data-label="المحاولات">{ev.attempts}</td>
                            <td style={{ maxWidth: 240, fontSize: 11 }} data-label="آخر خطأ">{ev.lastError || '—'}</td>
                            <td data-label="أُرسل">{dateTime(ev.sentAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="ad-card">
              <div className="ad-card-head"><div><h2>عمليات المزامنة الأخيرة</h2><p>تُحفظ نتيجة كل محاولة؛ «آخر نجاح» يظهر أعلاه ولا تُستبدل البيانات التاريخية عند الفشل.</p></div></div>
              <div className="ad-card-body ad-card-body--flush">
                {meta.syncRuns.length === 0 ? <div className="ad-empty">لم تُنفّذ مزامنة بعد.</div> : (
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>البدء</th><th>النوع</th><th>الحالة</th><th>الفترة</th><th>الصفوف</th><th>الخطأ</th></tr></thead>
                      <tbody>
                        {meta.syncRuns.map((run) => (
                          <tr key={run.id}>
                            <td data-label="البدء">{dateTime(run.startedAt)}</td>
                            <td data-label="النوع">{run.trigger}</td>
                            <td style={{ color: run.status === 'SUCCESS' ? '#2f6f4e' : run.status === 'FAILED' ? '#c53030' : undefined }} data-label="الحالة">{run.status}</td>
                            <td className="ad-num" style={{ textAlign: 'right' }} data-label="الفترة">{run.dateFrom} → {run.dateTo}</td>
                            <td className="ad-num" data-label="الصفوف">{run.rowsSynced}</td>
                            <td style={{ maxWidth: 220, fontSize: 11 }} data-label="الخطأ">{run.error || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          <p className="ad-muted" style={{ fontSize: 12 }}>
            المزامنة المجدولة تعمل عبر Vercel Cron على <code>/api/cron/meta-sync</code> كل 6 ساعات بمفتاح <code>CRON_SECRET</code>،
            وتعيد أيضًا محاولة أحداث CAPI الفاشلة (حتى 5 محاولات لكل حدث). راجع docs/FINANCE_META_SETUP.md لإعداد التطبيق وOAuth وبيانات الاختبار.
          </p>
        </>
      )}
    </div>
  );
}
