'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, fmtDateTime } from '@/components/admin/AdminUI';
import type { IntegrationProviderView, IntegrationStatus } from '@/server/integrations';
import AdsPlatformsClient from '@/components/admin/AdsPlatformsClient';

const STATUS_META: Record<IntegrationStatus, { label: string; cls: string }> = {
  CONNECTED: { label: 'متصل', cls: 'ad-badge--green' },
  CONFIGURED: { label: 'مُهيَّأ', cls: 'ad-badge--blue' },
  NOT_CONFIGURED: { label: 'غير مُهيَّأ', cls: 'ad-badge--muted' },
  ERROR: { label: 'خطأ', cls: 'ad-badge--red' },
  DISCONNECTED: { label: 'غير متصل', cls: 'ad-badge--amber' },
};

const CATEGORY_LABELS: Record<string, string> = {
  ads: 'إعلانات',
  pixel: 'بكسل التتبع',
  capi: 'تحويلات',
  shipping: 'شحن',
  email: 'بريد',
  whatsapp: 'واتساب',
  analytics: 'تحليلات',
};

export default function IntegrationsClient({ canManage }: { canManage: boolean }) {
  const toast = useAdminToast();
  const [providers, setProviders] = useState<IntegrationProviderView[]>([]);
  const [checkedAt, setCheckedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ providers?: IntegrationProviderView[]; checkedAt?: string }>('/api/admin/integrations', { cache: 'no-store' });
    if (res.ok) {
      setProviders(res.data.providers || []);
      setCheckedAt(res.data.checkedAt || '');
    } else {
      toast(res.data.error || 'تعذّر تحميل حالة التكاملات', true);
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(providerId: string, action: string) {
    if (action === 'meta:disconnect' && !window.confirm('فصل ربط Meta وحذف رمز الوصول المخزن؟')) return;
    setBusy(`${providerId}:${action}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/integrations', {
      method: 'POST',
      json: { providerId, action },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تنفيذ الإجراء', true);
      return;
    }
    await load();
    toast('تم تنفيذ الإجراء');
  }

  return (
    <div data-integrations>
      <div className="ad-page-head">
        <div>
          <p className="ad-kicker">CONTROL / 05 — INTEGRATIONS</p>
          <h1>التكاملات</h1>
          <p>حالة كل التكاملات الحقيقية: Meta Ads، البكسل، Conversions API، الشحن، البريد، واتساب، والتحليلات. «مُهيَّأ» تعني إعداد فقط وليس اتصالًا حيًا.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ فحص الحالة</button>
        </div>
      </div>

      {loading ? (
        <div className="ad-card"><div className="ad-empty">جاري فحص التكاملات…</div></div>
      ) : providers.length === 0 ? (
        <div className="ad-card"><div className="ad-empty"><b>لا توجد تكاملات</b></div></div>
      ) : (
        <>
          <div className="ad-stats">
            <div className="ad-stat">
              <span className="ad-stat-label">متصل</span>
              <span className="ad-stat-value">{providers.filter((p) => p.status === 'CONNECTED').length}</span>
              <span className="ad-stat-sub">اتصال حي مؤكد</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">مُهيَّأ</span>
              <span className="ad-stat-value">{providers.filter((p) => p.status === 'CONFIGURED').length}</span>
              <span className="ad-stat-sub">إعداد فقط</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">يحتاج إعداد</span>
              <span className="ad-stat-value">{providers.filter((p) => ['NOT_CONFIGURED', 'DISCONNECTED', 'ERROR'].includes(p.status)).length}</span>
              <span className="ad-stat-sub">غير مُهيَّأ / خطأ</span>
            </div>
          </div>
          <p className="ad-small ad-muted" style={{ marginBottom: 10 }}>آخر فحص: {checkedAt ? fmtDateTime(checkedAt) : '—'}</p>

          <div id="ads-platforms">
            <AdsPlatformsClient canManage={canManage} />
          </div>

          <div className="ad-stack" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
            {providers.map((p) => {
              const meta = STATUS_META[p.status] || STATUS_META.NOT_CONFIGURED;
              return (
                <div key={p.id} className="ad-card" data-integration={p.id} style={{ marginBottom: 0 }}>
                  <div className="ad-card-head" style={{ alignItems: 'flex-start' }}>
                    <div>
                      <span className="ad-small ad-muted" style={{ letterSpacing: '0.12em', textTransform: 'uppercase' }}>{CATEGORY_LABELS[p.category] || p.category}</span>
                      <h2 style={{ marginTop: 2 }}>{p.name}</h2>
                    </div>
                    <span className={`ad-badge ${meta.cls}`}>{meta.label}</span>
                  </div>
                  <div className="ad-card-body ad-stack">
                    <dl className="ad-kv" style={{ fontSize: 12 }}>
                      <dt>متصل</dt><dd>{p.connected ? 'نعم' : 'لا'}</dd>
                      <dt>مُهيَّأ</dt><dd>{p.configured ? 'نعم' : 'لا'}</dd>
                      <dt>آخر نجاح</dt><dd>{p.lastSuccessAt ? fmtDateTime(p.lastSuccessAt) : '—'}</dd>
                      {p.lastError && (<><dt>آخر خطأ</dt><dd style={{ color: 'var(--ad-red)' }}>{p.lastError}</dd></>)}
                    </dl>
                    {Object.keys(p.details || {}).length > 0 && (
                      <details>
                        <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--ad-muted)' }}>تفاصيل الإعداد</summary>
                        <pre className="ad-json" style={{ marginTop: 6, fontSize: 11 }}>{JSON.stringify(p.details, null, 2)}</pre>
                      </details>
                    )}
                    {p.note && <p className="ad-small ad-muted" style={{ margin: 0 }}>{p.note}</p>}
                    <div className="ad-row">
                      {(p.actions || []).map((a) =>
                        a.endpoint ? (
                          <button
                            key={a.id}
                            type="button"
                            className="ad-btn ad-btn--sm ad-btn--red"
                            disabled={!canManage || busy === `${p.id}:${a.id}`}
                            onClick={() => void runAction(p.id, a.id)}
                          >
                            {busy === `${p.id}:${a.id}` ? '…' : a.label}
                          </button>
                        ) : (
                          <a key={a.id} className="ad-btn ad-btn--sm" href={a.href || '#'}>{a.label} ↗</a>
                        ),
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
