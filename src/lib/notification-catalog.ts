export type NotificationEventOption = {
  type: string;
  label: string;
  description: string;
  category: string;
};

/** Events exposed in the admin push-preferences UI. Order matters for display. */
export const NOTIFICATION_EVENT_OPTIONS: NotificationEventOption[] = [
  {
    type: 'NEW_ORDER',
    label: 'طلب جديد',
    description: 'عند إنشاء طلب جديد من المتجر.',
    category: 'orders',
  },
  {
    type: 'PAYMENT_SUBMITTED',
    label: 'إثبات دفع جديد',
    description: 'عند إرسال العميل بيانات أو صورة تحويل.',
    category: 'payments',
  },
  {
    type: 'PAYMENT_VERIFICATION_REQUIRED',
    label: 'دفع يحتاج مراجعة',
    description: 'عند بدء مراجعة دفع طلب.',
    category: 'payments',
  },
  {
    type: 'ORDER_CANCELLED',
    label: 'إلغاء طلب',
    description: 'عند إلغاء طلب من اللوحة.',
    category: 'orders',
  },
  {
    type: 'LOW_STOCK',
    label: 'مخزون منخفض',
    description: 'عند وصول مخزون منتج إلى الحد الأدنى.',
    category: 'inventory',
  },
  {
    type: 'OUT_OF_STOCK',
    label: 'نفاد المخزون',
    description: 'عند نفاد مخزون مقاس منتج.',
    category: 'inventory',
  },
  {
    type: 'ORDER_REQUIRES_ATTENTION',
    label: 'طلب يحتاج انتباه',
    description: 'عند فشل/رفض الدفع أو تسجيل مرتجع.',
    category: 'orders',
  },
];

export const PUSH_SOUND_PREF_KEY = '_SOUND';
export const PUSH_PREFERENCE_KEYS = [...NOTIFICATION_EVENT_OPTIONS.map((e) => e.type), PUSH_SOUND_PREF_KEY];

export const NOTIFICATION_CATEGORY_LABELS: Record<string, string> = {
  orders: 'الطلبات',
  payments: 'المدفوعات',
  inventory: 'المخزون',
  system: 'النظام',
  content: 'المحتوى',
};

export function notificationTypeLabel(type: string) {
  return NOTIFICATION_EVENT_OPTIONS.find((e) => e.type === type)?.label || type;
}

export function isConfigurablePreferenceKey(type: string) {
  return PUSH_PREFERENCE_KEYS.includes(type);
}
