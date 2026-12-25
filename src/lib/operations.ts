// Pure operations helpers: shipping labels, tracking URLs, advisory order risk,
// return/exchange transition rules, and idempotency key formats.
// No database access here — server-side orchestration lives in src/server/operations.ts.

export function escapeHtml(value: unknown): string {
  const s = String(value ?? '');
  return s
    .replace(/&/g, '&' + 'amp;')
    .replace(/</g, '&' + 'lt;')
    .replace(/>/g, '&' + 'gt;')
    .replace(/"/g, '&' + 'quot;')
    .replace(/'/g, '&' + '#39;');
}

export type LabelItem = { name: string; size: string; qty: number };

export type LabelInput = {
  orderNumber: string;
  createdAt: Date;
  customerName: string;
  phone: string;
  city: string;
  address: string;
  items: LabelItem[];
  providerName: string;
  trackingNumber?: string | null;
  codAmount: number;
  notes?: string | null;
};

/** Printable self-contained A6 shipping label. All values are escaped; no external assets. */
export function renderShippingLabelHtml(input: LabelInput): string {
  const e = escapeHtml;
  const date = input.createdAt instanceof Date ? input.createdAt : new Date(input.createdAt);
  const dateStr = Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 16).replace('T', ' ');
  const itemsHtml = (input.items || [])
    .map((it) => `<li>${e(it.name)} — ${e(it.size)} × ${e(it.qty)}</li>`)
    .join('');
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SNAKE Label ${e(input.orderNumber)}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Tahoma, Arial, sans-serif; background: #fff; color: #111; }
  .label { width: 105mm; min-height: 148mm; margin: 0 auto; padding: 8mm; border: 2px solid #111; }
  .head { display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid #111; padding-bottom: 8px; margin-bottom: 10px; }
  .brand { font-size: 26px; font-weight: 900; letter-spacing: 4px; }
  .brand-sub { font-size: 8px; letter-spacing: 2px; color: #555; }
  .num { text-align: left; font-size: 13px; font-weight: 700; }
  .row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; margin: 3px 0; }
  .row b { font-weight: 700; }
  .section { margin-top: 10px; border-top: 1px dashed #999; padding-top: 8px; }
  .cust-name { font-size: 16px; font-weight: 800; }
  .phone { font-size: 15px; font-weight: 700; direction: ltr; text-align: right; }
  .addr { font-size: 12px; line-height: 1.55; margin-top: 3px; }
  .items { font-size: 11.5px; padding-right: 16px; line-height: 1.7; margin-top: 4px; }
  .cod { margin-top: 10px; border: 2px solid #111; padding: 6px 8px; font-size: 15px; font-weight: 900; text-align: center; }
  .tracking { margin-top: 8px; font-size: 13px; text-align: center; letter-spacing: 1px; }
  .notes { margin-top: 6px; font-size: 10.5px; color: #444; }
  .provider { font-size: 11px; color: #555; text-align: center; margin-top: 6px; }
  .date { font-size: 10px; color: #666; }
  @media print { body { background: #fff; } .label { border-color: #000; } }
</style>
</head>
<body>
  <div class="label">
    <div class="head">
      <div>
        <div class="brand">SNAKE</div>
        <div class="brand-sub">STREETWEAR &mdash; CAIRO</div>
      </div>
      <div class="num">
        ${e(input.orderNumber)}<br>
        <span class="date">${e(dateStr)}</span>
      </div>
    </div>
    <div class="section">
      <div class="cust-name">${e(input.customerName)}</div>
      <div class="phone">${e(input.phone)}</div>
      <div class="addr">${e(input.city)} — ${e(input.address)}</div>
    </div>
    <div class="section">
      <b>المحتويات:</b>
      <ul class="items">${itemsHtml}</ul>
    </div>
    ${input.codAmount > 0 ? `<div class="cod">تحصيل عند الاستلام: ${e(input.codAmount.toLocaleString('en-EG'))} EGP</div>` : ''}
    ${input.trackingNumber ? `<div class="tracking">TRACKING: ${e(input.trackingNumber)}</div>` : ''}
    ${input.notes ? `<div class="notes">ملاحظات: ${e(input.notes)}</div>` : ''}
    <div class="provider">Carrier: ${e(input.providerName)}</div>
  </div>
</body>
</html>`;
}

/** Builds a tracking URL from a provider template; returns null for missing/invalid templates. */
export function trackingUrl(template: string | null | undefined, trackingNumber: string | null | undefined): string | null {
  if (!template || !trackingNumber) return null;
  const url = template.replace('{tracking}', encodeURIComponent(trackingNumber));
  if (!/^https?:\/\//i.test(url)) return null;
  return url;
}

export type OrderRiskInput = {
  orderTotal: number;
  paymentMethod: string;
  paymentStatus: string;
  customerOrdersCount: number;
  customerCancelledCount: number;
  customerReturnedCount: number;
  customerRefundedCount: number;
  customerUnpaidCount: number;
};

export type OrderRisk = { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH'; factors: string[] };

/**
 * Advisory order risk score — never auto-rejects or blocks an order.
 * Weights: new customer +10, COD +10, high value (>=5000) +15,
 * cancellation ratio > 0.3 +25, any return/refund +20, unpaid > 1 +15.
 * Capped at 100. LOW < 30, MEDIUM 30-59, HIGH >= 60.
 */
export function computeOrderRisk(input: OrderRiskInput): OrderRisk {
  let score = 0;
  const factors: string[] = [];

  if (input.customerOrdersCount <= 1) {
    score += 10;
    factors.push('عميل جديد (طلب أول)');
  }
  if (String(input.paymentMethod).toUpperCase() === 'COD') {
    score += 10;
    factors.push('دفع عند الاستلام (COD)');
  }
  if (Number(input.orderTotal) >= 5000) {
    score += 15;
    factors.push(`قيمة مرتفعة (${input.orderTotal.toLocaleString('en-EG')} EGP)`);
  }
  const orders = Math.max(0, Number(input.customerOrdersCount) || 0);
  const cancelled = Math.max(0, Number(input.customerCancelledCount) || 0);
  if (orders > 0 && cancelled / orders > 0.3) {
    score += 25;
    factors.push(`نسبة إلغاء مرتفعة (${cancelled}/${orders})`);
  }
  if ((Number(input.customerReturnedCount) || 0) > 0 || (Number(input.customerRefundedCount) || 0) > 0) {
    score += 20;
    factors.push('سجل مرتجعات أو استردادات سابق');
  }
  if ((Number(input.customerUnpaidCount) || 0) > 1) {
    score += 15;
    factors.push(`طلبات غير مدفوعة سابقة (${input.customerUnpaidCount})`);
  }

  score = Math.min(100, Math.max(0, score));
  const level: OrderRisk['level'] = score >= 60 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW';
  return { score, level, factors };
}

export type ReturnAction = 'approve' | 'reject' | 'receive' | 'complete' | 'cancel';

const RETURN_NEXT_STATUS: Record<string, Partial<Record<ReturnAction, string>>> = {
  REQUESTED: { approve: 'APPROVED', reject: 'REJECTED', cancel: 'CANCELLED' },
  APPROVED: { receive: 'RECEIVED', cancel: 'CANCELLED' },
  RECEIVED: { complete: 'COMPLETED' },
  COMPLETED: {},
  REJECTED: {},
  CANCELLED: {},
};

export function canTransitionReturn(status: string, action: ReturnAction): boolean {
  const map = RETURN_NEXT_STATUS[status];
  return Boolean(map && map[action]);
}

export function nextReturnStatus(status: string, action: ReturnAction): string | null {
  const map = RETURN_NEXT_STATUS[status];
  return (map && map[action]) || null;
}

export type ExchangeAction = 'approve' | 'ship' | 'complete' | 'cancel';

const EXCHANGE_NEXT_STATUS: Record<string, Partial<Record<ExchangeAction, string>>> = {
  REQUESTED: { approve: 'APPROVED', cancel: 'CANCELLED' },
  APPROVED: { ship: 'SHIPPED', cancel: 'CANCELLED' },
  SHIPPED: { complete: 'COMPLETED' },
  COMPLETED: {},
  CANCELLED: {},
};

export function canTransitionExchange(status: string, action: ExchangeAction): boolean {
  const map = EXCHANGE_NEXT_STATUS[status];
  return Boolean(map && map[action]);
}

export function nextExchangeStatus(status: string, action: ExchangeAction): string | null {
  const map = EXCHANGE_NEXT_STATUS[status];
  return (map && map[action]) || null;
}

// Idempotency keys — unique per (return/exchange, item) so repeated PATCH calls never double-apply.
export function returnRestockKey(returnId: string, orderItemId: number): string {
  return `return:${returnId}:${orderItemId}`;
}

export function returnRefundKey(returnId: string): string {
  return `return-refund:${returnId}`;
}

export function exchangeStockKey(exchangeId: string, itemRowId: string): string {
  return `exchange:${exchangeId}:${itemRowId}`;
}
