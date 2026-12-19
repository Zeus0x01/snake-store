'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminFetch, useAdminToast, Modal, fmtDateTime } from '@/components/admin/AdminUI';

type InvSize = { size: string; stock: number; sku: string | null; active: boolean; priceOverride: number | null; image: string | null };
type InvProduct = { id: string; name: string; sku: string | null; lowStockLimit: number | null; sizes: InvSize[] };
type Movement = {
  id: string;
  productId: string;
  productName: string;
  size: string | null;
  delta: number;
  previousQty: number;
  newQty: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  adminName: string;
  createdAt: string;
};

const REASON_LABELS: Record<string, string> = {
  ORDER_CREATED: 'خصم لطلب جديد',
  ORDER_CANCELLED: 'إرجاع بعد إلغاء طلب',
  RETURN_RESTOCK: 'إرجاع بعد مرتجع',
  MANUAL_CORRECTION: 'تصحيح يدوي',
  RESTOCK: 'توريد / استلام مخزون',
  STOCKTAKE: 'جرد المخزون',
  DAMAGED: 'تالف / مفقود',
  OPENING_BALANCE: 'رصيد افتتاحي',
  PRODUCT_EDITOR: 'تعديل من محرر المنتج',
};

const ADJUST_REASONS = [
  { value: 'RESTOCK', label: 'توريد / استلام مخزون جديد' },
  { value: 'MANUAL_CORRECTION', label: 'تصحيح يدوي' },
  { value: 'STOCKTAKE', label: 'جرد المخزون' },
  { value: 'DAMAGED', label: 'تالف / مفقود' },
  { value: 'RETURN_RESTOCK', label: 'مرتجع سليم' },
];

type AdjustState = { productId: string; productName: string; size: string; current: number; lowStockLimit: number | null };

