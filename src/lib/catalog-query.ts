export type ProductSort = 'default' | 'newest' | 'price-asc' | 'price-desc';

export const PRODUCT_SORT_VALUES: readonly ProductSort[] = ['default', 'newest', 'price-asc', 'price-desc'];

export const PRODUCT_SORT_OPTIONS: ReadonlyArray<{ value: ProductSort; label: string }> = [
  { value: 'default', label: 'الترتيب الافتراضي' },
  { value: 'newest', label: 'الأحدث أولًا' },
  { value: 'price-asc', label: 'السعر: الأقل أولًا' },
  { value: 'price-desc', label: 'السعر: الأعلى أولًا' },
];

export const MAX_SEARCH_QUERY_LENGTH = 80;

export function normalizeSearchQuery(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_SEARCH_QUERY_LENGTH);
}

export function searchTokens(query: string): string[] {
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return [];
  return normalized.split(' ').filter(Boolean).slice(0, 6);
}

export function normalizeProductSort(raw: unknown): ProductSort {
  if (typeof raw !== 'string') return 'default';
  const value = raw.trim().toLowerCase();
  if (value === 'newest' || value === 'price-asc' || value === 'price-desc') return value;
  return 'default';
}

export function productSortLabel(sort: ProductSort): string {
  return PRODUCT_SORT_OPTIONS.find((option) => option.value === sort)?.label || PRODUCT_SORT_OPTIONS[0].label;
}
