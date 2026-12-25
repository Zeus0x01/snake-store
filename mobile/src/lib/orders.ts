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
  { value: 'PROCESSING', label: 'قيد التجهيز' },
  { value: 'READY_FOR_SHIPMENT', label: 'جاهز للشحن' },
  { value: 'SHIPPED', label: 'تم الشحن' },
  { value: 'OUT_FOR_DELIVERY', label: 'خارج للتوصيل' },
  { value: 'DELIVERED', label: 'تم التوصيل' },
  { value: 'CANCELLED', label: 'ملغي' },
  { value: 'RETURNED', label: 'مرتجع' },
  { value: 'REFUNDED', label: 'مسترد' },
];

export const ORDER_STATUS_OPTIONS = [
  'AWAITING_PAYMENT',
  'PLACED',
  'CONFIRMED',
  'PROCESSING',
  'READY_FOR_SHIPMENT',
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'RETURNED',
  'REFUNDED',
] as const;

export const PAYMENT_STATUS_OPTIONS = ['UNPAID', 'PAID', 'FAILED', 'REJECTED', 'REFUNDED'] as const;

// Must stay in sync with FULFILLMENT_STATUSES in src/lib/order-status.ts.
export const FULFILLMENT_STATUS_OPTIONS = [
  'UNFULFILLED',
  'PROCESSING',
  'READY',
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURNED',
] as const;

// Must stay in sync with TRANSITIONS in src/lib/order-status.ts so the app never
// offers a state the server will reject.
const ORDER_TRANSITIONS: Record<string, string[]> = {
  AWAITING_PAYMENT: ['PLACED', 'CONFIRMED', 'CANCELLED'],
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PROCESSING: ['READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  READY_FOR_SHIPMENT: ['SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED', 'REFUNDED'],
  RETURNED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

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

/** Shows the current status plus the transitions the server actually allows. */
export function statusOptionsFor(current: string | null | undefined): string[] {
  const status = (current || '').toUpperCase();
  const transitions = ORDER_TRANSITIONS[status];
  if (!transitions) return [...ORDER_STATUS_OPTIONS];
  if (!transitions.length) return [status];
  return [status, ...transitions];
}
