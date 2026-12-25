// Pure formatting and label helpers (no native imports, testable with tsx).

export const ORDER_STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT: 'بانتظار الدفع',
  PLACED: 'تم الطلب',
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
  PAYMENT_SUBMITTED: 'بانتظار مراجعة الدفع',
  UNDER_VERIFICATION: 'قيد التحقق',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REJECTED: 'مرفوض',
  REFUNDED: 'مسترد',
  PARTIALLY_REFUNDED: 'مسترد جزئيًا',
};

export const FULFILLMENT_STATUS_LABELS: Record<string, string> = {
  UNFULFILLED: 'لم يُجهَّز',
  PROCESSING: 'قيد التجهيز',
  READY: 'جاهز',
  SHIPPED: 'تم الشحن',
  OUT_FOR_DELIVERY: 'خارج للتوصيل',
  DELIVERED: 'تم التوصيل',
  RETURNED: 'مرتجع',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  INSTAPAY: 'InstaPay',
  VODAFONE_CASH: 'Vodafone Cash',
  COD: 'الدفع عند الاستلام',
  CASH_ON_DELIVERY: 'الدفع عند الاستلام',
  BANK_TRANSFER: 'تحويل بنكي',
};

const ORDER_TIME_ZONE = 'Africa/Cairo';

export function orderStatusLabel(status: string | null | undefined) {
  return ORDER_STATUS_LABELS[status || ''] || status || '—';
}

export function paymentStatusLabel(status: string | null | undefined) {
  return PAYMENT_STATUS_LABELS[status || ''] || status || '—';
}

export function fulfillmentStatusLabel(status: string | null | undefined) {
  return FULFILLMENT_STATUS_LABELS[status || ''] || status || '—';
}

export function paymentMethodLabel(method: string | null | undefined) {
  return PAYMENT_METHOD_LABELS[method || ''] || method || '—';
}

export function formatNumber(value: number | string | null | undefined, digits = 0) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n == null || !Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function formatMoney(value: number | string | null | undefined) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n == null || !Number.isFinite(n)) return 'EGP 0';
  return `EGP ${formatNumber(n, 2)}`;
}

/** Formats a money string/number already expressed in EGP without adding a second currency prefix. */
export function formatMoneyText(value: string | number | null | undefined) {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return '—';
  if (/[A-Za-z]/.test(raw)) return raw;
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return `EGP ${formatNumber(n, 2)}`;
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    timeZone: ORDER_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    timeZone: ORDER_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function timeAgo(iso: string | null | undefined, now: number = Date.now()) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const diff = Math.max(0, now - t);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `قبل ${minutes} د`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `قبل ${hours} س`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `قبل ${days} يوم`;
  return formatDate(iso);
}

/** Maps order/payment status to a semantic badge tone. */
export function orderTone(status: string | null | undefined): 'moss' | 'warning' | 'danger' | 'neutral' | 'success' {
  switch ((status || '').toUpperCase()) {
    case 'DELIVERED':
    case 'PAID':
      return 'success';
    case 'SHIPPED':
    case 'CONFIRMED':
      return 'moss';
    case 'AWAITING_PAYMENT':
    case 'PLACED':
    case 'UNPAID':
    case 'PAYMENT_SUBMITTED':
    case 'UNDER_VERIFICATION':
      return 'warning';
    case 'CANCELLED':
    case 'FAILED':
    case 'REJECTED':
    case 'RETURNED':
      return 'danger';
    case 'REFUNDED':
    case 'PARTIALLY_REFUNDED':
      return 'neutral';
    default:
      return 'neutral';
  }
}
