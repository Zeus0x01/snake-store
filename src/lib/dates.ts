export const CAIRO_TZ = 'Africa/Cairo';

export type PeriodKey = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

export type DateRange = {
  period: PeriodKey;
  from: string;
  to: string;
  start: Date;
  endExclusive: Date;
  label: string;
};

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: 'اليوم',
  '7d': 'آخر 7 أيام',
  '30d': 'آخر 30 يومًا',
  month: 'هذا الشهر',
  last_month: 'الشهر الماضي',
  custom: 'فترة مخصصة',
};

function parseParts(dateStr: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

export function formatUtcDate(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function addDays(dateStr: string, days: number): string {
  const p = parseParts(dateStr);
  if (!p) throw new RangeError('invalid date');
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return formatUtcDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function cairoOffsetMinutes(instant: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: CAIRO_TZ,
      timeZoneName: 'longOffset',
    }).formatToParts(instant);
    const value = parts.find((part) => part.type === 'timeZoneName')?.value || '';
    const match = /GMT([+-])(\d{2})(?::?(\d{2}))?/.exec(value);
    if (!match) return 120;
    const sign = match[1] === '-' ? -1 : 1;
    return sign * (Number(match[2]) * 60 + Number(match[3] || 0));
  } catch {
    return 120;
  }
}

/** Converts a Cairo local calendar date (YYYY-MM-DD) midnight to the UTC instant. */
export function cairoDayStartUtc(dateStr: string): Date {
  const p = parseParts(dateStr);
  if (!p) throw new RangeError('invalid date');
  const utcMidnight = Date.UTC(p.y, p.m - 1, p.d);
  const firstOffset = cairoOffsetMinutes(new Date(utcMidnight));
  let ts = utcMidnight - firstOffset * 60_000;
  const secondOffset = cairoOffsetMinutes(new Date(ts));
  if (secondOffset !== firstOffset) ts = utcMidnight - secondOffset * 60_000;
  return new Date(ts);
}

/** Cairo calendar date (YYYY-MM-DD) for an instant. */
export function cairoDateOf(instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function todayCairo(now = new Date()): string {
  return cairoDateOf(now);
}

export function monthBounds(dateStr: string): { from: string; to: string } {
  const p = parseParts(dateStr);
  if (!p) throw new RangeError('invalid date');
  const last = new Date(Date.UTC(p.y, p.m, 0));
  return {
    from: formatUtcDate(p.y, p.m, 1),
    to: formatUtcDate(last.getUTCFullYear(), last.getUTCMonth() + 1, last.getUTCDate()),
  };
}

export function previousMonth(dateStr: string): { from: string; to: string } {
  const p = parseParts(dateStr);
  if (!p) throw new RangeError('invalid date');
  const prev = new Date(Date.UTC(p.y, p.m - 2, 1));
  const bounds = monthBounds(formatUtcDate(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1));
  return bounds;
}

export function resolveDateRange(input: {
  period?: string | null;
  from?: string | null;
  to?: string | null;
  now?: Date;
}): DateRange {
  const now = input.now || new Date();
  const today = todayCairo(now);
  let period = (input.period || '30d').trim().toLowerCase() as PeriodKey;
  if (!['today', '7d', '30d', 'month', 'last_month', 'custom'].includes(period)) {
    period = '30d';
  }
  let from = today;
  let to = today;

  if (period === 'today') {
    from = today;
    to = today;
  } else if (period === '7d') {
    from = addDays(today, -6);
    to = today;
  } else if (period === '30d') {
    from = addDays(today, -29);
    to = today;
  } else if (period === 'month') {
    const bounds = monthBounds(today);
    from = bounds.from;
    to = today;
  } else if (period === 'last_month') {
    const bounds = previousMonth(today);
    from = bounds.from;
    to = bounds.to;
  } else {
    const rawFrom = (input.from || '').trim();
    const rawTo = (input.to || '').trim();
    const pf = parseParts(rawFrom);
    const pt = parseParts(rawTo);
    if (!pf || !pt) throw new RangeError('invalid custom date range');
    if (rawFrom > rawTo) throw new RangeError('from must be before to');
    const start = cairoDayStartUtc(rawFrom);
    const end = cairoDayStartUtc(rawTo);
    const days = Math.floor((end.getTime() - start.getTime()) / 86_400_000);
    if (days > 366) throw new RangeError('date range is too large');
    from = rawFrom;
    to = rawTo;
  }

  const start = cairoDayStartUtc(from);
  const endExclusive = cairoDayStartUtc(addDays(to, 1));
  const maxMs = 367 * 86_400_000;
  if (endExclusive.getTime() - start.getTime() > maxMs) throw new RangeError('date range is too large');
  return { period, from, to, start, endExclusive, label: PERIOD_LABELS[period] };
}

/** Returns inclusive day ranges, one per Cairo month intersecting [from, to]. */
export function monthRangeSlices(range: DateRange): DateRange[] {
  const slices: DateRange[] = [];
  let cursor = `${range.from.slice(0, 7)}-01`;
  while (cursor <= range.to) {
    const bounds = monthBounds(cursor);
    const from = bounds.from < range.from ? range.from : bounds.from;
    const to = bounds.to > range.to ? range.to : bounds.to;
    const start = cairoDayStartUtc(from);
    const endExclusive = cairoDayStartUtc(addDays(to, 1));
    slices.push({
      period: 'custom',
      from,
      to,
      start,
      endExclusive,
      label: cursor.slice(0, 7),
    });
    const p = parseParts(cursor)!;
    const next = new Date(Date.UTC(p.y, p.m, 1));
    cursor = formatUtcDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  }
  return slices;
}

export function monthLabel(dateStr: string): string {
  const p = parseParts(dateStr);
  if (!p) return dateStr;
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${months[p.m - 1]} ${p.y}`;
}
