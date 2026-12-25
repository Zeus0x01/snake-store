export type CheckoutField = 'name' | 'phone' | 'email' | 'city' | 'address' | 'notes';

export type CheckoutValues = {
  name: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  notes: string;
};

export type CheckoutFieldErrors = Partial<Record<CheckoutField, string>>;

const PHONE = /^01[0125]\d{8}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const CHECKOUT_FIELD_ORDER: CheckoutField[] = ['name', 'phone', 'email', 'city', 'address', 'notes'];

export const CHECKOUT_FIELD_IDS: Record<CheckoutField, string> = {
  name: 'co-name',
  phone: 'co-phone',
  email: 'co-email',
  city: 'co-city',
  address: 'co-address',
  notes: 'co-notes',
};

/**
 * Client-side field validation mirroring the authoritative order rules in
 * `src/lib/orders.ts`; the server still re-validates every field.
 */
export function validateCheckoutFields(values: CheckoutValues): CheckoutFieldErrors {
  const errors: CheckoutFieldErrors = {};
  const name = values.name.trim();
  const phone = values.phone.replace(/\s|-/g, '');
  const email = values.email.trim();
  const city = values.city.trim();
  const address = values.address.trim();
  const notes = values.notes.trim();

  if (!name) errors.name = 'اكتب الاسم بالكامل.';
  else if (name.length < 2) errors.name = 'الاسم يجب أن يكون حرفين على الأقل.';
  else if (name.length > 80) errors.name = 'الاسم طويل جدًا (الحد الأقصى 80 حرفًا).';

  if (!phone) errors.phone = 'اكتب رقم الهاتف.';
  else if (!PHONE.test(phone)) errors.phone = 'رقم الهاتف يجب أن يبدأ بـ 01 وأن يكون 11 رقمًا.';

  if (email && (email.length > 160 || !EMAIL.test(email))) {
    errors.email = 'صيغة البريد الإلكتروني غير صحيحة.';
  }

  if (!city) errors.city = 'اختر المحافظة.';
  else if (city.length > 80) errors.city = 'اسم المحافظة طويل جدًا.';

  if (!address) errors.address = 'اكتب العنوان بالتفصيل.';
  else if (address.length < 8) {
    errors.address = 'اكتب العنوان بالتفصيل (الشارع، رقم العقار، الدور، علامة مميزة).';
  } else if (address.length > 500) errors.address = 'العنوان طويل جدًا (الحد الأقصى 500 حرف).';

  if (notes.length > 1000) errors.notes = 'الملاحظات طويلة جدًا (الحد الأقصى 1000 حرف).';

  return errors;
}

export function firstCheckoutError(errors: CheckoutFieldErrors): CheckoutField | null {
  return CHECKOUT_FIELD_ORDER.find((field) => Boolean(errors[field])) || null;
}
