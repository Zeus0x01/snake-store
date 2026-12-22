'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, egp } from '@/components/admin/AdminUI';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from '@/lib/admin-format';

type Analytics = {
  rangeDays: number;
  summary: {
    totalOrders: number;
    activeOrders: number;
    grossRevenue: number;
    collectedRevenue: number;
    pendingRevenue: number;
    aov: number;
    cancelledCount: number;
    returnedCount: number;
    refundedCount: number;
    cancellationRate: number;
    returnRate: number;
    avgFulfillmentHours: number | null;
    avgPendingAgeHours: number | null;
  };
  salesByDay: { date: string; orders: number; revenue: number; collected: number }[];
  productsRanked: { productId: string; name: string; qty: number; revenue: number }[];
  salesBySize: { size: string; qty: number }[];
  byPaymentMethod: { method: string; orders: number; revenue: number }[];
  byStatus: { status: string; count: number }[];
  customers: { total: number; returning: number; repeatRate: number; cltv: number };
};

export default function AnalyticsClient() {
  const toast = useAdminToast();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (d: number) => {
    setLoading(true);
    const res = await adminFetch<{ analytics?: Analytics }>(`/api/admin/analytics?days=${d}`);
    if (res.ok && res.data.analytics) setData(res.data.analytics);
    else toast(res.data.error || 'تعذّر تحميل التحليلات', true);
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(days); }, [days, load]);

  function exportCsv() {
    if (!data) return;
    const lines = ['Date,Orders,Gross Revenue,Collected Revenue', ...data.salesByDay.map((d) => `${d.date},${d.orders},${d.revenue},${d.collected}`)];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snake-analytics-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxCollected = data ? Math.max(1, ...data.salesByDay.map((d) => Math.max(d.collected, d.revenue))) : 1;
  const sizesTotal = data ? Math.max(1, data.salesBySize.reduce((s, x) => s + x.qty, 0)) : 1;

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>التحليلات والتقارير</h1>
          <p>مؤشرات حقيقية من قاعدة البيانات. «الإيرادات المحصلة» تعني الطلبات المدفوعة فقط، ولا تشمل أي مبالغ قيد التحصيل.</p>
        </div>
        <div className="ad-actions">
          <select className="ad-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>آخر 7 أيام</option>
            <option value={30}>آخر 30 يومًا</option>
            <option value={90}>آخر 90 يومًا</option>
            <option value={180}>آخر 180 يومًا</option>
          </select>
          <button type="button" className="ad-btn" onClick={() => void load(days)} disabled={loading}>⟳ تحديث</button>
          <button type="button" className="ad-btn" onClick={exportCsv} disabled={!data}>↓ تصدير المبيعات اليومية CSV</button>
        </div>
      </div>

      {loading && !data ? (
        <div className="ad-card"><div className="ad-empty">جاري تحميل التحليلات…</div></div>
      ) : !data ? (
        <div className="ad-card"><div className="ad-empty">لا توجد بيانات.</div></div>
      ) : (
        <>
          <div className="ad-grid ad-grid--stats">
            <div className="ad-stat ad-stat--green">
              <span className="ad-stat-label">الإيرادات المحصلة</span>
              <span className="ad-stat-value">{egp(data.summary.collectedRevenue)}</span>
              <span className="ad-stat-sub">طلبات مدفوعة فقط خلال {days} يوم</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">إجمالي قيمة الطلبات</span>
              <span className="ad-stat-value">{egp(data.summary.grossRevenue)}</span>
              <span className="ad-stat-sub">بدون الطلبات الملغاة</span>
            </div>
            <div className="ad-stat ad-stat--amber">
              <span className="ad-stat-label">قيد التحصيل</span>
              <span className="ad-stat-value">{egp(data.summary.pendingRevenue)}</span>
              <span className="ad-stat-sub">غير محصلة بعد — لا تُحتسب كإيراد</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">متوسط قيمة الطلب</span>
              <span className="ad-stat-value">{egp(data.summary.aov)}</span>
              <span className="ad-stat-sub">{data.summary.activeOrders} طلب نشط من {data.summary.totalOrders}</span>
            </div>
          </div>

          <div className="ad-grid ad-grid--stats">
            <div className="ad-stat">
              <span className="ad-stat-label">نسبة الإلغاء</span>
              <span className="ad-stat-value">{data.summary.cancellationRate}%</span>
              <span className="ad-stat-sub">{data.summary.cancelledCount} طلب ملغي</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">نسبة المرتجعات</span>
              <span className="ad-stat-value">{data.summary.returnRate}%</span>
              <span className="ad-stat-sub">{data.summary.returnedCount} مرتجع · {data.summary.refundedCount} مسترد</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">متوسط زمن التجهيز حتى الشحن</span>
              <span className="ad-stat-value">{data.summary.avgFulfillmentHours != null ? `${data.summary.avgFulfillmentHours} h` : '—'}</span>
              <span className="ad-stat-sub">من إنشاء الطلب حتى أول حالة «تم الشحن»</span>
            </div>
            <div className="ad-stat">
              <span className="ad-stat-label">متوسط عمر الطلبات المعلّقة</span>
              <span className="ad-stat-value">{data.summary.avgPendingAgeHours != null ? `${data.summary.avgPendingAgeHours} h` : '—'}</span>
              <span className="ad-stat-sub">الطلبات بانتظار الدفع أو التجهيز</span>
            </div>
          </div>

          <div className="ad-card" style={{ marginBottom: 14 }}>
            <div className="ad-card-head">
              <div><h2>المبيعات اليومية</h2><p>العمود الفاتح = إجمالي قيمة الطلبات، والداكن = المحصّل فعليًا</p></div>
            </div>
            <div className="ad-card-body">
              {data.salesByDay.length === 0 ? (
                <div className="ad-empty">لا توجد طلبات في هذه الفترة.</div>
              ) : (
                <div className="ad-bar-chart">
                  {data.salesByDay.map((d) => (
                    <div className="ad-bar-col" key={d.date} title={`${d.date} — طلبات: ${d.orders} — إجمالي: ${egp(d.revenue)} — محصّل: ${egp(d.collected)}`}>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: '100%', width: '100%' }}>
                        <div style={{ flex: 1, height: `${Math.max(2, (d.revenue / maxCollected) * 100)}%`, background: '#d7d1c4', borderRadius: '4px 4px 0 0' }} />
                        <div className="ad-bar" style={{ flex: 1, height: `${Math.max(2, (d.collected / maxCollected) * 100)}%` }} />
                      </div>
                      <span className="ad-bar-label">{d.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="ad-grid ad-grid--2">
            <div className="ad-card">
              <div className="ad-card-head"><div><h2>المنتجات الأكثر مبيعًا</h2><p>حسب القطع خلال الفترة</p></div></div>
              <div className="ad-card-body ad-card-body--flush">
                {data.productsRanked.length === 0 ? <div className="ad-empty">لا توجد مبيعات في الفترة.</div> : (
                  <div className="ad-table-wrap">
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>#</th><th>المنتج</th><th>القطع</th><th>القيمة</th></tr></thead>
                      <tbody>
                        {data.productsRanked.slice(0, 12).map((p, i) => (
                          <tr key={p.productId}>
                            <td className="ad-muted" data-label="#">{i + 1}</td>
                            <td className="ad-strong" data-label="المنتج">{p.name}</td>
                            <td className="ad-num" data-label="القطع">{p.qty}</td>
                            <td className="ad-num" data-label="القيمة">{egp(p.revenue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="ad-stack">
              <div className="ad-card">
                <div className="ad-card-head"><h2>المقاسات الأكثر طلبًا</h2></div>
                <div className="ad-card-body">
                  {data.salesBySize.length === 0 ? <div className="ad-muted">لا توجد بيانات.</div> : data.salesBySize.map((s) => (
                    <div key={s.size} style={{ marginBottom: 10 }}>
                      <div className="ad-row ad-row--between" style={{ fontSize: 12.5, marginBottom: 4 }}><b>{s.size}</b><span>{s.qty} قطعة ({Math.round((s.qty / sizesTotal) * 100)}%)</span></div>
                      <div className="ad-progress"><span style={{ width: `${(s.qty / sizesTotal) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="ad-card">
                <div className="ad-card-head"><h2>طرق الدفع</h2></div>
                <div className="ad-card-body ad-card-body--flush">
                  {data.byPaymentMethod.length === 0 ? <div className="ad-empty">لا توجد بيانات.</div> : (
                    <table className="ad-table ad-table--cards">
                      <thead><tr><th>الطريقة</th><th>الطلبات</th><th>القيمة</th></tr></thead>
                      <tbody>
                        {data.byPaymentMethod.map((p) => (
                          <tr key={p.method}><td className="ad-strong" data-label="الطريقة">{PAYMENT_METHOD_LABELS[p.method] || p.method}</td><td className="ad-num" data-label="الطلبات">{p.orders}</td><td className="ad-num" data-label="القيمة">{egp(p.revenue)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="ad-grid ad-grid--2" style={{ marginTop: 14 }}>
            <div className="ad-card">
              <div className="ad-card-head"><h2>توزيع حالات الطلبات</h2></div>
              <div className="ad-card-body ad-card-body--flush">
                {data.byStatus.length === 0 ? <div className="ad-empty">لا توجد بيانات.</div> : (
                  <table className="ad-table ad-table--cards">
                    <thead><tr><th>الحالة</th><th>عدد الطلبات</th></tr></thead>
                    <tbody>
                      {data.byStatus.sort((a, b) => b.count - a.count).map((s) => (
                        <tr key={s.status}><td data-label="الحالة">{ORDER_STATUS_LABELS[s.status] || s.status}</td><td className="ad-num ad-strong" data-label="عدد الطلبات">{s.count}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            <div className="ad-card">
              <div className="ad-card-head"><h2>العملاء خلال الفترة</h2></div>
              <div className="ad-card-body">
                <div className="ad-grid ad-grid--3">
                  <div><div className="ad-stat-label">عملاء الطلبوا</div><div className="ad-stat-value">{data.customers.total}</div></div>
                  <div><div className="ad-stat-label">عملاء متكررون</div><div className="ad-stat-value">{data.customers.returning}</div></div>
                  <div><div className="ad-stat-label">نسبة التكرار</div><div className="ad-stat-value">{data.customers.repeatRate}%</div></div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <div className="ad-stat-label">متوسط قيمة إنفاق العميل خلال الفترة</div>
                  <div className="ad-stat-value">{egp(data.customers.cltv)}</div>
                  <div className="ad-stat-sub">إجمالي قيمة الطلبات ÷ عدد العملاء الفريدين (بحسب رقم الهاتف)</div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
