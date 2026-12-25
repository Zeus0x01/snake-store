'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, fmtDateTime } from '@/components/admin/AdminUI';
import type { AdPlatformConnectionView } from '@/server/ad-platforms';

type FieldDef = { key: 'accessToken' | 'refreshToken' | 'developerToken' | 'clientId' | 'clientSecret'; label: string; hint?: string; required?: boolean };
type CatalogItem = {
  name: string;
  accountLabel: string;
  accountPlaceholder: string;
  fields: FieldDef[];
  note: string;
};
type Catalog = Record<string, CatalogItem>;
type FormState = {
  accountId: string;
  accountName: string;
  currency: string;
  accessToken: string;
  refreshToken: string;
  developerToken: string;
  clientId: string;
  clientSecret: string;
};

const EMPTY_FORM: FormState = {
  accountId: '',
  accountName: '',
  currency: 'EGP',
  accessToken: '',
  refreshToken: '',
  developerToken: '',
  clientId: '',
  clientSecret: '',
};

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  CONFIGURED: { label: 'متصل', cls: 'ad-badge--green' },
  ERROR: { label: 'خطأ في المزامنة', cls: 'ad-badge--red' },
  DISCONNECTED: { label: 'غير متصل', cls: 'ad-badge--muted' },
};

export default function AdsPlatformsClient({ canManage }: { canManage: boolean }) {
  const toast = useAdminToast();
  const [connections, setConnections] = useState<AdPlatformConnectionView[]>([]);
  const [catalog, setCatalog] = useState<Catalog>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ connections?: AdPlatformConnectionView[]; catalog?: Catalog }>('/api/admin/ads-platforms', { cache: 'no-store' });
    if (res.ok) {
      setConnections(res.data.connections || []);
      setCatalog(res.data.catalog || {});
    } else {
      toast(res.data.error || 'تعذّر تحميل منصات الإعلانات', true);
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  function openEdit(c: AdPlatformConnectionView) {
    setEditing(c.platform);
    setForm({
      ...EMPTY_FORM,
      accountId: c.accountId || '',
      accountName: c.accountName || '',
      currency: c.currency || 'EGP',
    });
  }

  async function runAction(platform: string, action: string, extra: Record<string, unknown> = {}) {
    setBusy(`${platform}:${action}`);
    const res = await adminFetch<{ error?: string; connection?: AdPlatformConnectionView; result?: { campaigns?: number; note?: string; rowsSynced?: number; rowsUpdated?: number; totalSpend?: string; from?: string; to?: string } }>(
      '/api/admin/ads-platforms',
      { method: 'POST', json: { action, platform, ...extra } },
    );
    if (!res.ok) {
      setBusy('');
      toast(res.data.error || 'تعذّر تنفيذ الإجراء', true);
      return;
    }
    if (action === 'save') {
      setEditing(null);
      setForm(EMPTY_FORM);
      toast('تم حفظ اتصال منصة الإعلانات');
    } else if (action === 'sync') {
      const r = res.data.result;
      toast(`تمت المزامنة: ${r?.rowsSynced ?? 0} صف جديد · ${r?.rowsUpdated ?? 0} محدّث · إجمالي ${r?.totalSpend ?? '0'} EGP`);
    } else if (action === 'test') {
      toast(res.data.result?.note || 'الاتصال يعمل');
    } else if (action === 'delete') {
      setEditing(null);
      toast('تم فصل المنصة الإعلانية');
    }
    await load();
    setBusy('');
  }

  async function disconnect(c: AdPlatformConnectionView) {
    if (!window.confirm(`فصل حساب ${c.name}؟ لن تُحذف سجلات الإنفاق التاريخية.`)) return;
    await runAction(c.platform, 'delete');
  }

  return (
    <div className="ad-card" style={{ marginBottom: 14 }} data-ad-platforms>
      <div className="ad-card-head">
        <div>
          <h2>منصات الإعلانات المباشرة</h2>
          <p>اربط Google Ads وTikTok Ads وSnapchat Ads مباشرة بدون خدمات وسيطة. الإنفاق يُزامن تلقائيًا إلى المالية، والإيراد الفعلي يُحسب من طلبات SNAKE عبر UTM/fbclid.</p>
        </div>
        <span className="ad-badge ad-badge--dark">اتصال مباشر</span>
      </div>
      <div className="ad-card-body">
        {loading ? (
          <div className="ad-empty">جاري تحميل منصات الإعلانات…</div>
        ) : (
          <div className="ad-grid ad-grid--3" style={{ alignItems: 'start' }}>
            {connections.map((c) => {
              const def = catalog[c.platform];
              const status = STATUS_LABEL[c.status] || STATUS_LABEL.DISCONNECTED;
              const isEditing = editing === c.platform;
              return (
                <div key={c.platform} className="ad-card" style={{ margin: 0, boxShadow: 'none' }}>
                  <div className="ad-card-head" style={{ alignItems: 'flex-start', padding: '12px 14px' }}>
                    <div>
                      <h3>{c.name}</h3>
                      <p>{c.accountName || c.accountId || def?.note || 'لم يتم الربط بعد'}</p>
                    </div>
                    <span className={`ad-badge ${status.cls}`}>{status.label}</span>
                  </div>
                  <div className="ad-card-body" style={{ padding: 14 }}>
                    {!isEditing ? (
                      <div className="ad-stack" style={{ gap: 10 }}>
                        <dl className="ad-kv" style={{ fontSize: 12 }}>
                          <dt>معرّف الحساب</dt>
                          <dd className="ad-input-ltr" style={{ textAlign: 'right' }}>{c.accountId || '—'}</dd>
                          <dt>العملة</dt>
                          <dd>{c.currency || 'EGP'}</dd>
                          <dt>آخر مزامنة</dt>
                          <dd>{c.lastSyncAt ? fmtDateTime(c.lastSyncAt) : '—'}</dd>
                          <dt>آخر نجاح</dt>
                          <dd>{c.lastSuccessAt ? fmtDateTime(c.lastSuccessAt) : '—'}</dd>
                        </dl>
                        {c.lastError && <div className="ad-alert ad-alert--err" style={{ fontSize: 11.5 }}>{c.lastError}</div>}
                        <div className="ad-row" style={{ gap: 6 }}>
                          {canManage && (
                            <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" onClick={() => openEdit(c)}>
                              {c.accountId ? 'تعديل البيانات' : 'ربط الحساب'}
                            </button>
                          )}
                          {c.accountId && (
                            <>
                              <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => void runAction(c.platform, 'sync')}>
                                {busy === `${c.platform}:sync` ? 'جاري المزامنة…' : '⟳ مزامنة 30 يوم'}
                              </button>
                              <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => void runAction(c.platform, 'test')}>
                                {busy === `${c.platform}:test` ? 'جاري الاختبار…' : 'اختبار الاتصال'}
                              </button>
                              <button type="button" className="ad-btn ad-btn--sm ad-btn--red" disabled={Boolean(busy)} onClick={() => void disconnect(c)}>فصل</button>
                            </>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="ad-stack" style={{ gap: 10 }}>
                        <label className="ad-field">
                          <span>{def?.accountLabel || 'معرّف الحساب'}</span>
                          <input className="ad-input ad-input-ltr" value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })} placeholder={def?.accountPlaceholder || ''} />
                        </label>
                        <div className="ad-form-grid">
                          <label className="ad-field">
                            <span>اسم الحساب (اختياري)</span>
                            <input className="ad-input" value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} />
                          </label>
                          <label className="ad-field">
                            <span>العملة</span>
                            <input className="ad-input ad-input-ltr" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
                          </label>
                        </div>
                        {(def?.fields || []).map((f) => (
                          <label className="ad-field" key={f.key}>
                            <span>{f.label}{f.required ? ' *' : ''}</span>
                            <input
                              className="ad-input ad-input-ltr"
                              type="password"
                              autoComplete="new-password"
                              value={form[f.key]}
                              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                              placeholder={c.configured ? 'اتركه فارغًا للإبقاء على القيمة المحفوظة' : ''}
                            />
                            {f.hint && <small>{f.hint}</small>}
                          </label>
                        ))}
                        <div className="ad-row" style={{ gap: 6 }}>
                          <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" disabled={Boolean(busy)} onClick={() => void runAction(c.platform, 'save', { ...form })}>
                            {busy === `${c.platform}:save` ? 'جاري الحفظ…' : 'حفظ الاتصال'}
                          </button>
                          <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => { setEditing(null); setForm(EMPTY_FORM); }}>إلغاء</button>
                        </div>
                        {def?.note && <p className="ad-small ad-muted" style={{ margin: 0 }}>{def.note}</p>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
