# SDD ledger — plan: docs/superpowers/plans/2026-12-22-snake-experience-optimization.md

Spec: docs/superpowers/specs/2026-12-22-snake-experience-optimization-design.md
Workspace: existing checkout workspace (shared concurrent repo; no worktree to avoid
orphaning uncommitted Phase 1 work and shared node_modules)

Ruling: Stay in current working tree instead of creating a git worktree — Phase 1
changes are uncommitted here and node_modules/tooling are local; a worktree would
duplicate setup and risk clobbering concurrent session work. Cost if wrong: changes
share the working tree with a concurrent session and may need a commit split later.

Ruling: Keep the duplicate product-card colour-hint link (Phase 0 audit optional
item) — it is explicit CMS/QA-covered content (`home-test.ts`, `ui-probe.mjs`) and
removing it would change user-visible content and break existing QA. Cost if wrong:
two links on the same card remain; can be collapsed later with product sign-off.

---

## Handoff status — 2026-12-24

### Done (implemented; tests/build evidence where noted)
- **Phase 0 leftovers**: `getCommerceConfig()` + pure commerce copy helpers
  (`src/lib/commerce.ts`, `src/server/commerce.ts`, `/api/public/site` returns
  `commerce`); checkout grid areas so mobile order is main → summary → submit;
  shipping/payment copy aligned with DB config and Cairo-only shipping rule.
- **Task A — cart validation**: `src/lib/cart-validate.ts` (`evaluateCartLine`,
  `applyCartValidation`, `cartLineKey`), `POST /api/cart/validate` (rate-limited,
  read-only, max 30 lines), `useValidatedCart` hook (debounced sync, preserves
  adjustment notices). Tests in `tests/experience.test.ts`.
- **Task B — mini-cart drawer**: `src/components/CartDrawer.tsx`, mounted in
  `StoreHeader`; desktop side panel / mobile bottom sheet (`max-width:760px`),
  portal + dialog a11y (focus trap, Escape, return focus, body lock); header/mobile
  cart links stay `<a href="/cart">` with click interception; auto-opens after add
  (not Buy Now); blocks checkout while `unavailableKeys.size > 0`.
- **Task C — Quick Add**: `src/components/QuickAdd.tsx` mounted in `ShopList` and
  `Home` cards (existing QA selectors preserved); two-step picker with colour
  swatches only when >1 variant, mandatory size, disabled unpurchasable sizes,
  live `/api/cart/validate` guard, Meta `AddToCart`, opens drawer.
- **Task D — discovery / search / sort**: pure `src/lib/catalog-query.ts` +
  `src/lib/recommendations.ts`; `getProducts({ collectionSlug, q, sort })` with
  search over name/nameAr/code/sub/blurb/badge/slug, sort options, active-size
  filtering in `toPublic`; `ShopControls.tsx` + updated `/shop` page (count, clear,
  empty state); `src/server/recommendations.ts` + `ProductRail.tsx` (curated
  Complete the Look + related same drop/collection/fallback, drop-aware breadcrumb
  on PDP). Tests pass.
- **Task E — admin Complete the Look**: Prisma `ProductRecommendation` model pushed
  (`npx prisma db push`); admin products API validates (max 8, dedupe, no self,
  targets must exist), saves atomically in transaction, includes
  `recommendationIds` in list; `ProductsClient.tsx` has chips editor (max 8,
  unpublished marked, order = click order).
  **Pending in this task**: `duplicateProduct` in `src/server/products.ts` does not
  copy recommendations yet (plan Task E step 2).
- **Task F — checkout/a11y**: pure `src/lib/checkout-validation.ts` (mirrors order
  rules) + tests; `CheckoutForm.tsx` field-level errors (`aria-invalid`,
  `aria-describedby`, role=alert, focus first invalid), coupon Enter submit,
  maxLength limits, cart validation integrated (blocks submit when unavailable);
  skip link in `StoreHeader` + `id="main-content"` on storefront `<main>`s;
  16px mobile inputs CSS (`.st-input/.st-select/.st-textarea`); `.st-field-error`
  styling.
- **Task G — perf/motion**: `decoding="async"`/`fetchPriority` on hero/PDP/list
  images, lazy thumbs, `content-visibility` on home lookbook/collections/about
  sections, reduced-motion guards.
