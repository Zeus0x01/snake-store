// Pure permission-based navigation visibility helpers.

export type TabKey = 'index' | 'orders' | 'products' | 'inventory' | 'more';

const has = (permissions: string[], perm: string) => permissions.includes(perm);

export function canSeeTab(tab: TabKey, permissions: string[]): boolean {
  if (has(permissions, 'admin.full') || has(permissions, '*')) return true;
  switch (tab) {
    case 'index':
      return has(permissions, 'overview.view');
    case 'orders':
      return has(permissions, 'orders.view');
    case 'products':
      return has(permissions, 'products.view');
    case 'inventory':
      return has(permissions, 'inventory.view');
    case 'more':
      return true;
    default:
      return false;
  }
}

export function canSeeModule(route: string, permissions: string[]): boolean {
  if (has(permissions, 'admin.full') || has(permissions, '*')) return true;
  switch (route) {
    case 'customers':
      return has(permissions, 'customers.view');
    case 'finance':
      return has(permissions, 'finance.view');
    case 'marketing':
      return has(permissions, 'meta.view');
    case 'drops':
      return has(permissions, 'drops.manage');
    case 'store-control':
      return has(permissions, 'store.control') || has(permissions, 'settings.manage');
    case 'notifications':
      return has(permissions, 'notifications.view');
    case 'automations':
      return has(permissions, 'automation.view') || has(permissions, 'automation.manage');
    case 'operations':
      return has(permissions, 'operations.manage') || has(permissions, 'orders.view');
    case 'settings':
      return true;
    default:
      return false;
  }
}

/** Selects the first tab the admin is allowed to see (used after login). */
export function firstAllowedTab(permissions: string[]): TabKey {
  const tabs: TabKey[] = ['index', 'orders', 'products', 'inventory', 'more'];
  return tabs.find((t) => canSeeTab(t, permissions)) || 'more';
}
