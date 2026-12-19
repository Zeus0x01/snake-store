export const EXPENSE_CATEGORIES = [
  'MANUFACTURING',
  'MARKETING',
  'SHIPPING',
  'PACKAGING',
  'SALARIES',
  'SOFTWARE',
  'PHOTOGRAPHY',
  'CONTENT_PRODUCTION',
  'MAINTENANCE',
  'OTHER',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  MANUFACTURING: 'تصنيع إضافي (غير تكلفة المخزون)',
  MARKETING: 'تسويق وإعلان',
  SHIPPING: 'شحن',
  PACKAGING: 'تغليف',
  SALARIES: 'رواتب',
  SOFTWARE: 'برمجيات واشتراكات',
  PHOTOGRAPHY: 'تصوير',
  CONTENT_PRODUCTION: 'إنتاج محتوى',
  MAINTENANCE: 'صيانة',
  OTHER: 'أخرى',
};

export const CAPITAL_TYPES = ['INITIAL_CAPITAL', 'ADDITIONAL_CAPITAL', 'WITHDRAWAL', 'INVENTORY_INVESTMENT'] as const;
export type CapitalType = (typeof CAPITAL_TYPES)[number];

export const CAPITAL_TYPE_LABELS: Record<string, string> = {
  INITIAL_CAPITAL: 'رأس المال الأولي',
  ADDITIONAL_CAPITAL: 'ضخ رأس مال إضافي',
  WITHDRAWAL: 'مسحوبات المالك',
  INVENTORY_INVESTMENT: 'استثمار في المخزون',
};

export const CAPITAL_INFLOW_TYPES: string[] = ['INITIAL_CAPITAL', 'ADDITIONAL_CAPITAL'];
export const CAPITAL_OUTFLOW_TYPES: string[] = ['WITHDRAWAL', 'INVENTORY_INVESTMENT'];

export const AD_PLATFORMS = ['MANUAL', 'META', 'GOOGLE', 'TIKTOK', 'INSTAGRAM', 'OTHER'] as const;
export const AD_PLATFORM_LABELS: Record<string, string> = {
  MANUAL: 'إدخال يدوي',
  META: 'Meta',
  GOOGLE: 'Google',
  TIKTOK: 'TikTok',
  INSTAGRAM: 'Instagram',
  OTHER: 'أخرى',
};

export const FINANCE_REPORTS = [
  'monthly_pnl',
  'revenue',
  'expenses',
  'marketing',
  'inventory',
  'cashflow',
  'capital',
] as const;
export type FinanceReportType = (typeof FINANCE_REPORTS)[number];

export const FINANCE_REPORT_LABELS: Record<string, string> = {
  monthly_pnl: 'الأرباح والخسائر الشهرية',
  revenue: 'تقرير الإيرادات',
  expenses: 'تقرير المصروفات',
  marketing: 'تقرير أداء التسويق',
  inventory: 'تقييم المخزون',
  cashflow: 'تقرير التدفق النقدي',
  capital: 'حركة رأس المال',
};

export const REVERSED_ORDER_STATUSES = ['CANCELLED', 'RETURNED', 'REFUNDED'];
export const CONFIRMED_ORDER_STATUSES = ['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export const META_TRACKED_SOURCES = ['facebook', 'meta', 'fb', 'instagram', 'ig'];
