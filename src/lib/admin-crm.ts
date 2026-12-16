import type { AdminOrder } from './admin-types';
import { normalizePhone } from './admin-labels';

export type AdminCustomer = {
  key: string;
  name: string;
  phone: string;
  city: string;
  email: string;
  ordersCount: number;
  totalSpent: number;
  paidTotal: number;
  itemsCount: number;
  lastOrderAt: string;
  lastOrderNumber: string;
};

export function buildCustomers(orders: AdminOrder[]): AdminCustomer[] {
  const map = new Map<string, AdminCustomer>();

  for (const order of orders) {
    const key = normalizePhone(order.phone) || order.phone || order.id;
    const existing = map.get(key);
    const active = order.status !== 'CANCELLED';
    const paid = active && order.paymentStatus === 'PAID';
    const itemsCount = order.items.reduce((sum, item) => sum + item.qty, 0);

    if (!existing) {
      map.set(key, {
        key,
        name: order.customerName,
        phone: order.phone,
        city: order.city,
        email: order.email || '',
        ordersCount: 1,
        totalSpent: active ? order.total : 0,
        paidTotal: paid ? order.total : 0,
        itemsCount,
        lastOrderAt: order.createdAt,
        lastOrderNumber: order.number,
      });
      continue;
    }

    existing.ordersCount += 1;
    if (active) existing.totalSpent += order.total;
    if (paid) existing.paidTotal += order.total;
    existing.itemsCount += itemsCount;
    if (new Date(order.createdAt).getTime() > new Date(existing.lastOrderAt).getTime()) {
      existing.lastOrderAt = order.createdAt;
      existing.lastOrderNumber = order.number;
      existing.name = order.customerName;
      existing.city = order.city;
      if (order.email) existing.email = order.email;
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.lastOrderAt).getTime() - new Date(a.lastOrderAt).getTime(),
  );
}

export function orderStats(orders: AdminOrder[]) {
  const active = orders.filter((o) => o.status !== 'CANCELLED');
  const paid = active.filter((o) => o.paymentStatus === 'PAID');
  const totalRevenue = active.reduce((sum, o) => sum + o.total, 0);
  const paidRevenue = paid.reduce((sum, o) => sum + o.total, 0);
  const pendingPayments = active.filter((o) => o.paymentStatus !== 'PAID').length;
  const avgOrder = active.length ? Math.round(totalRevenue / active.length) : 0;
  return {
    totalOrders: orders.length,
    activeOrders: active.length,
    totalRevenue,
    paidRevenue,
    outstandingRevenue: totalRevenue - paidRevenue,
    pendingPayments,
    avgOrder,
  };
}
