export const ROLES = ['OWNER', 'MANAGER', 'CONTENT_EDITOR', 'ORDER_STAFF'] as const;
export type AdminRole = (typeof ROLES)[number];

export const PERMISSIONS = [
  'overview.view',
  'analytics.view',
  'orders.view',
  'orders.edit',
  'products.view',
  'products.edit',
  'inventory.view',
  'inventory.edit',
  'customers.view',
  'customers.edit',
  'discounts.manage',
  'collections.manage',
  'content.view',
  'content.edit',
  'drops.manage',
  'lookbooks.manage',
  'media.manage',
  'settings.manage',
  'notifications.view',
  'activity.view',
  'users.manage',
  'finance.view',
  'finance.expenses',
  'finance.capital',
  'finance.export',
  'finance.manage',
  'meta.view',
  'meta.manage',
  'store.control',
  'scheduler.manage',
  'automation.view',
  'automation.manage',
  'integrations.view',
  'integrations.manage',
  'operations.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL: Permission[] = [...PERMISSIONS];

const ROLE_PERMISSIONS: Record<AdminRole, Permission[]> = {
  OWNER: ALL,
  MANAGER: [
    'overview.view',
    'analytics.view',
    'orders.view',
    'orders.edit',
    'products.view',
    'products.edit',
    'inventory.view',
    'inventory.edit',
    'customers.view',
    'customers.edit',
    'discounts.manage',
    'collections.manage',
    'content.view',
    'content.edit',
    'media.manage',
    'activity.view',
    'notifications.view',
    'finance.view',
    'finance.expenses',
    'finance.capital',
    'finance.export',
    'finance.manage',
    'meta.view',
    'meta.manage',
    'store.control',
    'scheduler.manage',
    'automation.view',
    'automation.manage',
    'integrations.view',
    'integrations.manage',
    'operations.manage',
  ],
  CONTENT_EDITOR: [
    'overview.view',
    'content.view',
    'content.edit',
    'collections.manage',
    'drops.manage',
    'lookbooks.manage',
    'media.manage',
    'notifications.view',
  ],
  ORDER_STAFF: [
    'overview.view',
    'orders.view',
    'orders.edit',
    'customers.view',
    'products.view',
    'inventory.view',
    'notifications.view',
  ],
};

export function isRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function permissionsFor(role: string): Permission[] {
  return ROLE_PERMISSIONS[(isRole(role) ? role : 'ORDER_STAFF') as AdminRole] || [];
}

export function hasPermission(role: string, permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}

export function roleLabel(role: string): string {
  switch (role) {
    case 'OWNER':
      return 'المالك';
    case 'MANAGER':
      return 'مدير';
    case 'CONTENT_EDITOR':
      return 'محرر محتوى';
    case 'ORDER_STAFF':
      return 'موظف طلبات';
    default:
      return role;
  }
}
