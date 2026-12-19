import crypto from 'crypto';
import { prisma } from '@/lib/db';
import { moneyText } from '@/lib/decimal';
import { decryptSecret } from '@/lib/secrets';
import { metaEnv, graphUrl, metaErrorSummary, metaGraphPostJson, type FetchLike } from '@/server/meta-api';
import { getMetaConnectionRow, getMetaPixelId } from '@/server/meta';

export type CapiOrder = {
  id: string;
  number: string;
  createdAt: Date;
  total: number;
  subtotal: number;
  shipping: number;
  discountAmount: number;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  fbp?: string | null;
  fbc?: string | null;
  items: Array<{
    productId: string;
    size: string;
    qty: number;
    price: number;
  }>;
};

export function normalizeEmail(value: string | null | undefined): string | null {
  const text = String(value || '').trim().toLowerCase();
  return text || null;
}

export function normalizePhone(value: string | null | undefined): string | null {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `20${digits.slice(1)}`;
  else if (!digits.startsWith('20') && digits.length === 10) digits = `20${digits}`;
  return digits || null;
}

export function normalizeNamePart(value: string | null | undefined): string | null {
  const text = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return text || null;
}

export function normalizeCity(value: string | null | undefined): string | null {
  return normalizeNamePart(value);
}

export function normalizeCountry(value: string | null | undefined): string | null {
  const text = String(value || '').trim().toLowerCase();
  return text || 'eg';
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashEmail(value: string | null | undefined): string | null {
  const normalized = normalizeEmail(value);
  return normalized ? sha256Hex(normalized) : null;
}

export function hashPhone(value: string | null | undefined): string | null {
  const normalized = normalizePhone(value);
  return normalized ? sha256Hex(normalized) : null;
}

export function hashNamePart(value: string | null | undefined): string | null {
  const normalized = normalizeNamePart(value);
  return normalized ? sha256Hex(normalized) : null;
}

export function hashCity(value: string | null | undefined): string | null {
  const normalized = normalizeCity(value);
  return normalized ? sha256Hex(normalized) : null;
}

export function hashCountry(value: string | null | undefined): string | null {
  const normalized = normalizeCountry(value);
  return normalized ? sha256Hex(normalized) : null;
}

export function splitCustomerName(name: string): { firstName: string | null; lastName: string | null } {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: null, lastName: null };
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
}

export function buildPurchaseEventPayload(
  order: CapiOrder,
  opts: { eventSourceUrl?: string | null; clientIpAddress?: string | null; clientUserAgent?: string | null } = {},
) {
  const { firstName, lastName } = splitCustomerName(order.customerName);
  const userData: Record<string, unknown> = {};
  const em = hashEmail(order.email);
  const ph = hashPhone(order.phone);
  const fn = hashNamePart(firstName);
  const ln = hashNamePart(lastName);
  const ct = hashCity(order.city);
  const country = hashCountry('eg');
  if (em) userData.em = [em];
  if (ph) userData.ph = [ph];
  if (fn) userData.fn = [fn];
  if (ln) userData.ln = [ln];
  if (ct) userData.ct = [ct];
  if (country) userData.country = [country];
  if (order.fbp) userData.fbp = String(order.fbp).slice(0, 160);
  if (order.fbc) userData.fbc = String(order.fbc).slice(0, 500);
  if (opts.clientIpAddress) userData.client_ip_address = String(opts.clientIpAddress).slice(0, 80);
  if (opts.clientUserAgent) userData.client_user_agent = String(opts.clientUserAgent).slice(0, 500);

  const byProduct = new Map<string, { id: string; quantity: number; item_price: string }>();
  let numItems = 0;
  for (const item of order.items) {
    numItems += item.qty;
    const current = byProduct.get(item.productId);
    if (current) {
      current.quantity += item.qty;
    } else {
      byProduct.set(item.productId, {
        id: item.productId,
        quantity: item.qty,
        item_price: moneyText(item.price),
      });
    }
  }
  const contents = [...byProduct.values()];
  const contentIds = [...byProduct.keys()];
  const siteUrl = metaEnv().siteUrl;

  return {
    event_name: 'Purchase',
    event_time: Math.floor(order.createdAt.getTime() / 1000),
    event_id: `purchase_${order.id}`,
    action_source: 'website',
    event_source_url: opts.eventSourceUrl || `${siteUrl}/checkout`,
    user_data: userData,
    custom_data: {
      currency: 'EGP',
      value: moneyText(order.total),
      content_type: 'product',
      content_ids: contentIds,
      contents,
      num_items: numItems,
      order_id: order.number,
    },
  };
}

async function resolveCapiToken(): Promise<{ token: string; source: 'stored' | 'env' | 'oauth' } | null> {
  const [row, env] = await Promise.all([getMetaConnectionRow(), Promise.resolve(metaEnv())]);
  if (row?.capiTokenEnc) {
    try {
      return { token: decryptSecret(row.capiTokenEnc), source: 'stored' };
    } catch {
      // Fall through to other configured token sources.
    }
  }
  if (env.capiEnvToken) return { token: env.capiEnvToken, source: 'env' };
  if (row?.accessTokenEnc && row.status === 'CONNECTED' && !(row.tokenExpiresAt && row.tokenExpiresAt.getTime() <= Date.now())) {
    try {
      return { token: decryptSecret(row.accessTokenEnc), source: 'oauth' };
    } catch {
      return null;
    }
  }
  return null;
}

