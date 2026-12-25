// Pure order workflow helpers (testable without React Native).

export type OrderListFilters = {
  q?: string;
  status?: string;
  paymentStatus?: string;
  fulfillmentStatus?: string;
  paymentReview?: boolean;
  page?: number;
  pageSize?: number;
};

export function buildOrderQuery(filters: OrderListFilters): string {
  const params = new URLSearchParams();
  const q = (filters.q || '').trim();
  if (q) params.set('q', q);
  if (filters.status && filters.status !== 'ALL') params.set('status', filters.status);
  if (filters.paymentStatus && filters.paymentStatus !== 'ALL') params.set('paymentStatus', filters.paymentStatus);
  if (filters.fulfillmentStatus && filters.fulfillmentStatus !== 'ALL') params.set('fulfillmentStatus', filters.fulfillmentStatus);
  if (filters.paymentReview) params.set('paymentReview', '1');
  params.set('page', String(Math.max(1, filters.page || 1)));
  params.set('pageSize', String(Math.min(100, Math.max(5, filters.pageSize || 20))));
  return params.toString();
}

export const ORDER_STATUS_FILTERS: { value: string; label: string }[] = [
  { value: 'ALL', label: 'الكل' },
  { value: 'AWAITING_PAYMENT', label: 'بانتظار الدفع' },
  { value: 'PLACED', label: 'تم الطلب' },
  { value: 'CONFIRMED', label: 'مؤكد' },
  { value: 'SHIPPED', label: 'تم الشحن' },
  { value: 'DELIVERED', label: 'تم التوصيل' },
  { value: 'CANCELLED', label: 'ملغي' },
];

export const ORDER_STATUS_OPTIONS = [
  'AWAITING_PAYMENT',
  'PLACED',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;

export const PAYMENT_STATUS_OPTIONS = ['UNPAID', 'PAID', 'FAILED', 'REFUNDED'] as const;

export const FULFILLMENT_STATUS_OPTIONS = ['UNFULFILLED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'SHIPPED', 'DELIVERED'] as const;

export type OrderPermissions = {
  canEdit: boolean;
  canRefund: boolean;
  canViewFinance: boolean;
};

/** Action availability is advisory in the UI; the server remains the source of truth. */
export function getOrderActions(permissions: string[], order: { status?: string | null }): OrderPermissions {
  const has = (p: string) => permissions.includes(p);
  const cancelled = (order.status || '').toUpperCase() === 'CANCELLED';
  return {
    canEdit: has('orders.edit') && !cancelled,
    canRefund: has('finance.manage') && has('orders.edit'),
    canViewFinance: has('finance.view'),
  };
}

/** Filters the selectable next statuses so cancelled orders stay terminal in the UI. */
export function statusOptionsFor(current: string | null | undefined): string[] {
  const status = (current || '').toUpperCase();
  if (status === 'CANCELLED') return ['CANCELLED'];
  if (status === 'DELIVERED') return ORDER_STATUS_OPTIONS.filter((s) => s !== 'AWAITING_PAYMENT' && s !== 'PLACED');
  return [...ORDER_STATUS_OPTIONS];
}
