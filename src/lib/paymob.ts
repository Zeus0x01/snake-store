import crypto from 'crypto';

const BASE = 'https://accept.paymob.com/api';

type PaymobOrderInput = {
  orderNumber: string;
  amountCents: number;
  customer: { name: string; phone: string; email?: string | null; city: string; address: string };
  items: { name: string; price: number; qty: number }[];
};

export function paymobEnabled() {
  return Boolean(
    process.env.PAYMOB_API_KEY && process.env.PAYMOB_INTEGRATION_ID && process.env.PAYMOB_IFRAME_ID
  );
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Paymob ${path} ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

export async function createPaymobPayment(input: PaymobOrderInput) {
  if (!paymobEnabled()) return null;

  const auth = await post<{ token: string }>('/auth/tokens', {
    api_key: process.env.PAYMOB_API_KEY,
  });

  const [first, ...rest] = input.customer.name.trim().split(/\s+/);
  const last = rest.join(' ') || first;

  const order = await post<{ id: number }>('/ecommerce/orders', {
    auth_token: auth.token,
    delivery_needed: 'false',
    amount_cents: input.amountCents,
    currency: 'EGP',
    merchant_order_id: input.orderNumber,
    items: input.items.map((it) => ({
      name: it.name,
      amount_cents: it.price * 100,
      quantity: it.qty,
    })),
  });

  const key = await post<{ token: string }>('/acceptance/payment_keys', {
    auth_token: auth.token,
    amount_cents: input.amountCents,
    expiration: 3600,
    order_id: order.id,
    currency: 'EGP',
    integration_id: Number(process.env.PAYMOB_INTEGRATION_ID),
    billing_data: {
      first_name: first || 'SNAKE',
      last_name: last || 'CUSTOMER',
      phone_number: input.customer.phone,
      email: input.customer.email || 'customer@snake.local',
      street: input.customer.address,
      building: 'NA',
      floor: 'NA',
      apartment: 'NA',
      city: input.customer.city,
      state: input.customer.city,
      country: 'EG',
      postal_code: 'NA',
      shipping_method: 'NA',
    },
  });

  return {
    paymobOrderId: String(order.id),
    iframeUrl: `${BASE}/acceptance/iframes/${process.env.PAYMOB_IFRAME_ID}?payment_token=${key.token}`,
  };
}

const HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
];

function read(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

export function verifyPaymobHmac(obj: Record<string, unknown>, hmac: string) {
  const secret = process.env.PAYMOB_HMAC_SECRET;
  if (!secret || !hmac) return false;
  const raw = HMAC_FIELDS.map((f) => {
    const v = read(obj, f);
    return v === true ? 'true' : v === false ? 'false' : v == null ? '' : String(v);
  }).join('');
  const digest = crypto.createHmac('sha512', secret).update(raw).digest('hex');
  const a = Buffer.from(digest);
  const b = Buffer.from(hmac);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
