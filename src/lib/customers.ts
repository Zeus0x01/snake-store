export type CustomerRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type CustomerMetricOrder = {
  total: number;
  status: string;
  paymentStatus: string;
  createdAt: Date;
  refundedAmount?: number;
  collectedAt?: Date | null;
  returnedAt?: Date | null;
  refundedAt?: Date | null;
};

export type CustomerMetrics = {
  ordersCount: number;
  nonCancelledOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  refundedOrders: number;
  unpaidOrders: number;
  paidOrders: number;
  paidSpent: number;
  netSpent: number;
  /** Alias kept for list/API compatibility; equals netSpent. */
  totalSpent: number;
  /** Lifetime value = net paid spend (paid/collected non-cancelled orders, minus refunds). */
  lifetimeValue: number;
  isReturning: boolean;
  averageOrderValue: number;
};

export type CustomerRiskInput = {
  ordersCount: number;
  cancelledOrders: number;
  returnedOrders: number;
  refundedOrders: number;
  unpaidOrders: number;
  totalSpent: number;
  createdAt?: Date | string | null;
  lastOrderAt?: Date | string | null;
  now?: Date;
};

export type CustomerRisk = {
  score: number;
  level: CustomerRiskLevel;
  factors: string[];
};

export type CustomerSegmentInput = {
  vipOverride?: boolean | null;
  tags?: string[];
  createdAt?: Date | string | null;
  lastOrderAt?: Date | string | null;
  firstOrderAt?: Date | string | null;
};

export type CustomerSegments = {
  isVip: boolean;
  isReturning: boolean;
  isNew: boolean;
  atRisk: boolean;
  tags: string[];
};

export const MAX_CUSTOMER_TAGS = 20;
export const MAX_TAG_LENGTH = 30;
export const VIP_THRESHOLD = 3000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const money = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);

/**
 * Computes customer spend/order metrics from order rows.
 * - Cancelled orders are counted but excluded from spend/order averages.
 * - netSpent subtracts refunds from every non-cancelled order.
 * - lifetimeValue/paidSpent include only paid/refunded orders (or orders with collectedAt),
 *   still net of refunds, and exclude cancelled orders.
 */
export function computeCustomerMetrics(orders: CustomerMetricOrder[]): CustomerMetrics {
  const safeOrders = Array.isArray(orders) ? orders : [];
  let cancelledOrders = 0;
  let returnedOrders = 0;
  let refundedOrders = 0;
  let unpaidOrders = 0;
  let paidOrders = 0;
  let paidSpent = 0;
  let netSpent = 0;

  for (const order of safeOrders) {
    if (order.status === 'CANCELLED') {
      cancelledOrders += 1;
      continue;
    }
    const refunded = money(order.refundedAmount ?? 0);
    const net = Math.max(0, money(order.total) - refunded);
    const returned = order.status === 'RETURNED' || Boolean(order.returnedAt);
    const refundedOrder =
      order.status === 'REFUNDED' ||
      order.paymentStatus === 'REFUNDED' ||
      refunded > 0 ||
      Boolean(order.refundedAt);
    const paid =
      order.paymentStatus === 'PAID' ||
      order.paymentStatus === 'REFUNDED' ||
      Boolean(order.collectedAt);
    if (returned) returnedOrders += 1;
    if (refundedOrder) refundedOrders += 1;
    if (!paid) unpaidOrders += 1;
    if (paid) {
      paidOrders += 1;
      paidSpent += net;
    }
    netSpent += net;
  }

  const nonCancelledOrders = safeOrders.length - cancelledOrders;
  return {
    ordersCount: safeOrders.length,
    nonCancelledOrders,
    cancelledOrders,
    returnedOrders,
    refundedOrders,
    unpaidOrders,
    paidOrders,
    paidSpent,
    netSpent,
    totalSpent: netSpent,
    lifetimeValue: paidSpent,
    isReturning: nonCancelledOrders > 1,
    averageOrderValue: nonCancelledOrders ? Math.round(netSpent / nonCancelledOrders) : 0,
  };
}

/**
 * Advisory customer risk score (0-100). It is intentionally explainable:
 * - cancelled-order ratio: up to 30 points
 * - returned/refunded ratio: up to 25 points
 * - unpaid-order ratio: up to 20 points
 * - account age under 7 days (limited history): 10 points
 * Levels: LOW < 30, MEDIUM 30-59, HIGH >= 60.
 */
