import { Prisma } from '@prisma/client';

export type DecimalValue = Prisma.Decimal;
export const Dec = Prisma.Decimal;
export const ZERO = new Prisma.Decimal(0);
export const ONE = new Prisma.Decimal(1);

export type DecimalInput = Prisma.Decimal | string | number | null | undefined;

export function dec(value: DecimalInput): Prisma.Decimal {
  if (value === null || value === undefined || value === '') return new Prisma.Decimal(0);
  if (Prisma.Decimal.isDecimal(value)) return value as Prisma.Decimal;
  return new Prisma.Decimal(value as string | number);
}

export function moneyText(value: DecimalInput): string {
  return dec(value).toFixed(2);
}

export function roundMoney(value: DecimalInput): Prisma.Decimal {
  return dec(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function ratio(value: DecimalInput, divisor: DecimalInput, scale = 4): Prisma.Decimal | null {
  const d = dec(divisor);
  if (d.isZero()) return null;
  return dec(value).div(d).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
}

export function ratioText(value: DecimalInput, divisor: DecimalInput, scale = 4): string | null {
  const r = ratio(value, divisor, scale);
  return r ? r.toFixed(scale) : null;
}

export function percentText(value: DecimalInput, divisor: DecimalInput, scale = 2): string | null {
  const r = ratio(dec(value).times(100), divisor, scale);
  return r ? r.toFixed(scale) : null;
}

const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/;

/**
 * Parses a non-negative money input (string preferred) without using binary floats.
 * Returns null when the input is blank; throws Error when invalid.
 */
export function parseMoneyInput(value: unknown, opts: { allowZero?: boolean; max?: string } = {}): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  if (Prisma.Decimal.isDecimal(value)) {
    const d = (value as Prisma.Decimal).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (d.isNegative() || (!opts.allowZero && d.isZero())) throw new Error('invalid amount');
    return d;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('invalid amount');
    // Convert via decimal string, but reject floats with more than 2 decimal places.
    const str = String(value);
    if (!MONEY_RE.test(str)) throw new Error('invalid amount');
    return parseMoneyInput(str, opts);
  }
  if (typeof value !== 'string') throw new Error('invalid amount');
  const text = value.trim().replace(/,/g, '');
  if (!text) return null;
  if (!MONEY_RE.test(text)) throw new Error('invalid amount');
  const d = new Prisma.Decimal(text);
  if (d.isNegative() || (!opts.allowZero && d.isZero())) throw new Error('invalid amount');
  if (opts.max && d.greaterThan(new Prisma.Decimal(opts.max))) throw new Error('amount too large');
  return d;
}

export function parseOptionalMoney(value: unknown, opts: { allowZero?: boolean; max?: string } = {}): Prisma.Decimal | null {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  return parseMoneyInput(value, opts);
}
