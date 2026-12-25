export type PaymentReceiptReason =
  | 'AMOUNT_MISSING' | 'AMOUNT_MISMATCH' | 'RECIPIENT_UNVERIFIED'
  | 'DATE_MISSING' | 'DATE_OUT_OF_RANGE';

export type PaymentReceiptChecks = { amount: boolean; recipient: boolean; date: boolean };

export type PaymentReceiptExtraction = { amount: number | null; date: string | null; reference: string | null };

export type PaymentReceiptEvaluation = {
  decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW';
  checks: PaymentReceiptChecks;
  extracted: PaymentReceiptExtraction;
  reasons: PaymentReceiptReason[];
};

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeOcrText(raw: string): string {
  let s = String(raw ?? '');
  for (let i = 0; i < 10; i++) {
    s = s.split(ARABIC_INDIC[i]).join(String(i));
    s = s.split(EASTERN_ARABIC[i]).join(String(i));
  }
  s = s.replace(/٫/g, '.').replace(/٬/g, ',');
  s = s.replace(/ـ/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function normalizeRecipientText(v: string): string {
  let s = String(v ?? '').toLowerCase();
  s = s.replace(/[\u064B-\u065F\u0670]/g, '');
  s = s.replace(/ـ/g, '');
  s = s.replace(/[\u200B-\u200D\uFEFF]/g, '');
  s = s.replace(/\s+/g, '');
  s = s.replace(/[أإآ]/g, 'ا');
  s = s.replace(/ى/g, 'ي');
  s = s.replace(/ة/g, 'ه');
  return s;
}

// Cairo offset helpers
function cairoOffsetMs(date: Date): number {
  // returns offset in ms to add to UTC to get Cairo wall time? We compute by formatting.
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '0';
  const y = Number(get('year'));
  const mo = Number(get('month'));
  const d = Number(get('day'));
  const h = Number(get('hour'));
  const mi = Number(get('minute'));
  const se = Number(get('second'));
  const cairoWall = Date.UTC(y, mo - 1, d, h, mi, se);
  return cairoWall - date.getTime();
}

function cairoLocalToUtc(y: number, mo: number, d: number, h: number, mi: number, se: number = 0): Date {
  // iterate offset
  let utc = Date.UTC(y, mo - 1, d, h, mi, se);
  for (let i = 0; i < 3; i++) {
    const off = cairoOffsetMs(new Date(utc));
    const newUtc = Date.UTC(y, mo - 1, d, h, mi, se) - off;
    if (newUtc === utc) break;
    utc = newUtc;
  }
  return new Date(utc);
}

function cairoDayString(date: Date): string {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(date); // YYYY-MM-DD
}

function validDateParts(y: number, mo: number, d: number, h?: number, mi?: number): boolean {
  if (mo < 1 || mo > 12) return false;
  if (d < 1 || d > 31) return false;
  if (h !== undefined && (h < 0 || h > 23)) return false;
  if (mi !== undefined && (mi < 0 || mi > 59)) return false;
  // calendar validity
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return false;
  return true;
}

type ParsedDate = { token: string; utc: Date; hasTime: boolean };

function parseDates(text: string): ParsedDate[] {
  const results: ParsedDate[] = [];
  // ISO: 2026-12-24 or 2026/12/24 or 2026.12.24
  const isoRe = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = isoRe.exec(text)) !== null) {
    const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
    if (!validDateParts(y, mo, d)) continue;
    // look for time immediately after
    const after = text.slice(m.index + m[0].length);
    const timeMatch = after.match(/^\s*(?:T|الساعة)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?/i);
    let h: number | undefined; let mi: number | undefined; let hasTime = false;
    let token = m[0];
    if (timeMatch) {
      h = Number(timeMatch[1]); mi = Number(timeMatch[2]);
      const ampm = (timeMatch[3] || '').toLowerCase();
      if (ampm === 'pm' || ampm === 'م') { if (h < 12) h += 12; }
      if (ampm === 'am' || ampm === 'ص') { if (h === 12) h = 0; }
      if (h > 23 || (mi ?? 0) > 59) { h = undefined; mi = undefined; }
      else { hasTime = true; token = m[0] + timeMatch[0]; }
    }
    if (h === undefined) {
      const utc = cairoLocalToUtc(y, mo, d, 0, 0, 0);
      // date-only: we still create a utc midnight placeholder? We'll handle separately by hasTime false.
      results.push({ token, utc, hasTime: false });
    } else {
      const utc = cairoLocalToUtc(y, mo, d, h, mi ?? 0, 0);
      results.push({ token, utc, hasTime: true });
    }
  }

  // DMY: dd/mm/yyyy etc
  const dmyRe = /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/g;
  while ((m = dmyRe.exec(text)) !== null) {
    const a = Number(m[1]); const b = Number(m[2]); const y = Number(m[3]);
    const after = text.slice(m.index + m[0].length);
    const timeMatch = after.match(/^\s*(?:T|الساعة)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?/i);
    let h: number | undefined; let mi: number | undefined; let hasTime = false;
    let token = m[0];
    if (timeMatch) {
      h = Number(timeMatch[1]); mi = Number(timeMatch[2]);
      const ampm = (timeMatch[3] || '').toLowerCase();
      if (ampm === 'pm' || ampm === 'م') { if (h < 12) h += 12; }
      if (ampm === 'am' || ampm === 'ص') { if (h === 12) h = 0; }
      if (h > 23 || (mi ?? 0) > 59) { h = undefined; mi = undefined; }
      else { hasTime = true; token = m[0] + timeMatch[0]; }
    }
    // try dd/mm and mm/dd
    const candidates: { mo: number; d: number }[] = [];
    if (validDateParts(y, b, a)) candidates.push({ mo: b, d: a }); // dd=a, mm=b
    if (a !== b && validDateParts(y, a, b)) candidates.push({ mo: a, d: b }); // mm=a, dd=b
    if (candidates.length === 0) {
      // maybe a/b as mo/d already? try a as month
      if (validDateParts(y, a, b)) candidates.push({ mo: a, d: b });
    }
    for (const c of candidates) {
      if (h === undefined) {
        results.push({ token, utc: cairoLocalToUtc(y, c.mo, c.d, 0, 0, 0), hasTime: false });
      } else {
        results.push({ token, utc: cairoLocalToUtc(y, c.mo, c.d, h, mi ?? 0, 0), hasTime: true });
      }
    }
  }

  return results;
}