- **Navbar follow-up**: reverted the home scroll solid background added earlier
  (header stays transparent/gradient as originally designed).
- **Size guide quick view (new request, partially done)**:
  - `src/lib/size-guide.ts`: `SIZE_RANK`, `MEASUREMENT_LIMITS`,
    `recommendSize(heightCm, weightKg)` (weight-dominant nearest-anchor fit),
    `nearestAvailableSize(suggested, sizes)` (snaps to product sizes, tie → size up);
    tests in `tests/experience.test.ts` pass (RED→GREEN done).
  - `src/components/SizeGuideDialog.tsx`: portal dialog (focus trap, Escape,
    backdrop close, return focus, body lock), height/weight inputs (cm/kg),
    live suggestion + snap/sold-out notes + "اختيار المقاس" CTA, product table
    with recommended row highlight, tips, link to full `/size-guide` page.
  - Wired into `AddToCartPanel.tsx` (size-row `SIZE GUIDE ↗` button + accordion
    button) and `QuickAdd.tsx` (`SIZE GUIDE — اقترح مقاسك ↗` button).
  - `.sgq-*`, `.qa-guide-link`, `button.pdp-label-link`, `button.st-link` CSS
    appended to `src/app/shop.css`.
  - Standalone `/size-guide` page intentionally kept for menu/SEO/direct links.

### Verified
- `npx tsx tests/experience.test.ts` → PASS (all blocks, incl. size recommender).
- `npx tsc --noEmit` → passes for all our files. Only remaining error is in
  `tests/operations.test.ts(154,39)` — a file from the concurrent session, not
  part of this plan.
- `node tools/ui-audit.mjs http://localhost:3100` before the size-guide changes:
  all storefront routes (home, shop, about, policies, size-guide, track-order,
  cart, checkout, PDP) returned 200 on desktop/tablet/mobile with
  `overflowX=0`, `offscreen=0`, `consoleErrors=0`, `imgsNoAlt=0`.
  Report + full-page screenshots in `tools/shots/audit/`.
- Earlier `npm run build` passed (before size-guide additions).

### Pending / next steps
1. Re-run `npx tsc --noEmit`, `npx tsx tests/experience.test.ts`, other suites
   (`meta`, `products-enhancements`, `drops`, `commerce-schema`, `scheduler`,
   `store-control`), then `npm run build`.
2. Start a server (e.g. `npx next start -p 3100`) and browser-verify:
   - **Size guide quick view** on PDP and in Quick Add panel: open dialog, enter
     height/weight (e.g. 175/78 → expect L; 160/50 → S), snap/sold-out note,
     "اختيار المقاس" selects the size in host UI, Escape/backdrop/close returns
     focus, focus trap, mobile bottom sheet + no overflow; standalone `/size-guide`
     still renders.
   - **Shopping journey** (desktop + mobile): mini-cart drawer open/close and a11y,
     auto-open after add vs Buy Now, Quick Add mandatory size + stock/limit errors,
     unavailable line blocking checkout (cart + checkout page), search/sort/
     no-results, PDP rails (curated + related), admin Complete the Look editor
     save/reload, checkout field validation + coupon Enter + focus first invalid,
     skip link, reduced-motion.
3. Fix `duplicateProduct` in `src/server/products.ts` to copy
   `ProductRecommendation` rows (include `recommendations`, create copy after
   product create, exclude self id if any).
4. Investigate unrelated `tests/mobile.test.ts` failure: expected notification
   types array omits `PAYMENT_VERIFIED`, `DROP_LAUNCHED`, `SYSTEM_ALERT`,
   `TEST_NOTIFICATION` (concurrent notification work) — do not change unless
   confirmed with that owner. `tests/finance.test.ts` previously failed due
   concurrent DB data.
5. `tools/ui-font-audit.mjs` (added during UI/font check) timed out on route
   image scrolling; simplify or remove. `tools/ui-audit.mjs` is the working audit.
6. Optional polish: if desired, make menu/footer `SIZE GUIDE` link also open the
   quick view instead of navigating (currently header menu still links to
   `/size-guide`).
7. All work is uncommitted in the shared working tree; commit split with the
   concurrent session's files (`src/lib/operations.ts`, `tests/operations.test.ts`,
   `src/app/api/cart/track/route.ts`, customers files, etc.) is still pending.