export function computeCustomerRisk(input: CustomerRiskInput): CustomerRisk {
  const ordersCount = Math.max(0, Math.floor(Number(input.ordersCount) || 0));
  const factors: string[] = [];
  if (ordersCount === 0) {
    return { score: 0, level: 'LOW', factors: [] };
  }

  const ratio = (n: number) => Math.max(0, Math.min(1, (Number(n) || 0) / ordersCount));
  let score = 0;

  const cancelledRatio = ratio(input.cancelledOrders);
  if (cancelledRatio > 0) {
    score += cancelledRatio * 30;
    factors.push(`نسبة الطلبات الملغاة ${Math.round(cancelledRatio * 100)}%`);
  }
  const returnRefundRatio = Math.min(1, ratio(input.returnedOrders + input.refundedOrders));
  if (returnRefundRatio > 0) {
    score += returnRefundRatio * 25;
    factors.push(`نسبة المرتجعات/المستردات ${Math.round(returnRefundRatio * 100)}%`);
  }
  const unpaidRatio = ratio(input.unpaidOrders);
  if (unpaidRatio > 0) {
    score += unpaidRatio * 20;
    factors.push(`نسبة الطلبات غير المدفوعة ${Math.round(unpaidRatio * 100)}%`);
  }

  const now = input.now || new Date();
  const createdAt = input.createdAt ? new Date(input.createdAt) : null;
  if (createdAt && !Number.isNaN(createdAt.getTime()) && now.getTime() - createdAt.getTime() < 7 * DAY_MS) {
    score += 10;
    factors.push('حساب جديد (أقل من 7 أيام)');
  }

  const rounded = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: rounded,
    level: rounded >= 60 ? 'HIGH' : rounded >= 30 ? 'MEDIUM' : 'LOW',
    factors,
  };
}

export function computeSegments(
  customer: CustomerSegmentInput,
  metrics: CustomerMetrics,
  vipThreshold = VIP_THRESHOLD,
  now: Date = new Date(),
): CustomerSegments {
  const isVip =
    customer.vipOverride === true ||
    (customer.vipOverride !== false && metrics.lifetimeValue >= vipThreshold);
  const isReturning = metrics.nonCancelledOrders > 1;
  // New = up to one non-cancelled order; kept compatible with the existing UI filter.
  const isNew = metrics.nonCancelledOrders <= 1;
  const lastOrderAt = customer.lastOrderAt ? new Date(customer.lastOrderAt) : null;
  const atRisk = Boolean(
    lastOrderAt &&
      !Number.isNaN(lastOrderAt.getTime()) &&
      metrics.nonCancelledOrders > 0 &&
      now.getTime() - lastOrderAt.getTime() > 45 * DAY_MS,
  );

  const derived: string[] = [];
  if (isVip) derived.push('VIP');
  if (isReturning) derived.push('متكرر');
  if (isNew) derived.push('جديد');
  if (atRisk) derived.push('في خطر');

  const custom = (Array.isArray(customer.tags) ? customer.tags : [])
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);
  return {
    isVip,
    isReturning,
    isNew,
    atRisk,
    tags: [...new Set([...custom, ...derived])],
  };
}

export function normalizeCustomerTags(
  raw: unknown,
): { ok: true; tags: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'الوسوم يجب أن تكون قائمة' };
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') {
      return { ok: false, error: 'الوسوم يجب أن تكون نصوصًا' };
    }
    const tag = item.trim();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      return { ok: false, error: `الوسم أطول من ${MAX_TAG_LENGTH} حرف` };
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  if (out.length > MAX_CUSTOMER_TAGS) {
    return { ok: false, error: `الحد الأقصى ${MAX_CUSTOMER_TAGS} وسم للعميل` };
  }
  return { ok: true, tags: out };
}

export function normalizeCustomerEmail(
  raw: unknown,
): { ok: true; email: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, email: null };
  if (typeof raw !== 'string') return { ok: false, error: 'البريد الإلكتروني غير صالح' };
  const email = raw.trim().toLowerCase();
  if (!email) return { ok: true, email: null };
  if (email.length > 160 || !EMAIL.test(email)) {
    return { ok: false, error: 'البريد الإلكتروني غير صالح' };
  }
  return { ok: true, email };
}

export function validateCustomerName(
  raw: unknown,
): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'الاسم مطلوب' };
  const name = raw.trim();
  if (name.length < 2) return { ok: false, error: 'الاسم قصير جدًا' };
  if (name.length > 80) return { ok: false, error: 'الاسم طويل جدًا' };
  return { ok: true, name };
}

export function validateCustomerCity(
  raw: unknown,
): { ok: true; city: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, city: null };
  if (typeof raw !== 'string') return { ok: false, error: 'المدينة غير صالحة' };
  const city = raw.trim();
  if (city.length > 80) return { ok: false, error: 'المدينة طويلة جدًا' };
  return { ok: true, city: city || null };
}
