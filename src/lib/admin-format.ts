export function egp(n: number | null | undefined) {
  return `${Number(n || 0).toLocaleString('en-EG')} EGP`;
}

export function fmtDate(value: string | Date | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function fmtDateTime(value: string | Date | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(value: string | Date | null | undefined) {
  if (!value) return '';
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, Date.now() - t);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'الآن';
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `منذ ${days} يوم`;
  return fmtDate(value);
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT: 'بانتظار الدفع',
  PLACED: 'بانتظار التأكيد',
  CONFIRMED: 'مؤكد',
  PROCESSING: 'قيد التجهيز',
  READY_FOR_SHIPMENT: 'جاهز للشحن',
  SHIPPED: 'تم الشحن',
  OUT_FOR_DELIVERY: 'خارج للتوصيل',
  DELIVERED: 'تم التوصيل',
  CANCELLED: 'ملغي',
  RETURNED: 'مرتجع',
  REFUNDED: 'مسترد',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'غير مدفوع',
  PAYMENT_SUBMITTED: 'تم إرسال الدفع',
  UNDER_VERIFICATION: 'قيد مراجعة الدفع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REJECTED: 'مرفوض',
  REFUNDED: 'مسترد',
};

export const FULFILLMENT_LABELS: Record<string, string> = {
  UNFULFILLED: 'غير مجهز',
  PROCESSING: 'قيد التجهيز',
  READY: 'جاهز',
  SHIPPED: 'تم الشحن',
  OUT_FOR_DELIVERY: 'خارج للتوصيل',
  DELIVERED: 'تم التوصيل',
  RETURNED: 'مرتجع',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  INSTAPAY: 'InstaPay',
  COD: 'الدفع عند الاستلام',
};

export function statusBadgeClass(status: string) {
  switch (status) {
    case 'DELIVERED':
    case 'CONFIRMED':
      return 'ad-badge--green';
    case 'SHIPPED':
    case 'OUT_FOR_DELIVERY':
    case 'READY_FOR_SHIPMENT':
      return 'ad-badge--blue';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'ad-badge--red';
    case 'RETURNED':
      return 'ad-badge--amber';
    case 'PROCESSING':
      return 'ad-badge--dark';
    default:
      return 'ad-badge--amber';
  }
}

export function paymentBadgeClass(status: string) {
  switch (status) {
    case 'PAID':
      return 'ad-badge--green';
    case 'REJECTED':
    case 'FAILED':
      return 'ad-badge--red';
    case 'PAYMENT_SUBMITTED':
    case 'UNDER_VERIFICATION':
      return 'ad-badge--amber';
    case 'REFUNDED':
      return 'ad-badge--blue';
    default:
      return 'ad-badge--muted';
  }
}
