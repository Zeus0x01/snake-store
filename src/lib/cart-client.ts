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
const CART_TOKEN_KEY = 'snake_cart_token_v1';
const CART_TOKEN_RE = /^[A-Za-z0-9_-]{16,100}$/;

function readCartToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const token = window.localStorage.getItem(CART_TOKEN_KEY) || '';
    return CART_TOKEN_RE.test(token) ? token : '';
  } catch {
    return '';
  }
}

function ensureCartToken(): string {
  if (typeof window === 'undefined') return '';
  const existing = readCartToken();
  if (existing) return existing;
  let token = '';
  try {
    token = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `cart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  } catch {
    token = `cart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  }
  if (!CART_TOKEN_RE.test(token)) token = `cart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  try {
    window.localStorage.setItem(CART_TOKEN_KEY, token);
  } catch {}
  return token;
}

/** Stable anonymous token used to track abandoned carts; creates one on first use. */
export function getCartToken(): string {
  return ensureCartToken();
}

let cartTrackTimer: number | null = null;
let pendingTrack: CartLine[] | null = null;
let pendingTrackKey = '';
let lastTrackedKey = '';

function cartTrackKey(lines: CartLine[]): string {
  return lines
    .map((l) => `${l.productId}|${l.size}|${l.color || ''}|${l.qty}`)
    .sort()
    .join(';');
}

async function sendCartTrack(lines: CartLine[]) {
  if (typeof window === 'undefined') return;
  const token = readCartToken();
  if (!token) return;
  try {
    await fetch('/api/cart/track', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token,
        items: lines.map((l) => ({
          productId: l.productId,
          size: l.size,
          color: l.color || '',
          qty: l.qty,
        })),
      }),
      keepalive: true,
      cache: 'no-store',
    });
  } catch {
    // Abandoned-cart tracking is best-effort and must never block shopping.
  }
}

/** Debounced abandoned-cart sync; safe to call on every cart mutation or hydration. */
export function scheduleCartTrack(lines: CartLine[]) {
  if (typeof window === 'undefined') return;
  if (!lines.length && !readCartToken()) return;
  if (lines.length) ensureCartToken();
  const key = cartTrackKey(lines);
  if (!pendingTrack && key === lastTrackedKey) return;
  if (cartTrackTimer !== null) window.clearTimeout(cartTrackTimer);
  pendingTrack = lines.slice();
  pendingTrackKey = key;
  cartTrackTimer = window.setTimeout(() => {
    cartTrackTimer = null;
    const next = pendingTrack;
    const nextKey = pendingTrackKey;
    pendingTrack = null;
    pendingTrackKey = '';
    if (!next) return;
    lastTrackedKey = nextKey;
    void sendCartTrack(next);
  }, 650);
}

/** Start tracking an existing localStorage cart when the storefront loads. */
export function initCartTracking() {
  if (typeof window === 'undefined') return;
  const lines = getCart();
  if (lines.length) scheduleCartTrack(lines);
}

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
  scheduleCartTrack(lines);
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

export function replaceCart(lines: CartLine[]) {
  save(lines);
  return lines;
}

export function clearCart() {
  if (typeof window === 'undefined') return;
  // Order success: the server already marked this cart RECOVERED by token.
  // Clear locally and drop the token so no trailing empty sync overwrites it.
  if (cartTrackTimer !== null) {
    window.clearTimeout(cartTrackTimer);
    cartTrackTimer = null;
  }
  pendingTrack = null;
  pendingTrackKey = '';
  lastTrackedKey = '';
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(CART_TOKEN_KEY);
  } catch {}
  window.dispatchEvent(new CustomEvent('snake:cart', { detail: [] }));
}

/** Opens the mini-cart drawer from any client surface (header, quick add, PDP). */
export function openCartDrawer() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('snake:cart-open'));
}

export function subscribeCartOpen(fn: () => void) {
  window.addEventListener('snake:cart-open', fn);
  return () => window.removeEventListener('snake:cart-open', fn);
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