export type PurchaseSendResult = {
  ok: boolean;
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  eventId: string;
  reason?: string;
  error?: string;
};

export function purchaseEventDedupeDecision(
  existing: { status: string; attempts: number } | null,
): 'SEND' | 'ALREADY_SENT' | 'RETRY_LIMIT' {
  if (existing?.status === 'SENT') return 'ALREADY_SENT';
  if (existing && existing.attempts >= 5) return 'RETRY_LIMIT';
  return 'SEND';
}

export async function sendPurchaseConversionForOrder(
  orderId: string,
  requestMeta: { clientIpAddress?: string | null; clientUserAgent?: string | null; eventSourceUrl?: string | null } = {},
  deps: { fetchImpl?: FetchLike; retryDelayMs?: number } = {},
): Promise<PurchaseSendResult> {
  const pixelId = await getMetaPixelId();
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) return { ok: false, status: 'SKIPPED', eventId: `purchase_${orderId}`, reason: 'order_not_found' };
  const eventId = `purchase_${order.id}`;
  if (!pixelId) {
    return { ok: false, status: 'SKIPPED', eventId, reason: 'pixel_not_configured' };
  }

  const existing = await prisma.metaConversionEvent.findUnique({ where: { eventId } });
  const dedupe = purchaseEventDedupeDecision(existing);
  if (dedupe === 'ALREADY_SENT') {
    return { ok: true, status: 'SENT', eventId, reason: 'duplicate_event_id_already_sent' };
  }
  if (dedupe === 'RETRY_LIMIT') {
    return { ok: false, status: 'FAILED', eventId, reason: 'retry_limit_reached', error: existing?.lastError || undefined };
  }

  const tokenInfo = await resolveCapiToken();
  if (!tokenInfo) {
    await prisma.metaConversionEvent.upsert({
      where: { eventId },
      create: {
        eventId,
        orderId: order.id,
        eventName: 'Purchase',
        status: 'FAILED',
        attempts: 0,
        lastError: 'capi_token_not_configured',
        eventTime: order.createdAt,
      },
      update: {
        status: 'FAILED',
        lastError: 'capi_token_not_configured',
        eventTime: order.createdAt,
      },
    });
    return { ok: false, status: 'FAILED', eventId, reason: 'capi_token_not_configured' };
  }

  const attempts = (existing?.attempts ?? 0) + 1;
  await prisma.metaConversionEvent.upsert({
    where: { eventId },
    create: {
      eventId,
      orderId: order.id,
      eventName: 'Purchase',
      status: 'PENDING',
      attempts,
      eventTime: order.createdAt,
    },
    update: {
      status: 'PENDING',
      attempts,
      lastError: null,
      eventTime: order.createdAt,
    },
  });

  const payload = buildPurchaseEventPayload(order, requestMeta);
  try {
    const url = `${graphUrl(`${pixelId}/events`)}?access_token=${encodeURIComponent(tokenInfo.token)}`;
    const result = await metaGraphPostJson<{ events_received?: number; messages?: string[]; fbtrace_id?: string }>(
      url,
      { data: [payload] },
      { fetchImpl: deps.fetchImpl, retryDelayMs: deps.retryDelayMs },
    );
    if (typeof result.events_received === 'number' && result.events_received < 1) {
      throw new Error('Meta CAPI لم يستلم الحدث');
    }
    await prisma.metaConversionEvent.update({
      where: { eventId },
      data: { status: 'SENT', sentAt: new Date(), lastError: null },
    });
    return { ok: true, status: 'SENT', eventId };
  } catch (error) {
    const summary = metaErrorSummary(error);
    await prisma.metaConversionEvent.update({
      where: { eventId },
      data: { status: 'FAILED', lastError: summary.message },
    });
    return { ok: false, status: 'FAILED', eventId, error: summary.message };
  }
}

export async function retryFailedMetaConversions(limit = 10) {
  const events = await prisma.metaConversionEvent.findMany({
    where: { status: 'FAILED', attempts: { lt: 5 }, orderId: { not: null } },
    orderBy: { updatedAt: 'asc' },
    take: Math.max(1, Math.min(50, limit)),
  });
  const results: PurchaseSendResult[] = [];
  for (const event of events) {
    if (!event.orderId) continue;
    results.push(await sendPurchaseConversionForOrder(event.orderId));
  }
  return {
    attempted: results.length,
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  };
}

export async function getRecentConversionEvents(limit = 12) {
  return prisma.metaConversionEvent.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, Math.min(50, limit)),
    select: {
      id: true,
      eventId: true,
      orderId: true,
      eventName: true,
      status: true,
      attempts: true,
      lastError: true,
      eventTime: true,
      sentAt: true,
      createdAt: true,
    },
  });
}
