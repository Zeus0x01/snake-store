export type PaymentReceiptReason =
  | 'AMOUNT_MISSING'
  | 'AMOUNT_MISMATCH'
  | 'RECIPIENT_UNVERIFIED'
  | 'DATE_MISSING'
  | 'DATE_OUT_OF_RANGE';

export type PaymentReceiptChecks = {
  amount: boolean;
  recipient: boolean;
  date: boolean;
};

export type PaymentReceiptExtraction = {
  amount: number | null;
  date: string | null;
  reference: string | null;
};

export type PaymentReceiptEvaluation = {
  decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW';
  checks: PaymentReceiptChecks;
  extracted: PaymentReceiptExtraction;
  reasons: PaymentReceiptReason[];
};

const CAIRO_TIME_ZONE = 'Africa/Cairo';

/**
 * Normalize OCR output: Arabic-Indic digits to ASCII, Arabic decimal/thousands
 * separators, drop tatweel, collapse whitespace.
 */
export function normalizeOcrText(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => {
      const code = digit.charCodeAt(0);
      const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
      return String(code - base);
    })
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',')
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRecipient(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\s+/g, '');
}

const AMOUNT_LABEL_RE =
  /(?:(?<![A-Za-z])(?:Amount|Total|Sent|Transferred)(?![A-Za-z])|\u0627\u0644\u0645\u0628\u0644\u063A(?:\s+\u0627\u0644\u0645\u062D\u0648\u0644)?|\u0642\u064A\u0645\u0629\s+\u0627\u0644\u062A\u062D\u0648\u064A\u0644|\u0645\u0628\u0644\u063A\s+\u0627\u0644\u062A\u062D\u0648\u064A\u0644|\u0627\u0644\u0645\u0628\u0644\u063A\s+\u0627\u0644\u0645\u062D\u0648\u0644)\s*[:\uFF1A\-]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;

const DATE_LIKE_RE = /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g;
const TIME_TOKEN_RE = /\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM|\u0635|\u0645))?/gi;

function maskMatches(text: string, pattern: RegExp): string {
  return text.replace(pattern, (matched) => ' '.repeat(matched.length));
}

/**
 * Mask dates, times, and reference ids so unlabeled-amount fallback never
 * mistakes their digits for money.
 */
function maskNonAmountTokens(text: string): string {
  let masked = maskMatches(text, new RegExp(DATE_RE.source, 'gi'));
  masked = maskMatches(masked, TIME_TOKEN_RE);
  masked = maskMatches(masked, DATE_LIKE_RE);
  masked = maskMatches(masked, new RegExp(REFERENCE_RE.source, 'gi'));
  return masked;
}

function extractAmount(text: string, orderTotal: number): number | null {
  const labeled = AMOUNT_LABEL_RE.exec(text);
  if (labeled) {
    const value = Number(labeled[1].replace(/,/g, ''));
    if (Number.isFinite(value)) return value;
  }

  const tokens: number[] = [];
  const tokenRe = /[0-9][0-9,]*(?:\.[0-9]{1,2})?/g;
  const fallbackText = maskNonAmountTokens(text);
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(fallbackText)) !== null) {
    const integerPart = match[0].split('.')[0].replace(/,/g, '');
    if (integerPart.length === 0 || integerPart.length > 7) continue;
    const value = Number(match[0].replace(/,/g, ''));
    if (Number.isFinite(value)) tokens.push(value);
  }

  if (tokens.length === 0) return null;
  const exact = tokens.find((token) => Math.abs(token - orderTotal) <= 0.5);
  if (exact !== undefined) return exact;
  if (tokens.length === 1) return tokens[0];
  return Math.max(...tokens);
}

function checkRecipient(
  text: string,
  instapayHandle: string | null | undefined,
  recipientName: string | null | undefined,
): boolean {
  const haystack = normalizeRecipient(text);
  const handle = normalizeRecipient(instapayHandle ?? '');
  if (handle.length > 0 && haystack.includes(handle)) return true;
  const name = normalizeRecipient(recipientName ?? '');
  if (name.length > 0 && haystack.includes(name)) return true;
  return false;
}

