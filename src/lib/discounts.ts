export type DiscountLike = {
  type: string;
  value: number;
  minOrderValue?: number | null;
  maxDiscount?: number | null;
  startsAt?: Date | string | null;
  expiresAt?: Date | string | null;
  active?: boolean;
};

export function discountValue(discount: DiscountLike, eligibleSubtotal: number): number {
  if (eligibleSubtotal <= 0) return 0;
  let amount = 0;
  if (discount.type === 'PERCENT') {
    amount = Math.round((eligibleSubtotal * discount.value) / 100);
  } else if (discount.type === 'FIXED') {
    amount = Math.round(discount.value);
  }
  if (discount.maxDiscount && discount.maxDiscount > 0) {
    amount = Math.min(amount, discount.maxDiscount);
  }
  return Math.max(0, Math.min(amount, eligibleSubtotal));
}

export function discountEligibility(
  discount: DiscountLike,
  subtotal: number,
  now: Date = new Date(),
): { ok: boolean; reason?: string } {
  if (discount.active === false) return { ok: false, reason: 'الكوبون غير فعّال حاليًا' };
  if (discount.startsAt && new Date(discount.startsAt).getTime() > now.getTime()) {
    return { ok: false, reason: 'الكوبون لم يبدأ بعد' };
  }
  if (discount.expiresAt && new Date(discount.expiresAt).getTime() < now.getTime()) {
    return { ok: false, reason: 'انتهت صلاحية الكوبون' };
  }
  if (discount.minOrderValue && subtotal < discount.minOrderValue) {
    return { ok: false, reason: `الحد الأدنى للكوبون ${discount.minOrderValue} EGP` };
  }
  if (!['PERCENT', 'FIXED'].includes(discount.type)) {
    return { ok: false, reason: 'نوع الكوبون غير صالح' };
  }
  if (discount.type === 'PERCENT' && (discount.value <= 0 || discount.value > 100)) {
    return { ok: false, reason: 'نسبة الخصم غير صالحة' };
  }
  if (discount.type === 'FIXED' && discount.value <= 0) {
    return { ok: false, reason: 'قيمة الخصم غير صالحة' };
  }
  return { ok: true };
}
