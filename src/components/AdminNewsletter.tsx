'use client';

import { useMemo, useState } from 'react';
import type { AdminSubscriber } from '@/lib/admin-types';
import { formatDateOnly } from '@/lib/admin-labels';
import { downloadCsv, exportDateStamp } from '@/lib/csv';

export default function AdminNewsletter({
  subscribers,
  onFlash,
}: {
  subscribers: AdminSubscriber[];
  onFlash: (message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? subscribers.filter((s) => s.email.toLowerCase().includes(q)) : subscribers;
  }, [query, subscribers]);

  function exportCsv() {
    const rows: (string | number)[][] = [
      ['Email', 'Subscribed At'],
      ...filtered.map((s) => [s.email, formatDateOnly(s.createdAt)]),
    ];
    downloadCsv(`snake-newsletter-${exportDateStamp()}.csv`, rows);
    onFlash(`تم تصدير ${filtered.length} مشترك`);
  }

  return (
    <section className="ap-newsletter">
      <div className="ap-banner">
        قائمة المشتركين في النشرة البريدية من الموقع. أرسل لهم العروض والإصدارات الجديدة عند الإطلاق.
      </div>
      <div className="ap-toolbar">
        <div className="ap-toolbar-group ap-toolbar-search">
          <label htmlFor="ap-newsletter-search" className="ap-sr-only">
            بحث في المشتركين
          </label>
          <input
            id="ap-newsletter-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث بالبريد الإلكتروني..."
          />
        </div>
        <div className="ap-toolbar-actions">
          <button type="button" className="st-btn st-btn--sm ap-export-newsletter" onClick={exportCsv}>
            تصدير CSV
          </button>
        </div>
      </div>

      <div className="ap-result-count">
        عرض <b>{filtered.length}</b> من أصل <b>{subscribers.length}</b> مشترك
      </div>

      {filtered.length === 0 ? (
        <div className="st-empty">
          {subscribers.length === 0 ? 'لا يوجد مشتركون في النشرة حتى الآن.' : 'لا يوجد مشتركون مطابقون للبحث.'}
        </div>
      ) : (
        <div className="st-table-wrap">
          <table className="st-table ap-newsletter-table">
            <thead>
              <tr>
                <th>EMAIL</th>
                <th>SUBSCRIBED AT</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className="ap-subscriber-row">
                  <td dir="ltr" data-label="EMAIL">
                    {s.email}
                  </td>
                  <td className="st-muted" dir="ltr" data-label="SUBSCRIBED AT">
                    {formatDateOnly(s.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
