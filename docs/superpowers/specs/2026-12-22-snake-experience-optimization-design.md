# SNAKE — E-commerce Experience Optimization (Design)

Date: 2026-12-22
Status: approved scope, in implementation
Builds on: `docs/superpowers/specs/2026-12-22-storefront-ui-craft-audit.md`

## Goal

Improve conversion, discovery, checkout confidence, mobile ergonomics, accessibility
and perceived performance without changing SNAKE's black/white editorial identity,
and without inventing product, stock, pricing, content or payment data.

## Approved scope

- Mini-cart drawer (top priority): review cart, change qty/remove, see totals and
  free-shipping progress, continue shopping without leaving the page.
- Quick Add: only with an explicit, mandatory size selection and real stock limits.
- Complete the Look: only genuinely related products, curated in admin. When not
  curated, show real related products (same drop/collection) or other real active
  products as "YOU MAY ALSO LIKE".
- Lightweight search + sorting on the shop page (URL based, simple, scales).
- Checkout, accessibility and mobile polish; performance and subtle micro-interactions.
- First resolve the remaining Phase 1 audit items and verify them.

## Non-goals / constraints

- No fake recommendations, reviews, urgency, availability or hardcoded business data.
- No GSAP or animation libraries; CSS-only purposeful motion, honors reduced motion.
- No duplicate cart state: localStorage `snake_cart_v1` + `cart-client.ts` remain the
  single client cart source; `/api/orders` remains the authoritative order/stock gate.
- Do not edit concurrent-session files unnecessarily. Do not fake product data in DB.
- Preserve existing selectors covered by QA tools (`.pdp-buy .pdp-add`, `.st-ok`,
  `.st-mobile-cart`, `.home-piece-color-hint`).

## Architecture

### Commerce config (single source of truth for storefront copy)

- `src/server/commerce.ts` — `getCommerceConfig()` reads `general` + `checkout`
  settings, shipping config, and InstaPay capability (`instapayEnabled()`) using the
  same rules as checkout/order creation.
- Passed as props to `CartView`, `AddToCartPanel` (via `ProductExperience` / PDP
  page), drawer (via `StoreHeader` props fetched or passed) and shop service strip.
  Cart/PDP copy derives from it instead of `NEXT_PUBLIC_SHIPPING_*` or hardcoded
  "InstaPay only".
- `src/lib/commerce.ts` — pure helpers: labels/notes + `paymentSummary`.

### Cart validation

- `POST /api/cart/validate` — body `{ items: [{ productId, size, color, qty }] }`.
  Server reuses the order rules: active + non-scheduled product, size exists and is
  active, drop accessibility/purchasability, price (size override or product price)
  > 0, stock. Returns per-line `{ ok, reason, price, stock, name, nameAr, slug, image,
  color, maxQty }` and `subtotal`. Rate-limited, no writes.
- Client pure helper `src/lib/cart-validate.ts` applies validation to localStorage:
  clamps qty to available stock, updates price/image/name snapshots, keeps invalid
  lines visible with a reason and `qty` unchanged, reports adjustments. Tested with
  TDD. Shared hook `useValidatedCart` runs validation on drawer/cart mount and cart
  changes (debounced), so stock/price changes are visible before checkout.
- Quick Add calls `/api/cart/validate` before adding (qty = existing line qty + 1)
  and refuses to exceed stock; order API still re-checks within its transaction.

### Mini-cart drawer

- `CartButton`/header controls call `openCartDrawer()` from `cart-client.ts`
  (custom event, same pattern as cart subscription). `CartDrawer` is mounted once by
  `StoreHeader`, rendered via portal to `document.body`.
- Opens automatically after add-to-cart (not Buy Now, which goes to checkout).
- Desktop: side panel anchored to the inline-end side; mobile: bottom sheet.
  Dialog semantics (`role=dialog`, `aria-modal`, labelled title), focus moved in,
  Tab trap, Escape closes, focus returns to trigger, body scroll lock, overlay click
  closes, `aria-live` line-change notices.
- Shows lines with qty stepper (stock aware), remove, price snapshots, subtotal,
  free-shipping progress (DB shipping threshold), payment note from commerce config,
  "متابعة الدفع" (/checkout) and "عرض السلة" (/cart) plus "متابعة التسوق" close.
  Invalid lines block checkout with inline reason and remove action.

