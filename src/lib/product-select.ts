import { Prisma } from '@prisma/client';

/** Minimum product fields needed by public storefront pages. */
export const publicProductSelect = Prisma.validator<Prisma.ProductSelect>()({
  id: true,
  slug: true,
  name: true,
  nameAr: true,
  type: true,
  code: true,
  sizeLabel: true,
  sub: true,
  blurb: true,
  price: true,
  color: true,
  accent: true,
  badge: true,
  hot: true,
  care: true,
  active: true,
  status: true,
  images: true,
  frames: true,
  variants: true,
  sizes: {
    where: { active: true },
    select: { size: true, stock: true, priceOverride: true, active: true },
  },
});

/** Public product fields plus the drop links used for access checks. */
export const publicProductWithDropsSelect = Prisma.validator<Prisma.ProductSelect>()({
  ...publicProductSelect,
  drops: {
    select: {
      dropId: true,
      drop: {
        select: {
          id: true,
          status: true,
          releaseDate: true,
          earlyAccessAt: true,
          closeAt: true,
          requireAccessCode: true,
        },
      },
    },
  },
});

export type PublicProductRow = Prisma.ProductGetPayload<{ select: typeof publicProductSelect }>;