function extractAmount(text: string, orderTotal: number): number | null {
  const labelRe = /(?:المبلغ(?:\s+المحول)?|قيمة\s+التحويل|مبلغ\s+التحويل|المبلغ\s+المحول|Amount|Total|Sent|Transferred)\s*[:：\-]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
  let m: RegExpExecArray | null;
  const labeled: number[] = [];
  while ((m = labelRe.exec(text)) !== null) {
    const raw = m[1].replace(/,/g, '');
    const n = parseFloat(raw);
    if (!Number.isNaN(n)) { labeled.push(n); }
  }
  if (labeled.length) return labeled[0];

  // fallback: numeric tokens
  const tokenRe = /\b\d[\d,]*(?:\.\d{1,2})?\b/g;
  const tokens: number[] = [];
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(text)) !== null) {
    const raw = tm[0].replace(/,/g, '');
    if (raw.replace(/\./g, '').length > 7) continue;
    const n = parseFloat(raw);
    if (!Number.isNaN(n)) tokens.push(n);
  }
  if (tokens.length === 0) return null;
  // if one equals orderTotal
  const match = tokens.find((t) => Math.abs(t - orderTotal) <= 0.5);
  if (match !== undefined && tokens.filter((t) => Math.abs(t - orderTotal) <= 0.5).length === 1) return match;
  if (tokens.length === 1) return tokens[0];
  // largest
  return Math.max(...tokens);
}

