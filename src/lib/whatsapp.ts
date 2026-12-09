import { cartSubtotal, type CartLine } from './cart-client';
import { colorName } from './colors';
import { egp } from './money';

export function whatsappOrderUrl(lines: CartLine[]): string | null {
  const num = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '').replace(/\D/g, '');
  if (num.length < 10 || !lines.length) return null;
  const parts = ['طلب جديد من SNAKE — DROP 01', ''];
  lines.forEach((l, i) => {
    parts.push(
      `${i + 1}. ${l.name} — مقاس ${l.size}${l.color ? ` — لون ${colorName(l.color)}` : ''} ×${l.qty} — ${egp(l.price * l.qty)}`,
    );
  });
  parts.push('', `الإجمالي الفرعي: ${egp(cartSubtotal(lines))}`, 'الشحن بيتحدد حسب المحافظة عند تأكيد الطلب.');
  return `https://wa.me/${num}?text=${encodeURIComponent(parts.join('\n'))}`;
}
