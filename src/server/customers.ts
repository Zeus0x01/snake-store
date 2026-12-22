import type { Prisma } from '@prisma/client';
import {
  computeCustomerMetrics,
  computeCustomerRisk,
  computeSegments,
  type CustomerMetricOrder,
  type CustomerMetrics,
  type CustomerRisk,
  type CustomerSegments,
} from '@/lib/customers';

export const customerListInclude = {
  orders: {
    select: {
      id: true,
      number: true,
      total: true,
      status: true,
      paymentStatus: true,
      createdAt: true,
      returnedAt: true,
      refundedAt: true,
      collectedAt: true,
      refunds: { select: { amount: true } },
    },
  },
  _count: { select: { orders: true, notes: true, abandonedCarts: true } },
} satisfies Prisma.CustomerInclude;

export type CustomerListRecord = Prisma.CustomerGetPayload<{ include: typeof customerListInclude }>;

type RefundLike = { amount: Prisma.Decimal | number | string };

export function orderRefundedAmount(refunds?: RefundLike[] | null): number {
  if (!refunds?.length) return 0;
  return refunds.reduce((sum, r) => sum + Math.max(0, Number(r.amount) || 0), 0);
}

export function metricOrderFromRecord(order: {
  total: number;
  status: string;
  paymentStatus: string;
  createdAt: Date;
  returnedAt?: Date | null;
  refundedAt?: Date | null;
  collectedAt?: Date | null;
  refunds?: RefundLike[] | null;
}): CustomerMetricOrder {
  return {
    total: order.total,
    status: order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt,
    returnedAt: order.returnedAt ?? null,
    refundedAt: order.refundedAt ?? null,
    collectedAt: order.collectedAt ?? null,
    refundedAmount: orderRefundedAmount(order.refunds),
  };
}

export function buildCustomerInsights(
  customer: {
    vipOverride?: boolean | null;
    tags?: string[];
    createdAt?: Date | null;
    lastOrderAt?: Date | null;
  },
  orders: CustomerMetricOrder[],
  now: Date = new Date(),
): { metrics: CustomerMetrics; risk: CustomerRisk; segments: CustomerSegments } {
  const metrics = computeCustomerMetrics(orders);
  const risk = computeCustomerRisk({
    ordersCount: metrics.ordersCount,
    cancelledOrders: metrics.cancelledOrders,
    returnedOrders: metrics.returnedOrders,
    refundedOrders: metrics.refundedOrders,
    unpaidOrders: metrics.unpaidOrders,
    totalSpent: metrics.totalSpent,
    createdAt: customer.createdAt ?? null,
    lastOrderAt: customer.lastOrderAt ?? null,
    now,
  });
  const segments = computeSegments(customer, metrics, 3000, now);
  return { metrics, risk, segments };
}

export function buildCustomerListRow(customer: CustomerListRecord, now: Date = new Date()) {
  const metricOrders = customer.orders.map(metricOrderFromRecord);
  const { metrics, risk, segments } = buildCustomerInsights(customer, metricOrders, now);
  const lastOrder =
    customer.orders
      .slice()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] || null;

  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    city: customer.city,
    firstOrderAt: customer.firstOrderAt,
    lastOrderAt: customer.lastOrderAt,
    createdAt: customer.createdAt,
    ordersCount: metrics.ordersCount,
    nonCancelledOrders: metrics.nonCancelledOrders,
    cancelledOrders: metrics.cancelledOrders,
    returnedOrders: metrics.returnedOrders,
    refundedOrders: metrics.refundedOrders,
    unpaidOrders: metrics.unpaidOrders,
    notesCount: customer._count.notes,
    abandonedCartsCount: customer._count.abandonedCarts,
    totalSpent: metrics.totalSpent,
    netSpent: metrics.netSpent,
    paidSpent: metrics.paidSpent,
    lifetimeValue: metrics.lifetimeValue,
    avgOrderValue: metrics.averageOrderValue,
    averageOrderValue: metrics.averageOrderValue,
    vip: segments.isVip,
    isVip: segments.isVip,
    isReturning: segments.isReturning,
    isNew: segments.isNew,
    atRisk: segments.atRisk,
    risk,
    segments,
    customTags: customer.tags,
    tags: segments.tags,
    lastOrder: lastOrder
      ? {
          id: lastOrder.id,
          number: lastOrder.number,
          total: lastOrder.total,
          status: lastOrder.status,
          paymentStatus: lastOrder.paymentStatus,
          createdAt: lastOrder.createdAt,
        }
      : null,
  };
}

export type CustomerListRow = ReturnType<typeof buildCustomerListRow>;

export function matchesCustomerSegment(row: CustomerListRow, segment: string): boolean {
  switch (segment) {
    case 'vip':
      return row.vip;
    case 'repeat':
      return row.isReturning;
    case 'new':
      return row.isNew;
    case 'at-risk':
      return row.atRisk;
    case 'high-risk':
      return row.risk.level === 'HIGH';
    case 'medium-risk':
      return row.risk.level === 'MEDIUM';
    case 'unpaid':
      return row.unpaidOrders > 0;
    case 'has-orders':
      return row.nonCancelledOrders > 0;
    case 'no-orders':
      return row.nonCancelledOrders === 0;
    default:
      return true;
  }
}
