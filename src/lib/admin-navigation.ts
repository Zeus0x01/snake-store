export type NavItem = {
  href: string;
  label: string;
  icon: string;
  permission?: string;
  exact?: boolean;
};

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'OVERVIEW',
    items: [
      { href: '/admin', label: 'لوحة التحكم', icon: '▦', permission: 'overview.view', exact: true },
      { href: '/admin/analytics', label: 'التحليلات الحية', icon: '↗', permission: 'analytics.view' },
    ],
  },
  {
    label: 'COMMERCE',
    items: [
      { href: '/admin/orders', label: 'الطلبات', icon: '▤', permission: 'orders.view' },
      { href: '/admin/products', label: 'المنتجات', icon: '◫', permission: 'products.view' },
      { href: '/admin/collections', label: 'المجموعات', icon: '❖', permission: 'collections.manage' },
      { href: '/admin/inventory', label: 'المخزون', icon: '▣', permission: 'inventory.view' },
      { href: '/admin/customers', label: 'العملاء', icon: '☺', permission: 'customers.view' },
      { href: '/admin/abandoned-carts', label: 'السلال المتروكة', icon: '▢', permission: 'customers.view' },
      { href: '/admin/discounts', label: 'الكوبونات', icon: '◇', permission: 'discounts.manage' },
      { href: '/admin/newsletter', label: 'النشرة البريدية', icon: '✉', permission: 'customers.view' },
      { href: '/admin/operations', label: 'التشغيل والشحن', icon: '⇌', permission: 'orders.view' },
    ],
  },
  {
    label: 'BRAND & RELEASES',
    items: [
      { href: '/admin/drops', label: 'الدروب والإصدارات', icon: '✦', permission: 'drops.manage' },
      { href: '/admin/scheduler', label: 'جدولة الإطلاق', icon: '◷', permission: 'scheduler.manage' },
      { href: '/admin/content', label: 'محرر المتجر', icon: '✎', permission: 'content.view' },
      { href: '/admin/media', label: 'مكتبة الوسائط', icon: '▧', permission: 'media.manage' },
      { href: '/admin/lookbooks', label: 'اللوك بوك', icon: '◧', permission: 'lookbooks.manage' },
    ],
  },
  {
    label: 'BUSINESS',
    items: [
      { href: '/admin/finance', label: 'المالية', icon: '₤', permission: 'finance.view' },
      { href: '/admin/marketing', label: 'التسويق وإعلانات Meta', icon: '◎', permission: 'meta.view' },
      { href: '/admin/finance?tab=reports', label: 'التقارير', icon: '▥', permission: 'finance.view' },
      { href: '/admin/automations', label: 'الأتمتة', icon: '⚡', permission: 'automation.view' },
    ],
  },
  {
    label: 'CONTROL',
    items: [
      { href: '/admin/store-control', label: 'التحكم في المتجر', icon: '⊘', permission: 'store.control' },
      { href: '/admin/notifications', label: 'الإشعارات', icon: '◉', permission: 'notifications.view' },
      { href: '/admin/integrations', label: 'التكاملات', icon: '⇄', permission: 'integrations.view' },
      { href: '/admin/tasks', label: 'المهام الداخلية', icon: '☑', permission: 'orders.view' },
      { href: '/admin/settings', label: 'الإعدادات', icon: '⚙', permission: 'settings.manage' },
      { href: '/admin/activity', label: 'سجل النشاط', icon: '≡', permission: 'activity.view' },
    ],
  },
];

/** Four primary destinations + the More button rendered by AdminShell = 5 mobile tabs. */
export const MOBILE_NAV: NavItem[] = [
  { href: '/admin', label: 'الرئيسية', icon: '▦', permission: 'overview.view', exact: true },
  { href: '/admin/orders', label: 'الطلبات', icon: '▤', permission: 'orders.view' },
  { href: '/admin/products', label: 'المنتجات', icon: '◫', permission: 'products.view' },
  { href: '/admin/content', label: 'المحتوى', icon: '✎', permission: 'content.view' },
];

export function isTaskRoute(pathname: string): boolean {
  return (
    /^\/admin\/(orders|customers)\/[^/]+$/.test(pathname) ||
    /^\/admin\/content\/[^/]+$/.test(pathname)
  );
}

export function taskParentHref(pathname: string): string {
  if (/^\/admin\/orders\/[^/]+$/.test(pathname)) return '/admin/orders';
  if (/^\/admin\/customers\/[^/]+$/.test(pathname)) return '/admin/customers';
  if (/^\/admin\/content\/[^/]+$/.test(pathname)) return '/admin/content';
  return '';
}

export function pageTitle(pathname: string) {
  if (pathname === '/admin') return 'لوحة التحكم';
  if (/^\/admin\/orders\/[^/]+$/.test(pathname)) return 'تفاصيل الطلب';
  if (/^\/admin\/customers\/[^/]+$/.test(pathname)) return 'ملف العميل';
  if (/^\/admin\/content\/[^/]+$/.test(pathname)) return 'محرر القسم';
  const all = NAV_GROUPS.flatMap((g) => g.items);
  const pathOnly = (href: string) => href.split('?')[0];
  const found = all
    .filter((i) => {
      const href = pathOnly(i.href);
      return !i.exact && (pathname === href || pathname.startsWith(`${href}/`));
    })
    .sort((a, b) => pathOnly(b.href).length - pathOnly(a.href).length)[0];
  if (found) return found.label;
  return 'لوحة التحكم';
}
