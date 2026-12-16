'use client';

import { useMemo, useState } from 'react';
import type { AdminProduct } from '@/lib/admin-types';
import { downloadCsv, exportDateStamp } from '@/lib/csv';
import AdminProductCard from './AdminProductCard';
import AdminProductCreate from './AdminProductCreate';
import ConfirmDialog from './ConfirmDialog';

type Filter = 'active' | 'hidden' | 'all';

export default function AdminProducts({
  products,
  onSaved,
  onArchived,
  onDeleted,
  onFlash,
}: {
  products: AdminProduct[];
  onSaved: (product: AdminProduct) => void;
  onArchived: (product: AdminProduct) => void;
  onDeleted: (id: string) => void;
  onFlash: (message: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('active');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<AdminProduct | null>(null);
  const [busy, setBusy] = useState(false);

  const activeCount = products.filter((p) => p.active).length;
  const hiddenCount = products.length - activeCount;
  const filtered = useMemo(() => {
    if (filter === 'active') return products.filter((p) => p.active);
    if (filter === 'hidden') return products.filter((p) => !p.active);
    return products;
  }, [filter, products]);

  function exportCsv() {
    const rows: (string | number | boolean)[][] = [
      [
        'ID',
        'Slug',
        'Name',
        'Name AR',
        'Price EGP',
        'Active',
        'Hot',
        'Variants',
        'Sizes / Stock',
        'Images',
      ],
      ...filtered.map((p) => [
        p.id,
        p.slug,
        p.name,
        p.nameAr,
        p.price,
        p.active ? 'YES' : 'NO',
        p.hot ? 'YES' : 'NO',
        p.variants.join(' | '),
        p.sizes.map((s) => `${s.size}:${s.stock}`).join(' | '),
        p.images.join(' | '),
      ]),
    ];
    downloadCsv(`snake-products-${exportDateStamp()}.csv`, rows);
    onFlash('تم تصدير ملف المنتجات');
  }

  async function confirmDelete() {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/products?id=${encodeURIComponent(deleting.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'تعذّر حذف المنتج');
      }
      if (data.archived && data.product) {
        onArchived(data.product as AdminProduct);
        onFlash(typeof data.message === 'string' ? data.message : 'تم إخفاء المنتج من المتجر');
      } else {
        onDeleted(deleting.id);
        onFlash('تم حذف المنتج نهائيًا');
      }
      setDeleting(null);
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'تعذّر حذف المنتج');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ap-products">
      <div className="ap-banner">
        أي تعديل تحفظه هنا يُحدّث الموقع مباشرة دون إعادة نشر. السعر 0 يعني ظهور «السعر قريبًا» وإيقاف الشراء مؤقتًا
        حتى تحدده.
      </div>

      <div className="ap-toolbar ap-products-toolbar">
        <div className="ap-filter-group" role="group" aria-label="تصفية المنتجات">
          <button
            type="button"
            className="ap-product-filter"
            data-filter="active"
            aria-pressed={filter === 'active'}
            onClick={() => setFilter('active')}
          >
            المنشورة <span>{activeCount}</span>
          </button>
          <button
            type="button"
            className="ap-product-filter"
            data-filter="hidden"
            aria-pressed={filter === 'hidden'}
            onClick={() => setFilter('hidden')}
          >
            المخفية <span>{hiddenCount}</span>
          </button>
          <button
            type="button"
            className="ap-product-filter"
            data-filter="all"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            الكل <span>{products.length}</span>
          </button>
        </div>
        <div className="ap-toolbar-actions">
          <button type="button" className="st-btn st-btn--sm ap-add-product" onClick={() => setCreating(true)}>
            + إضافة منتج
          </button>
          <button type="button" className="st-btn st-btn--ghost st-btn--sm ap-export-products" onClick={exportCsv}>
            تصدير CSV
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="st-empty">
          {filter === 'active' ? 'لا توجد منتجات منشورة حاليًا.' : 'لا توجد منتجات في هذا التصنيف.'}
        </div>
      ) : (
        <div className="ap-list">
          {filtered.map((p) => (
            <AdminProductCard
              key={p.id}
              product={p}
              onFlash={onFlash}
              onSaved={onSaved}
              onDelete={(product) => setDeleting(product)}
            />
          ))}
        </div>
      )}

      {creating && (
        <AdminProductCreate
          onClose={() => setCreating(false)}
          onFlash={onFlash}
          onCreated={(product) => {
            onSaved(product);
            setFilter(product.active ? 'active' : 'hidden');
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`حذف «${deleting.name}»؟`}
          message="لو المنتج مرتبط بطلبات سابقة مش هيتحذف نهائيًا للحفاظ على سجل الطلبات، بل هيتم إخفاؤه من المتجر. المنتجات الجديدة بدون طلبات تُحذف نهائيًا. لا يمكن التراجع عن الحذف."
          busy={busy}
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            if (!busy) setDeleting(null);
          }}
        />
      )}
    </section>
  );
}