const REFERENCE_RE =
  /(?:\u0631\u0642\u0645\s+\u0627\u0644\u0639\u0645\u0644\u064A\u0629|\u0631\u0642\u0645\s+\u0627\u0644\u062A\u062D\u0648\u064A\u0644|\u0627\u0644\u0645\u0631\u062C\u0639|Reference|Ref|Transaction\s+ID|Transaction)\s*[:\uFF1A#\-]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,39})/i;

function extractReference(text: string): string | null {
  const match = REFERENCE_RE.exec(text);
  return match ? match[1] : null;
}

const cairoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

type CairoParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function cairoParts(date: Date): CairoParts {
  const parts: Record<string, number> = {};
  for (const part of cairoFormatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function cairoDayString(date: Date): string {
  const parts = cairoParts(date);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function wallDayString(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function cairoOffsetMs(utcMs: number): number {
  const parts = cairoParts(new Date(utcMs));
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - utcMs;
}

function cairoLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let utcMs = target - cairoOffsetMs(target);
  utcMs = target - cairoOffsetMs(utcMs);
  return new Date(utcMs);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const DATE_RE =
  /(?:(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})|(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2}))(?:\s*(?:T|\u0627\u0644\u0633\u0627\u0639\u0629)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|\u0635|\u0645)?)?/gi;

type DateEvaluation = {
  parsed: boolean;
  matched: boolean;
  token: string | null;
};

function evaluateDate(text: string, orderCreatedAt: Date, now: Date): DateEvaluation {
  const lowerBound = orderCreatedAt.getTime() - 15 * 60 * 1000;
  const upperBound = now.getTime() + 10 * 60 * 1000;
  const startDay = cairoDayString(orderCreatedAt);
  const endDay = cairoDayString(now);

  const re = new RegExp(DATE_RE.source, 'gi');
  let firstValidToken: string | null = null;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const token = match[0].trim();
    const readings: Array<{ year: number; month: number; day: number }> = [];

    if (match[3] !== undefined) {
      const year = Number(match[3]);
      const first = Number(match[1]);
      const second = Number(match[2]);
      readings.push({ year, month: second, day: first });
      readings.push({ year, month: first, day: second });
    } else if (match[6] !== undefined) {
      readings.push({ year: Number(match[4]), month: Number(match[5]), day: Number(match[6]) });
    }

    const validReadings = readings.filter(
      (reading, index, all) =>
        reading.month >= 1 &&
        reading.month <= 12 &&
        reading.day >= 1 &&
        reading.day <= daysInMonth(reading.year, reading.month) &&
        all.findIndex(
          (other) =>
            other.year === reading.year &&
            other.month === reading.month &&
            other.day === reading.day,
        ) === index,
    );
    if (validReadings.length === 0) continue;

    const hasTime = match[7] !== undefined && match[8] !== undefined;
    let hour = 0;
    let minute = 0;
    if (hasTime) {
      hour = Number(match[7]);
      minute = Number(match[8]);
      const meridiem = match[9];
      if (meridiem) {
        const upper = meridiem.toUpperCase();
        if (upper === 'AM' || upper === '\u0635') {
          if (hour === 12) hour = 0;
        } else if (upper === 'PM' || upper === '\u0645') {
          if (hour < 12) hour += 12;
        }
      }
      if (hour > 23 || minute > 59) continue;
    }

    if (firstValidToken === null) firstValidToken = token;

    for (const reading of validReadings) {
      if (hasTime) {
        const instant = cairoLocalToUtc(
          reading.year,
          reading.month,
          reading.day,
          hour,
          minute,
        ).getTime();
        if (instant >= lowerBound && instant <= upperBound) {
          return { parsed: true, matched: true, token };
        }
      } else {
        const day = wallDayString(reading.year, reading.month, reading.day);
        if (day >= startDay && day <= endDay) {
          return { parsed: true, matched: true, token };
        }
      }
    }
  }

  return { parsed: firstValidToken !== null, matched: false, token: firstValidToken };
}

export function evaluatePaymentReceipt(input: {
  text: string;
  orderTotal: number;
  orderCreatedAt: Date;
  now?: Date;
  instapayHandle?: string | null;
  recipientName?: string | null;
}): PaymentReceiptEvaluation {
  const { text: rawText, orderTotal, orderCreatedAt } = input;
  const now = input.now ?? new Date();
  const text = normalizeOcrText(rawText);

  const amount = extractAmount(text, orderTotal);
  const amountCheck = amount !== null && Math.abs(amount - orderTotal) <= 0.5;
  const recipientCheck = checkRecipient(text, input.instapayHandle, input.recipientName);
  const dateResult = evaluateDate(text, orderCreatedAt, now);
  const dateCheck = dateResult.matched;
  const reference = extractReference(text);

  const reasons: PaymentReceiptReason[] = [];
  if (amount === null) reasons.push('AMOUNT_MISSING');
  else if (!amountCheck) reasons.push('AMOUNT_MISMATCH');
  if (!recipientCheck) reasons.push('RECIPIENT_UNVERIFIED');
  if (!dateResult.parsed) reasons.push('DATE_MISSING');
  else if (!dateCheck) reasons.push('DATE_OUT_OF_RANGE');

  const checks: PaymentReceiptChecks = {
    amount: amountCheck,
    recipient: recipientCheck,
    date: dateCheck,
  };

  return {
    decision: amountCheck && recipientCheck && dateCheck ? 'AUTO_VERIFY' : 'NEEDS_REVIEW',
    checks,
    extracted: { amount, date: dateResult.token, reference },
    reasons,
  };
}
