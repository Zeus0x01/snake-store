import { prisma } from '@/lib/db';
import { ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/order-status';

const ACTIVE_EXCLUDED = ['CANCELLED'];

export async function getOverviewData() {
  const [orders, products, failedDeliveries, recentOrders, topItems, unreadNotifications] = await Promise.all([
    prisma.order.findMany({
      select: {
        id: true,
        number: true,
        status: true,
        paymentStatus: true,
        total: true,
        createdAt: true,
        customerName: true,
        city: true,
        paymentMethod: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.product.findMany({
      where: { active: true },
      include: { sizes: true },
    }),
    prisma.notificationDelivery.count({ where: { status: 'FAILED' } }),
    prisma.order.findMany({
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: {
        id: true,
        number: true,
        status: true,
        paymentStatus: true,
        total: true,
        createdAt: true,
        customerName: true,
        city: true,
        paymentMethod: true,
      },
    }),
    prisma.orderItem.findMany({
      select: { productId: true, name: true, qty: true, price: true, order: { select: { status: true, paymentStatus: true } } },
    }),
    prisma.notification.count({ where: { reads: { none: {} } } }),
  ]);

  const active = orders.filter((o) => !ACTIVE_EXCLUDED.includes(o.status));
  const paid = active.filter((o) => o.paymentStatus === 'PAID');
  const pendingPayment = active.filter((o) =>
    ['UNPAID', 'PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'].includes(o.paymentStatus),
  );
  const totalRevenue = active.reduce((s, o) => s + o.total, 0);
  const collectedRevenue = paid.reduce((s, o) => s + o.total, 0);
  const pendingRevenue = pendingPayment.reduce((s, o) => s + o.total, 0);
  const aov = active.length ? Math.round(totalRevenue / active.length) : 0;

  const statusCounts: Record<string, number> = {};
  for (const status of Object.keys(ORDER_STATUS_LABELS)) statusCounts[status] = 0;
  for (const o of orders) statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;

  const paymentCounts: Record<string, number> = {};
  for (const p of Object.keys(PAYMENT_STATUS_LABELS)) paymentCounts[p] = 0;
  for (const o of orders) paymentCounts[o.paymentStatus] = (paymentCounts[o.paymentStatus] || 0) + 1;

  const productSales = new Map<string, { productId: string; name: string; qty: number; revenue: number }>();
  for (const item of topItems) {
    if (item.order.status === 'CANCELLED') continue;
    const cur = productSales.get(item.productId) || { productId: item.productId, name: item.name, qty: 0, revenue: 0 };
    cur.qty += item.qty;
    cur.revenue += item.price * item.qty;
    productSales.set(item.productId, cur);
  }
  const topProducts = Array.from(productSales.values())
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 5);

  const lowStock: { productId: string; name: string; size: string; stock: number; threshold: number; out: boolean }[] = [];
  const outOfStock: { productId: string; name: string; size: string; stock: number }[] = [];
  for (const p of products) {
    const threshold = p.lowStockLimit ?? 3;
    for (const s of p.sizes) {
      if (!s.active) continue;
      if (s.stock <= threshold) {
        lowStock.push({ productId: p.id, name: p.name, size: s.size, stock: s.stock, threshold, out: s.stock <= 0 });
      }
      if (s.stock <= 0) outOfStock.push({ productId: p.id, name: p.name, size: s.size, stock: s.stock });
    }
  }
  lowStock.sort((a, b) => a.stock - b.stock);

  const now = Date.now();
  const delayedOrders = active
    .filter((o) => ['AWAITING_PAYMENT', 'PLACED', 'CONFIRMED', 'PROCESSING'].includes(o.status) && now - o.createdAt.getTime() > 24 * 3600 * 1000)
    .slice(0, 10)
    .map((o) => ({ id: o.id, number: o.number, status: o.status, createdAt: o.createdAt, customerName: o.customerName }));
  const verificationOrders = active
    .filter((o) => ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'].includes(o.paymentStatus))
    .slice(0, 10)
    .map((o) => ({ id: o.id, number: o.number, paymentStatus: o.paymentStatus, total: o.total, customerName: o.customerName }));

  return {
    totalOrders: orders.length,
    activeOrders: active.length,
    totalRevenue,
    collectedRevenue,
    pendingRevenue,
    outstandingRevenue: pendingRevenue,
    paidOrders: paid.length,
    pendingPayments: pendingPayment.length,
    aov,
    statusCounts,
    paymentCounts,
    recentOrders,
    topProducts,
    lowStock: lowStock.slice(0, 12),
    outOfStock: outOfStock.slice(0, 12),
    attention: {
      verificationOrders,
      delayedOrders,
      failedDeliveries,
      outOfStockCount: outOfStock.length,
    },
    activeProducts: products.length,
    unreadNotifications,
  };
}

export async function getAnalyticsData(days = 30) {
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);
  const [orders, items, events] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
      include: { items: true },
    }),
    prisma.orderItem.findMany({
      where: { order: { createdAt: { gte: since } } },
      select: { productId: true, name: true, qty: true, price: true, size: true, order: { select: { status: true, paymentStatus: true } } },
    }),
    prisma.orderEvent.findMany({
      where: { createdAt: { gte: since } },
      select: { orderId: true, type: true, toStatus: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const active = orders.filter((o) => o.status !== 'CANCELLED');
  const paid = active.filter((o) => o.paymentStatus === 'PAID');
  const totalOrders = orders.length;
  const collectedRevenue = paid.reduce((s, o) => s + o.total, 0);
  const grossRevenue = active.reduce((s, o) => s + o.total, 0);
  const pendingRevenue = active
    .filter((o) => ['UNPAID', 'PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'].includes(o.paymentStatus))
    .reduce((s, o) => s + o.total, 0);
  const cancelledCount = orders.filter((o) => o.status === 'CANCELLED').length;
  const returnedCount = orders.filter((o) => o.status === 'RETURNED').length;
  const refundedCount = orders.filter((o) => o.status === 'REFUNDED').length;

  const byDayMap = new Map<string, { date: string; orders: number; revenue: number; collected: number }>();
  for (const o of orders) {
    const date = o.createdAt.toISOString().slice(0, 10);
    const cur = byDayMap.get(date) || { date, orders: 0, revenue: 0, collected: 0 };
    cur.orders += 1;
    if (o.status !== 'CANCELLED') cur.revenue += o.total;
    if (o.paymentStatus === 'PAID' && o.status !== 'CANCELLED') cur.collected += o.total;
    byDayMap.set(date, cur);
  }
  const salesByDay = Array.from(byDayMap.values());

  const byProduct = new Map<string, { productId: string; name: string; qty: number; revenue: number }>();
  const bySize = new Map<string, number>();
  for (const item of items) {
    if (item.order.status === 'CANCELLED') continue;
    const cur = byProduct.get(item.productId) || { productId: item.productId, name: item.name, qty: 0, revenue: 0 };
    cur.qty += item.qty;
    cur.revenue += item.price * item.qty;
    byProduct.set(item.productId, cur);
    bySize.set(item.size, (bySize.get(item.size) || 0) + item.qty);
  }
  const productsRanked = Array.from(byProduct.values()).sort((a, b) => b.qty - a.qty);
  const salesBySize = Array.from(bySize.entries())
    .map(([size, qty]) => ({ size, qty }))
    .sort((a, b) => b.qty - a.qty);

  const byPaymentMethod = new Map<string, { method: string; orders: number; revenue: number }>();
  const byStatus = new Map<string, number>();
  for (const o of orders) {
    const pm = byPaymentMethod.get(o.paymentMethod) || { method: o.paymentMethod, orders: 0, revenue: 0 };
    pm.orders += 1;
    if (o.status !== 'CANCELLED') pm.revenue += o.total;
    byPaymentMethod.set(o.paymentMethod, pm);
    byStatus.set(o.status, (byStatus.get(o.status) || 0) + 1);
  }

  // Simple repeat / customer metrics from the period.
  const customerCounts = new Map<string, { orders: number; spend: number }>();
  for (const o of orders) {
    const key = o.phone.replace(/\D/g, '');
    const cur = customerCounts.get(key) || { orders: 0, spend: 0 };
    cur.orders += 1;
    if (o.status !== 'CANCELLED') cur.spend += o.total;
    customerCounts.set(key, cur);
  }
  const customersTotal = customerCounts.size;
  const returning = Array.from(customerCounts.values()).filter((c) => c.orders > 1).length;
  const cltv = customersTotal
    ? Math.round(Array.from(customerCounts.values()).reduce((s, c) => s + c.spend, 0) / customersTotal)
    : 0;

  // Average fulfillment time from creation to SHIPPED event.
  const shippedByOrder = new Map<string, Date>();
  for (const ev of events) {
    if (ev.toStatus === 'SHIPPED' && !shippedByOrder.has(ev.orderId)) shippedByOrder.set(ev.orderId, ev.createdAt);
  }
  let fulfillmentSum = 0;
  let fulfillmentCount = 0;
  for (const o of orders) {
    const shipped = shippedByOrder.get(o.id);
    if (shipped) {
      fulfillmentSum += shipped.getTime() - o.createdAt.getTime();
      fulfillmentCount += 1;
    }
  }
  const avgFulfillmentHours = fulfillmentCount ? Math.round(fulfillmentSum / fulfillmentCount / 3600000 * 10) / 10 : null;
  const pendingAges = active
    .filter((o) => ['AWAITING_PAYMENT', 'PLACED', 'CONFIRMED', 'PROCESSING'].includes(o.status))
    .map((o) => (Date.now() - o.createdAt.getTime()) / 3600000);
  const avgPendingAgeHours = pendingAges.length
    ? Math.round((pendingAges.reduce((a, b) => a + b, 0) / pendingAges.length) * 10) / 10
    : null;

  return {
    rangeDays: days,
    since: since.toISOString(),
    summary: {
      totalOrders,
      activeOrders: active.length,
      grossRevenue,
      collectedRevenue,
      pendingRevenue,
      aov: active.length ? Math.round(grossRevenue / active.length) : 0,
      cancelledCount,
      returnedCount,
      refundedCount,
      cancellationRate: totalOrders ? Math.round((cancelledCount / totalOrders) * 1000) / 10 : 0,
      returnRate: totalOrders ? Math.round((returnedCount / totalOrders) * 1000) / 10 : 0,
      avgFulfillmentHours,
      avgPendingAgeHours,
    },
    salesByDay,
    productsRanked,
    salesBySize,
    byPaymentMethod: Array.from(byPaymentMethod.values()),
    byStatus: Array.from(byStatus.entries()).map(([status, count]) => ({ status, count })),
    customers: { total: customersTotal, returning, repeatRate: customersTotal ? Math.round((returning / customersTotal) * 1000) / 10 : 0, cltv },
  };
}
