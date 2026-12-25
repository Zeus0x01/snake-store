// Pure notification deep-link helpers (no native imports) — testable with tsx.

const FIXED_ROUTES: Record<string, string> = {
  '/admin': '/',
  '/admin/notifications': '/notifications',
  '/admin/drops': '/drops',
  '/admin/store-control': '/store-control',
  '/admin/inventory': '/inventory',
  '/admin/finance': '/finance',
  '/admin/products': '/products',
  '/admin/orders': '/orders',
  '/admin/customers': '/customers',
  '/admin/automations': '/automations',
  '/admin/operations': '/operations',
  '/admin/tasks': '/more',
  '/admin/settings': '/settings',
};

const DETAIL_ROUTES: { prefix: string; route: (id: string) => string }[] = [
  { prefix: '/admin/orders/', route: (id) => `/orders/${id}` },
  { prefix: '/admin/products/', route: (id) => `/products/${id}` },
  { prefix: '/admin/customers/', route: (id) => `/customers/${id}` },
];

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** Maps a safe same-origin admin URL (from push data) to an in-app route. Returns null for external/unknown URLs. */
export function adminUrlToRoute(url: string): string | null {
  const raw = url.trim();
  if (!raw.startsWith('/admin')) return null;
  const path = raw.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/admin';
  if (FIXED_ROUTES[path]) return FIXED_ROUTES[path];
  for (const detail of DETAIL_ROUTES) {
    if (path.startsWith(detail.prefix)) {
      const id = path.slice(detail.prefix.length);
      if (SAFE_ID.test(id)) return detail.route(id);
      return null;
    }
  }
  return null;
}

/** Resolves an in-app route from a push notification data payload. Falls back to /notifications. */
export function notificationToRoute(data: unknown): string {
  if (!data || typeof data !== 'object') return '/notifications';
  const d = data as Record<string, unknown>;
  const url = typeof d.url === 'string' ? d.url : '';
  if (url) {
    const route = adminUrlToRoute(url);
    if (route) return route;
  }
  const orderId = typeof d.relatedOrderId === 'string' ? d.relatedOrderId : typeof d.orderId === 'string' ? d.orderId : '';
  if (orderId && SAFE_ID.test(orderId)) return `/orders/${orderId}`;
  const screen = typeof d.screen === 'string' ? d.screen.toUpperCase() : '';
  const id = typeof d.id === 'string' ? d.id : '';
  if (screen === 'ORDER' && SAFE_ID.test(id)) return `/orders/${id}`;
  if (screen === 'PRODUCT' && SAFE_ID.test(id)) return `/products/${id}`;
  if (screen === 'CUSTOMER' && SAFE_ID.test(id)) return `/customers/${id}`;
  if (screen && FIXED_ROUTES[`/admin/${screen.toLowerCase()}`]) {
    return FIXED_ROUTES[`/admin/${screen.toLowerCase()}`] as string;
  }
  return '/notifications';
}

/** Extracts data from a notification response in a defensive way. */
export function extractNotificationResponseData(response: unknown): Record<string, unknown> | null {
  if (!response || typeof response !== 'object') return null;
  const r = response as Record<string, unknown>;
  const notification = r.notification as Record<string, unknown> | undefined;
  if (!notification || typeof notification !== 'object') return null;
  const request = (notification.request as Record<string, unknown> | undefined) || notification;
  const content = request.content as Record<string, unknown> | undefined;
  const data = content?.data;
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
}

export function extractNotificationResponseId(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null;
  const r = response as Record<string, unknown>;
  const notification = r.notification as Record<string, unknown> | undefined;
  if (!notification) return null;
  const request = (notification.request as Record<string, unknown> | undefined) || notification;
  const identifier = request.identifier;
  if (typeof identifier === 'string' && identifier) return identifier;
  const date = notification.date;
  return typeof date === 'number' || typeof date === 'string' ? String(date) : null;
}

/** Remembers recently handled response ids so a tap is never routed twice. */
export function createResponseDeduper(max = 50) {
  const seen = new Set<string>();
  const order: string[] = [];
  return {
    isDuplicate(id: string | null | undefined): boolean {
      if (!id) return false;
      if (seen.has(id)) return true;
      seen.add(id);
      order.push(id);
      if (order.length > max) {
        const oldest = order.shift();
        if (oldest) seen.delete(oldest);
      }
      return false;
    },
  };
}
