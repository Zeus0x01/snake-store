export const SIZE_GUIDE: Record<string, Record<string, string>> = {
  HOODIE: { S: '54×68', M: '58×70', L: '62×72', XL: '66×74' },
  TEE: { S: '50×68', M: '54×70', L: '58×72', XL: '62×74' },
  LONGSLEEVE: { S: '50×68', M: '54×70', L: '58×72', XL: '62×74' },
  'ZIP HOODIE': { M: '58×70', L: '62×72', XL: '66×74' },
};

export const SIZE_GUIDE_LABELS: Record<string, string> = {
  HOODIE: 'هودي',
  TEE: 'تيشيرت',
  LONGSLEEVE: 'لانج سليف',
  'ZIP HOODIE': 'هودي زيب',
};

export const SIZE_TIPS = [
  'قِس قطعة مشابهة لديك، بحيث تكون مفرودة على سطح مستوٍ.',
  'العرض = من تحت الإبط إلى نهاية الكتف، والطول = من أعلى الكتف إلى أسفل الحافة.',
  'إذا كنت بين مقاسين في القصّات الواسعة، اختر المقاس الأكبر.',
  'جميع المقاسات بالسنتيمتر (العرض × الطول).',
];

// ---------------------------------------------------------------------------
// Height/weight size recommendation
// ---------------------------------------------------------------------------

/**
 * Ordinal rank of lettered sizes; non-lettered sizes (ONE SIZE / FREE) have no
 * rank and cannot be snapped to.
 */
export const SIZE_RANK: Record<string, number> = {
  XS: 0,
  S: 1,
  M: 2,
  L: 3,
  XL: 4,
  XXL: 5,
  '2XL': 5,
  '3XL': 6,
};

export const MEASUREMENT_LIMITS = {
  heightMin: 120,
  heightMax: 230,
  weightMin: 35,
  weightMax: 200,
};

type SizeAnchor = { h: number; w: number; size: string };

/**
 * Reference (height, weight) -> size anchors for the brand's oversized,
 * unisex cuts. Weight dominates the score: garment fit follows body
 * circumference far more than stature, height mostly adjusts length.
 */
const SIZE_ANCHORS: SizeAnchor[] = [
  { h: 155, w: 48, size: 'S' },
  { h: 165, w: 52, size: 'S' },
  { h: 170, w: 58, size: 'M' },
  { h: 175, w: 63, size: 'M' },
  { h: 178, w: 68, size: 'M' },
  { h: 175, w: 74, size: 'L' },
  { h: 180, w: 80, size: 'L' },
  { h: 183, w: 86, size: 'L' },
  { h: 180, w: 92, size: 'XL' },
  { h: 185, w: 98, size: 'XL' },
  { h: 188, w: 104, size: 'XL' },
  { h: 185, w: 112, size: 'XXL' },
  { h: 190, w: 120, size: 'XXL' },
];

/**
 * Suggests a lettered size (S–XXL) from height in cm and weight in kg.
 * Returns null for missing or out-of-range measurements.
 */
export function recommendSize(heightCm: number, weightKg: number): string | null {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!Number.isFinite(h) || !Number.isFinite(w)) return null;
  if (h < MEASUREMENT_LIMITS.heightMin || h > MEASUREMENT_LIMITS.heightMax) return null;
  if (w < MEASUREMENT_LIMITS.weightMin || w > MEASUREMENT_LIMITS.weightMax) return null;

  let best: SizeAnchor | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const anchor of SIZE_ANCHORS) {
    // 1cm of height is worth ~0.45 of 1kg of weight for fit purposes.
    const score = Math.abs(anchor.w - w) + 0.45 * Math.abs(anchor.h - h);
    if (score < bestScore) {
      bestScore = score;
      best = anchor;
    }
  }
  return best ? best.size : null;
}

/**
 * Maps a suggested size onto the sizes a product actually carries.
 * Non-lettered products (ONE SIZE / FREE) return null. When the suggestion
 * falls exactly between two available sizes, the larger one wins — matching
 * the brand tip for oversized cuts ("بين مقاسين؟ اختر الأكبر").
 */
export function nearestAvailableSize(suggested: string, sizes: string[]): string | null {
  const wanted = SIZE_RANK[suggested.trim().toUpperCase()];
  if (wanted === undefined) return null;
  let best: string | null = null;
  let bestDelta = Number.POSITIVE_INFINITY;
  let bestRank = Number.NEGATIVE_INFINITY;
  for (const size of sizes) {
    const rank = SIZE_RANK[size.trim().toUpperCase()];
    if (rank === undefined) continue;
    const delta = Math.abs(rank - wanted);
    if (delta < bestDelta || (delta === bestDelta && rank > bestRank)) {
      best = size;
      bestDelta = delta;
      bestRank = rank;
    }
  }
  return best;
}
