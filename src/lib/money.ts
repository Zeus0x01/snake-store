export const EGP = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

export function egp(n: number) {
  return `${EGP.format(Math.round(n))} EGP`;
}

export type ShippingConfig = { cairo: number; other: number; freeOver: number };

export type ShippingSettings = {
  defaultShippingCairo?: number | string | null;
  defaultShippingOther?: number | string | null;
  freeShippingOver?: number | string | null;
  cairo?: number | string | null;
  other?: number | string | null;
  freeOver?: number | string | null;
};

function nonNegativeNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function shippingConfigFromSettings(settings?: ShippingSettings | null): ShippingConfig {
  const s = settings || {};
  const envCairo = nonNegativeNumber(process.env.NEXT_PUBLIC_SHIPPING_CAIRO, 60);
  const envOther = nonNegativeNumber(process.env.NEXT_PUBLIC_SHIPPING_OTHER, 90);
  const envFree = nonNegativeNumber(process.env.NEXT_PUBLIC_FREE_SHIPPING_OVER, 2500);
  return {
    cairo: nonNegativeNumber(s.defaultShippingCairo ?? s.cairo, envCairo),
    other: nonNegativeNumber(s.defaultShippingOther ?? s.other, envOther),
    freeOver: nonNegativeNumber(s.freeShippingOver ?? s.freeOver, envFree),
  };
}

export function shippingFor(city: string, subtotal: number, settings?: ShippingSettings | null) {
  const cfg = shippingConfigFromSettings(settings);
  if (subtotal >= cfg.freeOver) return 0;
  return /القاهرة|cairo/i.test(city) ? cfg.cairo : cfg.other;
}
