export const ORDER_STATUSES = [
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
export type OrderStatus = (typeof ORDER_STATUSES)[number];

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

export const PAYMENT_STATUSES = [
  'UNPAID',
  'PAYMENT_SUBMITTED',
  'UNDER_VERIFICATION',
  'PAID',
  'FAILED',
  'REJECTED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'غير مدفوع',
  PAYMENT_SUBMITTED: 'تم إرسال الدفع',
  UNDER_VERIFICATION: 'قيد مراجعة الدفع',
  PAID: 'مدفوع',
  FAILED: 'فشل الدفع',
  REJECTED: 'مرفوض',
  REFUNDED: 'مسترد',
};

export const FULFILLMENT_STATUSES = [
  'UNFULFILLED',
  'PROCESSING',
  'READY',
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURNED',
] as const;

export const FULFILLMENT_STATUS_LABELS: Record<string, string> = {
  UNFULFILLED: 'غير مجهز',
  PROCESSING: 'قيد التجهيز',
  READY: 'جاهز',
  SHIPPED: 'تم الشحن',
  OUT_FOR_DELIVERY: 'خارج للتوصيل',
  DELIVERED: 'تم التوصيل',
  RETURNED: 'مرتجع',
};

export const PAYMENT_METHODS = ['INSTAPAY', 'COD'] as const;
export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  INSTAPAY: 'InstaPay',
  COD: 'الدفع عند الاستلام',
};

const TRANSITIONS: Record<string, OrderStatus[]> = {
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

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function canTransition(from: string, to: string): boolean {
  return (TRANSITIONS[from] || []).includes(to as OrderStatus);
}

export function allowedTransitions(from: string): OrderStatus[] {
  return TRANSITIONS[from] || [];
}

export function fulfillmentForStatus(status: string): string | null {
  switch (status) {
    case 'PROCESSING':
      return 'PROCESSING';
    case 'READY_FOR_SHIPMENT':
      return 'READY';
    case 'SHIPPED':
      return 'SHIPPED';
    case 'OUT_FOR_DELIVERY':
      return 'OUT_FOR_DELIVERY';
    case 'DELIVERED':
      return 'DELIVERED';
    case 'RETURNED':
      return 'RETURNED';
    default:
      return null;
  }
}

export function statusLabel(status: string) {
  return ORDER_STATUS_LABELS[status] || status;
}

export function paymentStatusLabel(status: string) {
  return PAYMENT_STATUS_LABELS[status] || status;
}

export function fulfillmentLabel(status: string) {
  return FULFILLMENT_STATUS_LABELS[status] || status;
}

export function bulkOrderUpdatePayload(patch: Record<string, unknown>): { status?: string } {
  const status = typeof patch.status === 'string' ? patch.status.trim().toUpperCase() : undefined;
  // Bulk transitions always use normal transition validation; override reasons are
  // intentionally ignored here and remain available only for single-order edits.
  return status ? { status } : {};
}

export function isCancelledStatus(status: string) {
  return status === 'CANCELLED' || status === 'RETURNED' || status === 'REFUNDED';
}

export function trackingSteps(status: string) {
  const steps = [
    { key: 'PLACED', label: 'تم استلام الطلب' },
    { key: 'CONFIRMED', label: 'تم التأكيد' },
    { key: 'PROCESSING', label: 'قيد التجهيز' },
    { key: 'SHIPPED', label: 'تم الشحن' },
    { key: 'OUT_FOR_DELIVERY', label: 'خارج للتوصيل' },
    { key: 'DELIVERED', label: 'تم التوصيل' },
  ];
  const rank: Record<string, number> = {
    AWAITING_PAYMENT: 0,
    PLACED: 0,
    CONFIRMED: 1,
    PROCESSING: 2,
    READY_FOR_SHIPMENT: 2,
    SHIPPED: 3,
    OUT_FOR_DELIVERY: 4,
    DELIVERED: 5,
  };
  return { steps, current: rank[status] ?? 0 };
}
