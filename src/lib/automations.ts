// Pure helpers for the automation engine (no database access).

export const AUTOMATION_TRIGGERS = [
  'NEW_ORDER_CREATED',
  'ORDER_DELIVERED',
  'PAYMENT_VERIFIED',
  'STOCK_BELOW_THRESHOLD',
  'DROP_LAUNCH_TIME_REACHED',
  'DISCOUNT_EXPIRED',
  'ORDER_CANCELLED',
] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const AUTOMATION_TRIGGER_LABELS: Record<string, string> = {
  NEW_ORDER_CREATED: 'إنشاء طلب جديد',
  ORDER_DELIVERED: 'تم توصيل الطلب',
  PAYMENT_VERIFIED: 'تأكيد الدفع',
  STOCK_BELOW_THRESHOLD: 'المخزون تحت الحد',
  DROP_LAUNCH_TIME_REACHED: 'إطلاق دروب',
  DISCOUNT_EXPIRED: 'انتهاء صلاحية خصم',
  ORDER_CANCELLED: 'إلغاء طلب',
};

export const AUTOMATION_ACTIONS = [
  'SEND_ADMIN_NOTIFICATION',
  'SEND_CUSTOMER_NOTIFICATION',
  'UPDATE_STOREFRONT_CONTENT',
  'ACTIVATE_DROP',
  'CLOSE_DROP',
  'SEND_LOW_STOCK_ALERT',
  'CREATE_INTERNAL_TASK',
] as const;
export type AutomationActionType = (typeof AUTOMATION_ACTIONS)[number];

export const AUTOMATION_ACTION_LABELS: Record<string, string> = {
  SEND_ADMIN_NOTIFICATION: 'إرسال إشعار للمشرف',
  SEND_CUSTOMER_NOTIFICATION: 'إرسال إشعار للعميل',
  UPDATE_STOREFRONT_CONTENT: 'تحديث محتوى المتجر',
  ACTIVATE_DROP: 'تفعيل دروب',
  CLOSE_DROP: 'إغلاق دروب',
  SEND_LOW_STOCK_ALERT: 'تنبيه مخزون منخفض',
  CREATE_INTERNAL_TASK: 'إنشاء مهمة داخلية',
};

export type AutomationAction = {
  type: AutomationActionType;
  title?: string;
  body?: string;
  message?: string;
  sectionKey?: string;
  subtitle?: string;
  visible?: boolean;
  dropId?: string;
  threshold?: number;
  notes?: string;
  dueInHours?: number;
};

export const AUTOMATION_CONDITION_KEYS = [
  'minTotal',
  'maxTotal',
  'paymentMethod',
  'orderStatus',
  'productId',
  'dropId',
  'customerTag',
] as const;

export type AutomationConditions = {
  minTotal?: number;
  maxTotal?: number;
  paymentMethod?: string;
  orderStatus?: string;
  productId?: string;
  dropId?: string;
  customerTag?: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text ? text.slice(0, max) : undefined;
}

