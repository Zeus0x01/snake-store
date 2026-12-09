export const EGP = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

export function egp(n: number) {
  return `${EGP.format(Math.round(n))} EGP`;
}

export function shippingFor(city: string, subtotal: number) {
  const freeOver = Number(process.env.NEXT_PUBLIC_FREE_SHIPPING_OVER || 2500);
  if (subtotal >= freeOver) return 0;
  const cairo = Number(process.env.NEXT_PUBLIC_SHIPPING_CAIRO || 60);
  const other = Number(process.env.NEXT_PUBLIC_SHIPPING_OTHER || 90);
  return /القاهرة|cairo/i.test(city) ? cairo : other;
}
