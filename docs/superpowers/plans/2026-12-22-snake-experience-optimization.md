# SNAKE Experience Optimization — Implementation Plan

Spec: `docs/superpowers/specs/2026-12-22-snake-experience-optimization-design.md`
Ledger: `docs/superpowers/ledgers/2026-12-22-experience-optimization.md`

> Working in the existing checkout workspace because concurrent uncommitted Phase 1
> work and shared local tooling live there. Tasks are executed inline; commits are
> made at phase boundaries only when the shared repo state allows (concurrent session
> has been committing into the same branch).

## Task 0 — Phase 0 audit leftovers

Files: `src/components/CheckoutForm.tsx`, `src/app/cart/page.tsx`,
`src/components/CartView.tsx`, `src/components/AddToCartPanel.tsx`,
`src/app/checkout/page.tsx`, `src/server/commerce.ts`, `src/lib/commerce.ts`,
`src/app/store.css`.

Steps:
1. Add failing tests for commerce copy helper (`tests/experience.test.ts`) covering
   instapay/cod combinations and shipping summary from DB config.
2. Implement `getCommerceConfig()` + pure helpers.
3. Refactor checkout form to grid-area layout so mobile summary is above submit;
   align cart/PDP payment + shipping copy with config; pass config through pages.
4. Verify: `npx tsc --noEmit`, test, ui-probe checkout ordering.

## Task A — Foundations: cart validation

Files: `src/lib/cart-validate.ts`, `src/server/cart-validate.ts`,
`src/app/api/cart/validate/route.ts`, `src/lib/cart-client.ts`.

Steps:
1. RED: tests for pure `applyValidation` (stock clamp, price update, invalid line,
   unchanged when clean, duplicate lines sum?), request parsing/clamping.
2. GREEN: implement pure helper; server hydrate using order-equivalent rules; API
   route rate-limited returning per-item authoritative data.
3. Extend cart-client with `updateCartLines` / drawer open events.
4. Verify tests + typecheck.

## Task B — Mini-cart drawer

Files: `src/components/CartDrawer.tsx`, `src/lib/use-validated-cart.ts`,
`src/components/StoreHeader.tsx`, `src/components/AddToCartPanel.tsx`,
`src/app/store.css`, `src/app/shop.css`.

Steps:
1. Build `useValidatedCart` hook (debounced validation, applies safe sync, issues).
2. Build portal drawer (desktop side / mobile bottom sheet) with dialog a11y, focus
   trap, escape, return focus, body lock, validated lines, qty/remove, subtotal,
   progress, payment note, checkout/cart links, invalid-line block, live region.
3. Wire header desktop CART + mobile CART to open drawer (keep nav links that point
   to /cart? use buttons for cart item, drawer has /cart link; menu still link).
4. Open drawer after PDP add (not Buy Now); sticky added button opens drawer.
5. CSS: transitions + reduced motion + 44px taps mobile.
6. Verify via browser probe.

## Task C — Quick Add

Files: `src/components/QuickAdd.tsx`, `src/components/ShopList.tsx`,
`src/components/Home.tsx`, `src/app/home.css`, `src/app/shop.css`.

Steps:
1. Client component: toggle size picker, mandatory size, live `/api/cart/validate`
   with existing qty + 1, add with server price, track AddToCart, open drawer.
2. Mount on shop cards, home cards, discovery cards; disabled when sold out or
   price 0; sold sizes disabled.
3. CSS editorial chips; a11y states.
4. Verify stock guard probe: at max stock rejects; stale SSR stock rejected by live
   validation; price 0 no quick add.

## Task D — Discovery

Files: `src/lib/products.ts`, `src/server/recommendations.ts`,
`src/components/ShopControls.tsx`, `src/components/ProductRail.tsx`,
`src/app/shop/page.tsx`, `src/app/product/[slug]/page.tsx`,
`src/components/ProductExperience.tsx`.

Steps:
1. Tests for query normalization/sort fallback; recommendation ordering fallback.
2. `getProducts({ collectionSlug, q, sort })` (back-compat overload); shop page
   reads q/sort, renders toolbar (search + sort, count, clear), empty state.
3. Recommendation service: curated > same drop > same collection > fallback,
   accessible only, exclude self; PDP rail with Quick Add, proper heading.
4. Drop breadcrumb link when accessible.
5. Verify queries via tests + browser.

## Task E — Complete the Look admin

Files: `prisma/schema.prisma`, `src/lib/admin-types.ts`,
`src/app/api/admin/products/route.ts`, `src/server/products.ts`,
`src/components/admin/ProductsClient.tsx`, `tests/experience.test.ts`.

Steps:
1. Schema model + relations; `npx prisma db push`; generate client.
2. Admin API: validate + replace curated rows; include in list/detail; duplicate
   copies recommendations safely; activity log.
3. ProductsClient: catalog fetch, chips multi-select max 8, load/save ids, read-only
   behavior.
4. Tests: service/API validation (unknown id/self/max) and storefront curated
   ordering/access filtering.
5. Verify admin UI via browser if credentials available, otherwise API/service +
   rendered storefront.

## Task F — Checkout/a11y polish

Files: `src/components/CheckoutForm.tsx`, `src/components/StoreHeader.tsx`,
`src/components/CartDrawer.tsx`, storefront pages `<main>` ids, CSS.

Steps:
1. Field-level validation (`aria-invalid`, `aria-describedby`), focus first invalid,
   coupon Enter, maxLength, 16px mobile inputs, alert/live regions.
2. Skip link in StoreHeader + `id="main-content"` on storefront mains; verify axe-like
   checks in `ui-audit.mjs` style (labels, landmarks, focus visible).
3. Contrast fixes for muted text under AA.
4. Verify tsc + browser audit.

## Task G — Performance, motion, final verification

Files: `ProductGallery.tsx`, `ProductExperience.tsx`, `ProductRail.tsx`,
lookbook/list sections, CSS.

Steps:
1. `decoding="async"` on non-critical images, PDP main fetchPriority/loading,
   thumbnails lazy, explicit dimensions via CSS already; below-fold lookbook
   content-visibility with intrinsic size.
2. CSS micro-interactions: cart count bump, drawer overlay/panel, quick-add reveal,
   gallery subtle fade, active button; all reduced-motion safe.
3. Final verification: unit tests, tsc, production build (on isolated port if
   needed), UI audit/flow/probes, inventory decrement/order creation test via API
   with cleanup, responsive screenshots, docs evidence.
