'use client';

export type CartLine = {
  productId: string;
  slug: string;
  name: string;
  nameAr: string;
  size: string;
  color?: string;
  price: number;
  qty: number;
  image: string;
};

const normColor = (c?: string) => (typeof c === 'string' ? c.toLowerCase() : '');

const KEY = 'snake_cart_v1';

export function getCart(): CartLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((l) => l && l.productId && l.size) : [];
  } catch {
    return [];
  }
}

function save(lines: CartLine[]) {
  localStorage.setItem(KEY, JSON.stringify(lines));
  window.dispatchEvent(new CustomEvent('snake:cart', { detail: lines }));
}

export function addToCart(line: Omit<CartLine, 'qty'>, qty = 1) {
  const lines = getCart();
  const found = lines.find(
    (l) => l.productId === line.productId && l.size === line.size && normColor(l.color) === normColor(line.color),
  );
  if (found) {
    found.qty = Math.min(9, found.qty + qty);
    found.price = line.price;
    found.image = line.image || found.image;
  } else lines.push({ ...line, qty });
  save(lines);
  return lines;
}

export function removeFromCart(productId: string, size: string, color?: string) {
  const lines = getCart().filter(
    (l) => !(l.productId === productId && l.size === size && normColor(l.color) === normColor(color)),
  );
  save(lines);
  return lines;
}

export function setLineQty(productId: string, size: string, qty: number, color?: string) {
  const lines = getCart();
  const found = lines.find(
    (l) => l.productId === productId && l.size === size && normColor(l.color) === normColor(color),
  );
  if (!found) return lines;
  found.qty = Math.max(1, Math.min(9, qty));
  save(lines);
  return lines;
}

export function clearCart() {
  save([]);
}

export function cartCount(lines = getCart()) {
  return lines.reduce((n, l) => n + l.qty, 0);
}

export function cartSubtotal(lines = getCart()) {
  return lines.reduce((n, l) => n + l.price * l.qty, 0);
}

export function subscribeCart(fn: (lines: CartLine[]) => void) {
  const handler = (e: Event) => fn((e as CustomEvent<CartLine[]>).detail || getCart());
  const storage = () => fn(getCart());
  window.addEventListener('snake:cart', handler);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener('snake:cart', handler);
    window.removeEventListener('storage', storage);
  };
}
