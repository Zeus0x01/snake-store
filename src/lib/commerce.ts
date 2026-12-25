import { egp, type ShippingConfig } from './money';

/**
 * Storefront-facing commerce configuration.
 * Values are resolved on the server from the same DB settings and capability
 * checks used by checkout / order creation, so cart, PDP and drawer copy can
 * never drift from what checkout actually offers.
 */
export type CommerceConfig = {
  shipping: ShippingConfig;
  instapayEnabled: boolean;
  codEnabled: boolean;
  checkoutNote: string;
  shippingInfo: string;
};

export type PaymentFlags = {
  instapayEnabled: boolean;
  codEnabled: boolean;
};

export function paymentSummary({ instapayEnabled, codEnabled }: PaymentFlags): string {
  if (instapayEnabled && codEnabled) return 'الدفع عبر InstaPay أو الدفع عند الاستلام.';
  if (instapayEnabled) {
    return 'الدفع عبر InstaPay فقط. يبقى الطلب بحالة «بانتظار الدفع» حتى نراجع التحويل ونؤكده يدويًا.';
  }
  if (codEnabled) return 'الدفع عند الاستلام متاح حاليًا.';
  return 'الدفع غير متاح حاليًا — تواصل معنا عبر واتساب.';
}

export function paymentShortEn({ instapayEnabled, codEnabled }: PaymentFlags): string {
  if (instapayEnabled && codEnabled) return 'INSTAPAY + COD';
  if (instapayEnabled) return 'INSTAPAY ONLY';
  if (codEnabled) return 'CASH ON DELIVERY';
  return 'PAYMENT PAUSED';
}

export function paymentShortAr({ instapayEnabled, codEnabled }: PaymentFlags): string {
  if (instapayEnabled && codEnabled) return 'InstaPay أو الدفع عند الاستلام';
  if (instapayEnabled) return 'InstaPay';
  if (codEnabled) return 'الدفع عند الاستلام';
  return 'غير متاح حاليًا';
}

export function shippingSummary({ cairo, other, freeOver }: ShippingConfig): string {
  const base = `الشحن: القاهرة ${egp(cairo)} · باقي المحافظات ${egp(other)}`;
  if (freeOver <= 0) return `${base} · الشحن مجاني على جميع الطلبات.`;
  return `${base} · مجاني للطلبات من ${egp(freeOver)}.`;
}

export type FreeShippingState = {
  free: boolean;
  remaining: number;
  progress: number;
  message: string;
};

export function freeShippingState(subtotal: number, { freeOver }: ShippingConfig): FreeShippingState {
  if (freeOver <= 0) {
    return { free: true, remaining: 0, progress: 100, message: 'الشحن مجاني على هذا الطلب.' };
  }
  const free = subtotal >= freeOver;
  const remaining = free ? 0 : Math.max(0, freeOver - Math.max(0, subtotal));
  const progress = Math.min(100, Math.max(0, (Math.max(0, subtotal) / freeOver) * 100));
  return {
    free,
    remaining,
    progress,
    message: free
      ? 'الشحن مجاني على هذا الطلب.'
      : `متبقٍ ${egp(remaining)} للحصول على شحن مجاني.`,
  };
}