export default function InventoryClient({ canEdit }: { canEdit: boolean }) {
  const toast = useAdminToast();
  const [products, setProducts] = useState<InvProduct[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [q, setQ] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [adjust, setAdjust] = useState<AdjustState | null>(null);
  const [newStock, setNewStock] = useState('');
  const [reason, setReason] = useState('RESTOCK');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch<{ products?: InvProduct[]; movements?: Movement[]; lowStockCount?: number }>('/api/admin/inventory?limit=200');
    if (res.ok) {
      setProducts(res.data.products || []);
      setMovements(res.data.movements || []);
      setLowStockCount(res.data.lowStockCount || 0);
    } else {
      toast(res.data.error || 'تعذّر تحميل المخزون', true);
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const stats = useMemo(() => {
    let units = 0;
    let out = 0;
    let low = 0;
    for (const p of products) {
      for (const s of p.sizes) {
        if (!s.active) continue;
        units += s.stock;
        const threshold = p.lowStockLimit ?? 3;
        if (s.stock <= 0) out += 1;
        else if (s.stock <= threshold) low += 1;
      }
    }
    return { units, out, low };
  }, [products]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return products
      .map((p) => {
        const sizes = p.sizes.filter((s) => !onlyLow || s.stock <= (p.lowStockLimit ?? 3));
        return { ...p, sizes };
      })
      .filter((p) => p.sizes.length > 0)
      .filter((p) => !query || p.name.toLowerCase().includes(query) || (p.sku || '').toLowerCase().includes(query) || p.id.toLowerCase().includes(query));
  }, [products, q, onlyLow]);

  function openAdjust(p: InvProduct, s: InvSize) {
    setAdjust({ productId: p.id, productName: p.name, size: s.size, current: s.stock, lowStockLimit: p.lowStockLimit });
    setNewStock(String(s.stock));
    setReason(s.stock === 0 ? 'RESTOCK' : 'MANUAL_CORRECTION');
    setNote('');
  }

  async function saveAdjust() {
    if (!adjust) return;
    const n = Number(newStock);
    if (!Number.isFinite(n) || n < 0) {
      toast('قيمة المخزون يجب أن تكون 0 أو أكثر', true);
      return;
    }
    if (Math.floor(n) === adjust.current) {
      toast('المخزون لم يتغير', true);
      return;
    }
    setBusy(true);
    const res = await adminFetch('/api/admin/inventory', {
      method: 'PATCH',
      json: { productId: adjust.productId, size: adjust.size, newStock: Math.floor(n), reason, note },
    });
    setBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تعديل المخزون', true);
      return;
    }
    toast(`تم تحديث مخزون ${adjust.size} إلى ${Math.floor(n)} قطعة`);
    setAdjust(null);
    void load();
  }

  return (
    <div>
      <div className="ad-page-head">
        <div>
          <h1>المخزون</h1>
          <p>متابعة الكميات لكل مقاس، تعديل المخزون مع تسجيل كل حركة وسببها.</p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>⟳ تحديث</button>
        </div>
      </div>

      <div className="ad-grid ad-grid--stats">
        <div className="ad-stat">
          <span className="ad-stat-label">إجمالي القطع المتاحة</span>
          <span className="ad-stat-value">{stats.units}</span>
          <span className="ad-stat-sub">مجموع مخزون كل المقاسات النشطة</span>
        </div>
        <div className="ad-stat ad-stat--amber">
          <span className="ad-stat-label">مقاسات مخزونها منخفض</span>
          <span className="ad-stat-value">{stats.low}</span>
          <span className="ad-stat-sub">أعلى من 0 وحتى حد التنبيه</span>
        </div>
        <div className="ad-stat ad-stat--red">
          <span className="ad-stat-label">مقاسات نفدت</span>
          <span className="ad-stat-value">{stats.out}</span>
          <span className="ad-stat-sub">تحتاج توريد عاجل</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-label">حركات مسجلة</span>
          <span className="ad-stat-value">{movements.length}</span>
          <span className="ad-stat-sub">آخر 200 حركة مخزون</span>
        </div>
      </div>

      <div className="ad-tabs">
        <button type="button" className={`ad-tab${tab === 'stock' ? ' is-active' : ''}`} onClick={() => setTab('stock')}>المخزون الحالي</button>
        <button type="button" className={`ad-tab${tab === 'movements' ? ' is-active' : ''}`} onClick={() => setTab('movements')}>سجل حركات المخزون</button>
      </div>

      {tab === 'stock' && (
        <>
          <div className="ad-filters">
            <input className="ad-input ad-search" placeholder="بحث بالمنتج أو SKU…" value={q} onChange={(e) => setQ(e.target.value)} />
            <label className="ad-check">
              <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
              إظهار المنخفض والنافد فقط ({lowStockCount})
            </label>
          </div>
          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>المخزون حسب المنتج والمقاس</h2>
                <p>اضغط «تعديل» لتحديث الكمية مع تسجيل السبب</p>
              </div>
            </div>
            <div className="ad-card-body ad-card-body--flush">
              {loading ? (
                <div className="ad-empty">جاري تحميل المخزون…</div>
              ) : filtered.length === 0 ? (
                <div className="ad-empty"><b>لا توجد نتائج</b>جرّب مسح الفلاتر.</div>
              ) : (
                <div className="ad-table-wrap ad-table-wrap--cards">
                  <table className="ad-table ad-table--cards">
                    <thead>
                      <tr>
                        <th>المنتج</th>
                        <th>المقاس</th>
                        <th>SKU</th>
                        <th>المخزون</th>
                        <th>الحالة</th>
                        {canEdit && <th></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.flatMap((p) =>
                        p.sizes.map((s) => {
                          const threshold = p.lowStockLimit ?? 3;
                          const out = s.stock <= 0;
                          const low = !out && s.stock <= threshold;
                          return (
                            <tr key={`${p.id}-${s.size}`}>
                              <td data-label="المنتج">
                                <span className="ad-strong">{p.name}</span>
                                {!s.active && <span className="ad-badge ad-badge--muted" style={{ marginRight: 6 }}>غير مفعّل</span>}
                                <div className="ad-code">{p.sku || p.id}</div>
                              </td>
                              <td data-label="المقاس"><span className="ad-badge ad-badge--dark">{s.size}</span></td>
                              <td data-label="SKU" className="ad-input-ltr">{s.sku || '—'}</td>
                              <td data-label="المخزون" className="ad-num ad-strong">{s.stock}</td>
                              <td data-label="الحالة">
                                {!s.active ? (
                                  <span className="ad-badge ad-badge--muted">موقوف</span>
                                ) : out ? (
                                  <span className="ad-badge ad-badge--red">نفد المخزون</span>
                                ) : low ? (
                                  <span className="ad-badge ad-badge--amber">منخفض (حد {threshold})</span>
                                ) : (
                                  <span className="ad-badge ad-badge--green">متاح</span>
                                )}
                              </td>
                              {canEdit && (
                                <td data-label="">
                                  <button type="button" className="ad-btn ad-btn--sm" onClick={() => openAdjust(p, s)}>تعديل الكمية</button>
                                </td>
                              )}
                            </tr>
                          );
                        }),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {tab === 'movements' && (
        <div className="ad-card">
          <div className="ad-card-head">
            <div>
              <h2>سجل حركات المخزون</h2>
              <p>كل خصم أو إضافة أو تصحيح مسجل ولا يُحذف</p>
            </div>
          </div>
          <div className="ad-card-body ad-card-body--flush">
            {loading ? (
              <div className="ad-empty">جاري تحميل الحركات…</div>
            ) : movements.length === 0 ? (
              <div className="ad-empty"><b>لا توجد حركات بعد</b>ستظهر الحركات تلقائيًا عند الطلبات أو التعديلات اليدوية.</div>
            ) : (
              <div className="ad-table-wrap ad-table-wrap--cards">
                <table className="ad-table ad-table--cards">
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>المنتج</th>
                      <th>المقاس</th>
                      <th>التغيير</th>
                      <th>قبل → بعد</th>
                      <th>السبب</th>
                      <th>بواسطة</th>
                      <th>ملاحظة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td data-label="التاريخ" className="ad-muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(m.createdAt)}</td>
                        <td data-label="المنتج"><span className="ad-strong">{m.productName}</span></td>
                        <td data-label="المقاس">{m.size || '—'}</td>
                        <td data-label="التغيير">
                          <span className={`ad-badge ${m.delta > 0 ? 'ad-badge--green' : 'ad-badge--red'}`}>
                            {m.delta > 0 ? `+${m.delta}` : m.delta}
                          </span>
                        </td>
                        <td data-label="قبل ← بعد" className="ad-num">{m.previousQty} &rarr; {m.newQty}</td>
                        <td data-label="السبب">
                          <span className="ad-badge ad-badge--muted">{REASON_LABELS[m.reason] || m.reason}</span>
                        </td>
                        <td data-label="بواسطة" className="ad-muted">{m.adminName}</td>
                        <td data-label="ملاحظة" className="ad-muted">{m.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {adjust && (
        <Modal
          title={`تعديل مخزون — ${adjust.productName} (${adjust.size})`}
          size="ad-modal--sm"
          onClose={() => { if (!busy) setAdjust(null); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setAdjust(null)} disabled={busy}>إلغاء</button>
              <button type="button" className="ad-btn ad-btn--dark" onClick={saveAdjust} disabled={busy}>
                {busy ? 'جاري الحفظ…' : 'حفظ التعديل'}
              </button>
            </>
          }
        >
          <div className="ad-stack">
            <div className="ad-alert ad-alert--info">
              المخزون الحالي: <b>{adjust.current}</b> قطعة {adjust.lowStockLimit != null ? `· حد التنبيه ${adjust.lowStockLimit}` : ''}
            </div>
            <label className="ad-field">
              <span>الكمية الجديدة *</span>
              <input className="ad-input" type="number" min={0} value={newStock} onChange={(e) => setNewStock(e.target.value)} autoFocus />
              {newStock !== '' && Number.isFinite(Number(newStock)) && (
                <small>
                  الفرق: {Number(newStock) - adjust.current > 0 ? '+' : ''}{Number(newStock) - adjust.current} قطعة
                </small>
              )}
            </label>
            <label className="ad-field">
              <span>السبب *</span>
              <select className="ad-select" value={reason} onChange={(e) => setReason(e.target.value)}>
                {ADJUST_REASONS.map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}
              </select>
            </label>
            <label className="ad-field">
              <span>ملاحظة (اختياري)</span>
              <input className="ad-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: شحنة توريد شهر ديسمبر" />
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