### Quick Add

- `src/components/QuickAdd.tsx` client component embedded in product cards
  (`ShopList`, home product cards, discovery cards). Only rendered when priced and
  in stock. Expands mandatory size chips (out-of-stock disabled), confirm button
  disabled until a size is selected; on submit validates against live stock, adds
  with current server price, tracks Meta `AddToCart`, opens mini-cart. Errors shown
  inline with `role=alert`; Escape closes the size picker.
- Existing card links (image, title, size chips, view piece, colour hint) kept.

### Discovery

- Shop toolbar (`ShopControls` client, URL params `q`, `sort`, collection preserved):
  compact search + sort (newest, price asc/desc) + result count + clear filters.
  Server query in `getProducts` supports `q`/`sort`; accessible, no JS-only search
  requirement (GET form works, sort submits the form).
- PDP discovery section via `src/server/recommendations.ts`:
  1. admin-curated Complete the Look (`ProductRecommendation`), ordered;
  2. same live/accessible drop pieces, labelled `MORE FROM <DROP NAME>`;
  3. same collection pieces;
  4. remaining active accessible products (fallback `YOU MAY ALSO LIKE`).
  Only real, accessible products, never the current product. Cards reuse quick add.
- PDP breadcrumb links to current drop landing when an accessible drop exists.

### Complete the Look admin

- Prisma model `ProductRecommendation` (`productId`, `recommendedProductId`, kind
  default `COMPLETE_THE_LOOK`, position, unique + cascade delete). `recommendedProduct`
  and `product` relations on `Product`.
- Admin product API (`/api/admin/products` create/update, duplicate):
  validates `recommendationIds` (max 8, existing products, no self), replaces curated
  rows in a transaction, logs activity. `toAdminProduct`/admin types include ids.
- Products admin editor: "COMPLETE THE LOOK" section with product chips (exclude
  self, max 8), loaded from admin catalog, saved with product. Disabled for read-only.
- Storefront only uses curated rows whose target is active/contracted/accessible.

### Checkout, a11y, mobile

- Checkout layout grid areas: mobile order = fields/payment/coupon → summary →
  submit; desktop = left column (main + submit) + sticky summary.
- Inputs 16px on mobile (no iOS zoom), `aria-invalid` / `aria-describedby` on
  required fields, inline field errors, focus first invalid field, coupon Enter
  applies without submitting order, `role=alert`/`aria-live` messages, maxLengths,
  phone `dir=ltr`/inputMode.
- Skip link `→ #main-content` from StoreHeader; storefront `<main>` gets
  `id="main-content"`; visible focus styles; drawer/menu semantics; contrast check
  (steel on black is #aaa ≥ 7:1; lighten any failing muted text).

### Performance & motion

- Non-critical images `decoding="async"`; explicit width/height or aspect-ratio;
  PDP first image eager + `fetchPriority="high"`, gallery thumbs lazy; home hero
  already high priority. `content-visibility:auto` on below-fold lookbook section
  with intrinsic size.
- Cart count bump, drawer/overlay transitions, free-ship width transition, subtle
  gallery fade/quick-add reveal, all disabled under `prefers-reduced-motion: reduce`.

## Phased delivery & verification

- **Phase 0** — audit leftovers: checkout mobile summary/submit order, cart/PDP copy
  aligned to DB settings, header menu meta dynamic, keep duplicate colour-hint link
  (covered by existing home/store QA and CMS copy; documented ruling).
- **Phase A** — commerce config + cart validation + pure sync helper + TDD tests.
- **Phase B** — mini-cart drawer + header wiring + auto-open on add.
- **Phase C** — Quick Add on shop/home/discovery, live stock guard.
- **Phase D** — shop search/sort + PDP discovery sections + drop breadcrumb.
- **Phase E** — Complete the Look schema/admin/API + storefront curated section.
- **Phase F** — checkout mobile/a11y polish, skip link, dialog semantics, contrast.
- **Phase G** — image/perf hints, reduced-motion micro-interactions, final QA.

Verification each phase: `npx tsc --noEmit`, relevant unit tests, production build,
browser UI audit/flow on the running build, probes for the new interactions,
inventory/order integrity checks, and mobile/desktop responsive checks.
