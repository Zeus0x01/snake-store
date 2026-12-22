'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, useAdminToast, useDebounced, fmtDateTime } from '@/components/admin/AdminUI';

type Sub = { id: string; email: string; createdAt: string };

export default function NewsletterClient({ canEdit }: { canEdit: boolean }) {
  const toast = useAdminToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ subscribers?: Sub[] }>(`/api/admin/newsletter${dq.trim() ? `?q=${encodeURIComponent(dq.trim())}` : ''}`);
    if (res.ok) setSubs(res.data.subscribers || []);
    else toast(res.data.error || 'تعذّر تحميل المشتركين', true);
    setLoading(false);
  }, [dq, toast]);

  useEffect(() => { void load(); }, [load]);

  async function remove(s: Sub) {
    if (!window.confirm(`إزالة ${s.email} من قائمة النشرة البريدية؟`)) return;
    const res = await adminFetch(`/api/admin/newsletter?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'تعذّر الحذف', true);
    toast('تمت إزالة المشترك');
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>النشرة البريدية</h1>
          <p>قائمة المشتركين الذين سجّلوا بريدهم من الموقع. التصدير بصيغة CSV جاهز للاستيراد في أي أداة تسويق.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
          <a className="ad-btn" href={`/api/admin/newsletter?format=csv${dq.trim() ? `&q=${encodeURIComponent(dq.trim())}` : ''}`}>↓ تصدير CSV</a>
        </div>
      </div>

      <div className="ad-filters">
        <input className="ad-input ad-search" placeholder="بحث بالبريد الإلكتروني…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="ad-card">
        <div className="ad-card-head">
          <div><h2>المشتركون</h2><p>{subs.length} مشترك</p></div>
        </div>
        <div className="ad-card-body ad-card-body--flush">
          {loading ? (
            <div className="ad-empty">جاري التحميل…</div>
          ) : subs.length === 0 ? (
            <div className="ad-empty"><b>لا يوجد مشتركون</b>سيظهر هنا كل من يسجّل بريده في المتجر.</div>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table ad-table--cards">
                <thead><tr><th>#</th><th>البريد الإلكتروني</th><th>تاريخ الاشتراك</th>{canEdit && <th></th>}</tr></thead>
                <tbody>
                  {subs.map((s, i) => (
                    <tr key={s.id}>
                      <td className="ad-muted" data-label="#">{i + 1}</td>
                      <td className="ad-input-ltr ad-strong" data-label="البريد الإلكتروني">{s.email}</td>
                      <td className="ad-muted" data-label="تاريخ الاشتراك">{fmtDateTime(s.createdAt)}</td>
                      {canEdit && <td data-label=""><button type="button" className="ad-btn ad-btn--red ad-btn--sm" onClick={() => remove(s)}>إزالة</button></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
