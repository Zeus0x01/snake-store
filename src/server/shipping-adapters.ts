/**
 * Shipping carrier adapter contract.
 *
 * The ShippingProvider table already stores encrypted API credentials, API base
 * URL, mode (MANUAL | API), and a tracking URL template. To add a carrier later
 * (Bosta, Aramex, Mersal, etc.), implement this interface and register it with
 * `registerShippingAdapter`. Shipment creation, tracking sync and webhook
 * handling can then call the adapter without changing the admin or checkout UI.
 */

export type ShippingAddress = {
  name: string;
  phone: string;
  city: string;
  address: string;
  notes?: string | null;
};

export type ShippingItem = {
  name: string;
  size: string;
  qty: number;
};

export type CreateShipmentInput = {
  orderNumber: string;
  address: ShippingAddress;
  items: ShippingItem[];
  codAmount: number;
  provider: {
    code: string;
    apiBaseUrl: string | null;
    apiKey?: string | null;
    apiSecret?: string | null;
  };
};

export type ShippingShipment = {
  trackingNumber: string;
  trackingUrl?: string | null;
  status: string;
  raw?: unknown;
};

export type ShippingTrackingEvent = {
  status: string;
  note?: string | null;
  at: string;
};

export type ShippingTrackingResult = {
  status: string;
  events: ShippingTrackingEvent[];
  raw?: unknown;
};

export interface ShippingAdapter {
  code: string;
  name: string;
  createShipment(input: CreateShipmentInput): Promise<ShippingShipment>;
  track(input: { trackingNumber: string; provider: CreateShipmentInput['provider'] }): Promise<ShippingTrackingResult>;
  cancel?(input: { trackingNumber: string; provider: CreateShipmentInput['provider'] }): Promise<void>;
  /** Optional webhook verifier; return true only for authentic requests. */
  verifyWebhook?(rawBody: string, signature: string | null, provider: CreateShipmentInput['provider']): boolean;
}

const adapters = new Map<string, ShippingAdapter>();

export function normalizeShippingCode(code: string): string {
  return String(code || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-');
}

export function registerShippingAdapter(adapter: ShippingAdapter): void {
  adapters.set(normalizeShippingCode(adapter.code), adapter);
}

export function getShippingAdapter(code: string): ShippingAdapter | null {
  return adapters.get(normalizeShippingCode(code)) || null;
}

export function listShippingAdapters(): string[] {
  return [...adapters.keys()];
}

export function providerApiReady(provider: {
  mode: string;
  apiBaseUrl: string | null;
  apiKeyEnc?: string | null;
}): boolean {
  return provider.mode === 'API' && Boolean(provider.apiBaseUrl && provider.apiKeyEnc);
}

export function shippingStatusLabel(status: string): string {
  const key = String(status || '').trim().toUpperCase();
  const labels: Record<string, string> = {
    CREATED: 'تم إنشاء الشحنة',
    PICKED_UP: 'تم استلام الشحنة من المتجر',
    IN_TRANSIT: 'الشحنة في الطريق',
    OUT_FOR_DELIVERY: 'خارج للتوصيل',
    DELIVERED: 'تم التوصيل',
    FAILED: 'محاولة توصيل غير ناجحة',
    RETURNED: 'مرتجعة للمتجر',
    CANCELLED: 'ملغية',
  };
  return labels[key] || status || 'قيد التحديث';
}
