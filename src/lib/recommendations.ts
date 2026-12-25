export type RecommendationSource = 'drop' | 'collection' | 'other';

export type PickRecommendationsInput<T extends { id: string }> = {
  currentId: string;
  /** Admin-curated Complete the Look entries, already in display order. */
  curated: T[];
  /** Accessible pieces in the current product's primary visible drop, in drop order. */
  drop: { name: string | null; products: T[] } | null;
  /** Accessible pieces in the current product's first active collection, in collection order. */
  collection: T[];
  /** Remaining active, accessible catalog rows in their default storefront order. */
  all: T[];
  curatedLimit?: number;
  relatedLimit?: number;
};

export type PickedRecommendations<T> = {
  curated: T[];
  related: T[];
  relatedKind: RecommendationSource | null;
  dropName: string | null;
};

function uniqueExcluding<T extends { id: string }>(items: T[], excluded: Set<string>, limit: number): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || !item.id) continue;
    if (excluded.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Chooses the PDP discovery rails from real product relations:
 * 1. curated Complete the Look rows (ordered, excluding self/duplicates);
 * 2. fallback related rail: same visible drop -> same active collection -> other
 *    active accessible products ("YOU MAY ALSO LIKE"), excluding self and curated.
 */
export function pickRecommendations<T extends { id: string }>(
  input: PickRecommendationsInput<T>,
): PickedRecommendations<T> {
  const curatedLimit = Math.max(1, input.curatedLimit ?? 8);
  const relatedLimit = Math.max(1, input.relatedLimit ?? 4);

  const curated = uniqueExcluding(input.curated, new Set([input.currentId]), curatedLimit);
  const excluded = new Set<string>([input.currentId, ...curated.map((c) => c.id)]);

  const dropCandidates = input.drop
    ? uniqueExcluding(input.drop.products, excluded, relatedLimit)
    : [];
  if (dropCandidates.length) {
    return { curated, related: dropCandidates, relatedKind: 'drop', dropName: input.drop?.name ?? null };
  }

  const collectionCandidates = uniqueExcluding(input.collection, excluded, relatedLimit);
  if (collectionCandidates.length) {
    return { curated, related: collectionCandidates, relatedKind: 'collection', dropName: null };
  }

  const otherCandidates = uniqueExcluding(input.all, excluded, relatedLimit);
  if (otherCandidates.length) {
    return { curated, related: otherCandidates, relatedKind: 'other', dropName: null };
  }

  return { curated, related: [], relatedKind: null, dropName: null };
}
