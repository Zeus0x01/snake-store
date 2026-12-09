export const WISH_KEY = 'snake:wishlist';

export function getWishIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(WISH_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleWishId(id: string): string[] {
  const list = getWishIds();
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.push(id);
  localStorage.setItem(WISH_KEY, JSON.stringify(list));
  window.dispatchEvent(new CustomEvent('snake:wish', { detail: list }));
  return list;
}

export function subscribeWish(fn: (ids: string[]) => void) {
  const handler = (e: Event) => fn((e as CustomEvent<string[]>).detail || getWishIds());
  const storage = () => fn(getWishIds());
  window.addEventListener('snake:wish', handler);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener('snake:wish', handler);
    window.removeEventListener('storage', storage);
  };
}