function extractReference(text: string): string | null {
  const re = /(?:رقم\s+العملية|رقم\s+التحويل|المرجع|Reference|Ref|Transaction\s+ID|Transaction)\s*[:：#\-]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,39})/i;
  const m = text.match(re);
  return m ? m[1] : null;
}

export function evaluatePaymentReceipt(input: {
  text: string;
  orderTotal: number;
  orderCreatedAt: Date;
  now?: Date;
  instapayHandle?: string | null;
  recipientName?: string | null;
}): PaymentReceiptEvaluation {
  const now = input.now ?? new Date();
  const text = normalizeOcrText(input.text || '');
  const orderTotal = input.orderTotal;
  const orderCreatedAt = input.orderCreatedAt;

  // amount
  const amount = extractAmount(text, orderTotal);
  const amountCheck = amount !== null && Math.abs(amount - orderTotal) <= 0.5;

  // recipient
  const normText = normalizeRecipientText(text);
  let recipientCheck = false;
  const handle = (input.instapayHandle || '').trim();
  const name = (input.recipientName || '').trim();
  if (handle) {
    if (normText.includes(normalizeRecipientText(handle))) recipientCheck = true;
  }
  if (name) {
    if (normText.includes(normalizeRecipientText(name))) recipientCheck = true;
  }
  if (!handle && !name) recipientCheck = false;

  // date
  const parsedDates = parseDates(text);
  let dateCheck = false;
  let dateToken: string | null = null;
  if (parsedDates.length === 0) {
    // DATE_MISSING
  } else {
    // try each
    for (const pd of parsedDates) {
      if (pd.hasTime) {
        const min = new Date(orderCreatedAt.getTime() - 15 * 60 * 1000);
        const max = new Date(now.getTime() + 10 * 60 * 1000);
        if (pd.utc.getTime() >= min.getTime() && pd.utc.getTime() <= max.getTime()) {
          dateCheck = true; dateToken = pd.token; break;
        }
      } else {
        // date-only: Cairo calendar day between order day and now day
        const orderDay = cairoDayString(orderCreatedAt);
        const nowDay = cairoDayString(now);
        const pdDay = cairoDayString(pd.utc);
        if (pdDay >= orderDay && pdDay <= nowDay) {
          dateCheck = true; dateToken = pd.token; break;
        }
      }
    }
    if (!dateCheck) {
      // maybe no token? date missing if no valid parse? We'll set token null
      dateToken = null;
    }
  }
  // if no parsed dates at all -> dateToken null
  if (parsedDates.length === 0) dateToken = null;

  const reference = extractReference(text);

  const reasons: PaymentReceiptReason[] = [];
  if (amount === null) reasons.push('AMOUNT_MISSING');
  else if (!amountCheck) reasons.push('AMOUNT_MISMATCH');
  if (!recipientCheck) reasons.push('RECIPIENT_UNVERIFIED');
  if (parsedDates.length === 0) reasons.push('DATE_MISSING');
  else if (!dateCheck) reasons.push('DATE_OUT_OF_RANGE');

  // order reasons: amount, recipient, date
  const ordered: PaymentReceiptReason[] = [];
  if (amount === null || !amountCheck) {
    if (amount === null) ordered.push('AMOUNT_MISSING'); else ordered.push('AMOUNT_MISMATCH');
  }
  if (!recipientCheck) ordered.push('RECIPIENT_UNVERIFIED');
  if (parsedDates.length === 0) ordered.push('DATE_MISSING');
  else if (!dateCheck) ordered.push('DATE_OUT_OF_RANGE');

  const decision = (amountCheck && recipientCheck && dateCheck) ? 'AUTO_VERIFY' : 'NEEDS_REVIEW';

  return {
    decision,
    checks: { amount: amountCheck, recipient: recipientCheck, date: dateCheck },
    extracted: { amount, date: dateToken, reference },
    reasons: ordered,
  };
}