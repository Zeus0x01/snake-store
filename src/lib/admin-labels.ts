export const ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'PLACED',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;

export const ORDER_STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT: 'بانتظار الدفع',
  PLACED: 'تم الطلب',
  CONFIRMED: 'مؤكد',
  SHIPPED: 'تم الشحن',
  DELIVERED: 'تم التوصيل',
  CANCELLED: 'ملغي',
};

export const PAYMENT_STATUSES = ['UNPAID', 'PAID', 'FAILED', 'REFUNDED'] as const;

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'غير مدفوع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REFUNDED: 'مسترد',
};

export function statusLabel(status: string) {
  return ORDER_STATUS_LABELS[status] || status;
}

export function paymentStatusLabel(status: string) {
  return PAYMENT_STATUS_LABELS[status] || status;
}

const STORE_TIME_ZONE = 'Africa/Cairo';

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: STORE_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string) {
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: STORE_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', {
    timeZone: STORE_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function normalizePhone(phone: string) {
  return phone.replace(/[^\d+]/g, '');
}