export function validateAutomationRule(input: unknown): { ok: boolean; error?: string } {
  if (!isPlainObject(input)) return { ok: false, error: 'بيانات الأتمتة غير صالحة' };
  const name = cleanText(input.name, 101);
  if (!name || name.length > 100) return { ok: false, error: 'اسم الأتمتة يجب أن يكون بين 1 و 100 حرف' };
  const trigger = String(input.trigger || '').trim();
  if (!(AUTOMATION_TRIGGERS as readonly string[]).includes(trigger)) {
    return { ok: false, error: 'مُشغِّل غير معروف' };
  }

  if (input.conditions !== undefined && input.conditions !== null) {
    if (!isPlainObject(input.conditions)) return { ok: false, error: 'الشروط يجب أن تكون كائنًا' };
    const keys = Object.keys(input.conditions);
    const unknown = keys.filter((k) => !(AUTOMATION_CONDITION_KEYS as readonly string[]).includes(k));
    if (unknown.length) return { ok: false, error: `مفتاح شرط غير معروف: ${unknown.join(', ')}` };
    const c = input.conditions;
    for (const numKey of ['minTotal', 'maxTotal'] as const) {
      if (c[numKey] !== undefined && c[numKey] !== null) {
        const n = Number(c[numKey]);
        if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${numKey} يجب أن يكون رقمًا غير سالب` };
      }
    }
    for (const strKey of ['paymentMethod', 'orderStatus', 'productId', 'dropId', 'customerTag'] as const) {
      if (c[strKey] !== undefined && c[strKey] !== null && typeof c[strKey] !== 'string') {
        return { ok: false, error: `${strKey} يجب أن يكون نصًا` };
      }
    }
    if (Number.isFinite(Number(c.minTotal)) && Number.isFinite(Number(c.maxTotal)) && Number(c.minTotal) > Number(c.maxTotal)) {
      return { ok: false, error: 'minTotal يجب أن يكون أصغر من أو يساوي maxTotal' };
    }
  }

  const actions = input.actions;
  if (!Array.isArray(actions) || actions.length === 0) return { ok: false, error: 'أضف إجراءً واحدًا على الأقل' };
  if (actions.length > 10) return { ok: false, error: 'الحد الأقصى 10 إجراءات للأتمتة' };
  for (let i = 0; i < actions.length; i += 1) {
    const raw = actions[i];
    if (!isPlainObject(raw)) return { ok: false, error: `الإجراء #${i + 1} غير صالح` };
    const type = String(raw.type || '').trim();
    if (!(AUTOMATION_ACTIONS as readonly string[]).includes(type)) {
      return { ok: false, error: `نوع إجراء غير معروف: ${type || '—'}` };
    }
    switch (type) {
      case 'SEND_ADMIN_NOTIFICATION':
        if (raw.title !== undefined && (typeof raw.title !== 'string' || raw.title.trim().length > 120)) {
          return { ok: false, error: 'عنوان إشعار المشرف طويل جدًا (120 حرف)' };
        }
        if (raw.body !== undefined && (typeof raw.body !== 'string' || raw.body.trim().length > 500)) {
          return { ok: false, error: 'نص إشعار المشرف طويل جدًا (500 حرف)' };
        }
        break;
      case 'SEND_CUSTOMER_NOTIFICATION': {
        const message = cleanText(raw.message, 501);
        if (!message || message.length > 500) return { ok: false, error: 'نص إشعار العميل مطلوب (حتى 500 حرف)' };
        break;
      }
      case 'UPDATE_STOREFRONT_CONTENT': {
        const sectionKey = cleanText(raw.sectionKey, 81);
        if (!sectionKey) return { ok: false, error: 'مفتاح قسم المتجر (sectionKey) مطلوب' };
        if (raw.visible !== undefined && typeof raw.visible !== 'boolean') return { ok: false, error: 'visible يجب أن يكون true/false' };
        if (raw.title !== undefined && (typeof raw.title !== 'string' || raw.title.trim().length > 120)) {
          return { ok: false, error: 'عنوان القسم طويل جدًا (120 حرف)' };
        }
        if (raw.subtitle !== undefined && (typeof raw.subtitle !== 'string' || raw.subtitle.trim().length > 300)) {
          return { ok: false, error: 'العنوان الفرعي طويل جدًا (300 حرف)' };
        }
        break;
      }
      case 'ACTIVATE_DROP':
      case 'CLOSE_DROP':
        if (raw.dropId !== undefined && (typeof raw.dropId !== 'string' || raw.dropId.trim().length > 80)) {
          return { ok: false, error: 'معرّف الدروب غير صالح' };
        }
        break;
      case 'SEND_LOW_STOCK_ALERT':
        if (raw.threshold !== undefined && raw.threshold !== null) {
          const t = Number(raw.threshold);
          if (!Number.isFinite(t) || t < 0 || t > 9999) return { ok: false, error: 'حد المخزون غير صالح (0-9999)' };
        }
        break;
      case 'CREATE_INTERNAL_TASK': {
        const title = cleanText(raw.title, 161);
        if (!title || title.length > 160) return { ok: false, error: 'عنوان المهمة مطلوب (حتى 160 حرف)' };
        if (raw.notes !== undefined && (typeof raw.notes !== 'string' || raw.notes.trim().length > 2000)) {
          return { ok: false, error: 'ملاحظات المهمة طويلة جدًا (2000 حرف)' };
        }
        if (raw.dueInHours !== undefined && raw.dueInHours !== null) {
          const h = Number(raw.dueInHours);
          if (!Number.isFinite(h) || h < 0 || h > 8760) return { ok: false, error: 'dueInHours غير صالح (0-8760)' };
        }
        break;
      }
    }
  }
  return { ok: true };
}

function payloadProducts(payload: Record<string, unknown>): string[] {
  const ids: string[] = [];
  if (typeof payload.productId === 'string' && payload.productId) ids.push(payload.productId);
  if (Array.isArray(payload.items)) {
    for (const it of payload.items) {
      if (isPlainObject(it) && typeof it.productId === 'string' && it.productId) ids.push(it.productId);
    }
  }
  return ids;
}

/** Evaluates rule conditions against an event payload. Missing payload fields never match a condition. */
export function matchesAutomationConditions(conditions: unknown, payload: unknown): boolean {
  if (!isPlainObject(conditions)) return true;
  const keys = Object.keys(conditions).filter((k) => (AUTOMATION_CONDITION_KEYS as readonly string[]).includes(k));
  if (!keys.length) return true;
  const data = isPlainObject(payload) ? payload : {};

  const c = conditions as Record<string, unknown>;
  if (c.minTotal !== undefined && c.minTotal !== null) {
    const total = Number(data.total);
    if (!Number.isFinite(total) || total < Number(c.minTotal)) return false;
  }
  if (c.maxTotal !== undefined && c.maxTotal !== null) {
    const total = Number(data.total);
    if (!Number.isFinite(total) || total > Number(c.maxTotal)) return false;
  }
  if (c.paymentMethod) {
    if (String(data.paymentMethod || '').toUpperCase() !== String(c.paymentMethod).toUpperCase()) return false;
  }
  if (c.orderStatus) {
    const status = data.orderStatus ?? data.status;
    if (String(status || '').toUpperCase() !== String(c.orderStatus).toUpperCase()) return false;
  }
  if (c.productId) {
    if (!payloadProducts(data).includes(String(c.productId))) return false;
  }
  if (c.dropId) {
    const dropId = data.dropId ?? (isPlainObject(data.drop) ? data.drop.id : undefined);
    if (String(dropId || '') !== String(c.dropId)) return false;
  }
  if (c.customerTag) {
    const tag = String(c.customerTag).toLowerCase();
    const tags = Array.isArray(data.customerTags) ? data.customerTags.map((t) => String(t).toLowerCase()) : [];
    const single = typeof data.customerTag === 'string' ? data.customerTag.toLowerCase() : '';
    if (!tags.includes(tag) && single !== tag) return false;
  }
  return true;
}

export function automationDedupeKey(ruleId: string, eventKey: string): string {
  return `automation:${ruleId}:${eventKey}`;
}

/** Derives a stable event key when a caller only passes a payload. */
export function deriveEventKey(trigger: string, payload: unknown): string {
  const p = isPlainObject(payload) ? payload : {};
  switch (trigger) {
    case 'NEW_ORDER_CREATED':
      return `order.created:${String(p.orderId || 'unknown')}`;
    case 'ORDER_DELIVERED':
      return `order.delivered:${String(p.orderId || 'unknown')}`;
    case 'PAYMENT_VERIFIED':
      return `order.payment.verified:${String(p.orderId || 'unknown')}`;
    case 'ORDER_CANCELLED':
      return `order.cancelled:${String(p.orderId || 'unknown')}`;
    case 'DROP_LAUNCH_TIME_REACHED':
      return `drop.launched:${String(p.dropId || 'unknown')}`;
    case 'DISCOUNT_EXPIRED':
      return `discount.expired:${String(p.discountId || 'unknown')}`;
    case 'STOCK_BELOW_THRESHOLD':
      return `stock.low:${String(p.productId || 'unknown')}:${String(p.size || 'all')}:${new Date().toISOString().slice(0, 10)}`;
    default:
      return `${trigger}:${Date.now()}`;
  }
}
