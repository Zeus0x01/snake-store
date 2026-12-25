# SNAKE Storefront — UI/UX Craft Audit & Safe Improvements

Date: 2026-12-22
Scope: customer storefront only (`/`, `/shop`, `/product/[slug]`, `/cart`, `/checkout`, `/about`,
`/policies`, `/size-guide`, `/track-order`, `/order/[id]`, `/pages/[slug]`, 404).
Constraint: preserve the black-and-white editorial identity, typography, layouts, CSS architecture,
CMS sections system, and all business logic. Isolated, reversible changes only.

Method: running app (Next production build, audited on `http://localhost:3000` / `:3100`)
inspected with Playwright at 1440×900 (desktop), 820×1180 (tablet), 390×844 (mobile), including a
touch-emulated (`hasTouch`) pass, a full browse → PDP → add-to-cart → cart → checkout flow, and
targeted probes. Artifacts: `tools/ui-audit.mjs`, `tools/ui-flow.mjs`, `tools/ui-probe.mjs`,
`tools/ui-access.mjs` (read-only audit helper that mints the store's own access cookie when a local
store is in `PASSWORD_PROTECTED` mode), `tools/shots/audit/` (gitignored screenshots + JSON).

---

## 1. Architecture snapshot (Phase 1)

- **Home** is server-rendered from the CMS `HomepageSection[]` (`sectionList`) with
  `hero | products | statement | cta` renderers in `src/components/Home.tsx`; unknown types
  render `null`. When CMS has no sections, the four original default sections are used, so the
  design is unchanged. Collections / drop ribbon / lookbooks are extra CMS blocks after sections.
- **Shared chrome**: `StoreHeader` (sticky on inner pages, fixed overlay on Home, mobile drawer,
  cart count from `localStorage` via `cart-client`) and `SiteFooter` (CMS footer nav + settings).
- **Shop / PDP**: `ShopList` (sizes deep-link to `/product/slug?size=`), `ProductExperience`
  (`ProductGallery` + `AddToCartPanel`), `trackMetaEvent` analytics. All client cart logic lives
  in `src/lib/cart-client.ts`; checkout posts to `/api/orders`, discounts to
  `/api/discounts/validate`; order page is server-rendered by order id (+ access token).
- **Styling**: hand-written CSS, no Tailwind. `globals.css` (tokens, reset, focus-visible,
  reduced-motion) → `store.css` (shared `st-*`: header base, buttons, cart/checkout, tables,
  order, catalog, lookbook) → `shop.css` (header/drawer, shop grid, PDP, shared footer,
  `.st-dark-page` overrides, responsive + `(pointer: coarse)` rules) → `home.css` (`.home`
  scoped dark home, local token overrides, responsive + coarse rules) → `loader.css`.
- **Breakpoints in use**: 960 (home hero/product), 899/900 (store nav, shop grid, PDP, st-two),
  760, 680 (home mobile), 620 (small mobile). Reduced motion is already handled globally and in
  each stylesheet.
- **Must not change**: CMS section rendering/order, cart localStorage schema/keys, order and
  discount API calls, analytics events, size/stock semantics, shipping/coupon math, admin CSS.

## 2. Verified issues (Phase 2/3)

| # | Area | Finding | Evidence |
|---|------|---------|----------|
| 1 | Colour names | `colorName()` has no entry for the live variant hexes `#241926`, `#5a0a1e`, `#bfbbbc`. PDP shows `#241926` as the colour value; Melton swatch accessible names are raw hex; cart lines show hex. | DB variants + PDP DOM probe |
| 2 | Inputs have no focus state on dark pages | `.st-dark-page .st-input` (0,2,0, loads later) overrides `.st-input:focus { border-color }` and the global outline is removed by `:focus { outline: none }`. Computed focus: `outline: none`, border unchanged. | flow probe `focusRing` |
| 3 | PDP internal links force full reloads | `AddToCartPanel` uses `<a href="/cart">`, `/checkout`, `/size-guide` — hard navigation replays the 1.78 s brand intro and drops SPA state. | source + grep |
| 4 | Brand intro delays every hard load | `SnakeLoader` plays for ~1.78 s on every route's hard load (ads → PDP deep link, refresh), `pointer-events: none` over live UI. | loader.css + timings |
| 5 | Mobile PDP primary action below fold | At 390×844 the `.pdp-buy` buttons sit at y≈1269 (1.5 screens). | flow probe |
| 6 | Coupon "تطبيق" button clipped | 61 px wide incl. 36 px padding; text wraps/clips on mobile. | probe + screenshot |
| 7 | Checkout payment default can dead-end | `paymentMethod` always initialises to `INSTAPAY`; if InstaPay is disabled while COD is enabled, submit stays disabled and an error shows. Lead copy also says "InstaPay only" regardless of COD. | source review |
| 8 | Home fixed header loses contrast over light images | White logo + grey nav sit on the fading gradient while a white-background product photo scrolls underneath (CART barely legible). | `_home-scrolled2-desktop.png` |
| 9 | Mobile drawer focus handling | Opening does not move focus into the drawer; Escape leaves focus on `<body>`; Tab can walk behind the full-screen panel. | source review + keyboard test |
| 10 | Small/disabled labels hard to read | `.st-pdp-page .st-size span` and `.shop-size small` are 6.5 px; disabled size opacity 0.3; `pdp-availability` / `shop-piece-stock` 7.5 px. | computed styles |
| 11 | Touch target gaps (touch context) | Colour swatches 40×40, PDP/cart qty buttons 40×40, `.st-remove` 29 px wide, `home/shop-piece-color-hint` 23 px tall. Footer nav links are ≥24 px AA-ok. | `_touch.mjs` |
| 12 | Sold-size links keyboard-focusable | `ShopList` renders sold sizes as links with `aria-disabled` but still tabbable. | source review |
| 13 | Cart "+" not disabled at max qty 9 | PDP disables at max; cart silently clamps. | source review |
| 14 | Missing `<main>` landmark | `/cart`, `/checkout`, `/track-order`, 404 use plain `div.st-wrap` (order detail already has `<main>`). | grep |
| 15 | Order summary sits after the submit button on mobile | Total is on the button, so usable, but breakdown is below the fold of the action. | flow probe |

Checked and **not** issues: no horizontal overflow on any audited route/viewport; no console or
page errors; all images have `alt`; no duplicate ids; one `h1` per page; reduced-motion blocks
exist for loader, menu, PDP, cards, smooth scroll; the white strip seen in mobile full-page
screenshots is a Playwright capture artifact (scrolled viewport pixels at the bottom are black).

## 3. User journey notes (Phase 3)

1. **Land** — Home hero, drop framing and CTAs communicate the drop; intro loader is the only delay. (fix 4)
2. **Understand drop** — Section head, statement specs, final CTA are coherent.
3. **Discover** — Home grid + Shop cards show name, price, colours, sizes, blurb, stock. Size links
   deep-link to the PDP with the size preselected (works, verified).
4. **Collections** — Filter chips (`؟collection=`) and CMS collections render only when data exists.
5. **Open product** — Gallery, arrows, thumbs, zoom, swipe work; labels are accessible.
6. **Fit/material/sizing** — Details accordion + size table + size-guide link present.
7. **Select size / add** — Clear error/ok feedback; selected size highlights. Mobile needs the
   sticky buy bar to reach the action without a 1.5-screen scroll (fix 5), and colour names must
   read as names (fix 1).
8. **Cart** — Edit qty/remove, free-shipping progress, checkout CTA all work; sizes OK. (fix 11,13)
9. **Checkout** — Form, payment selector, coupon, summary, validation all wired. (fix 2,6,7,15)
10. **Confirmation/tracking** — Order page + `/track-order` render with the same dark chrome.

## 4. GSAP assessment (Phase 4)

**Recommendation: do not add GSAP or ScrollTrigger now.**
- The valuable motion already exists and is CSS: intro loader, menu fade/slide, PDP rise/fade,
  image hover zoom, link arrow nudges, free-shipping bar.
- Staggered grid reveals / scroll-triggered section reveals would delay product content on an
  editorial commerce page and add ~50 KB JS for little conversion value; on lower-powered phones
  scroll-linked effects risk jank and layout shift.
- The two motion gaps worth solving are functional, not decorative, and are best done in CSS:
  header solidifying on scroll (fix 8) and the mobile sticky buy bar slide-in (fix 5), both
  respecting the global reduced-motion rule.

## 5. Implemented improvements (Phase 5)

1. `src/lib/colors.ts` — map `#241926`, `#5a0a1e` → «برجندي», `#bfbbbc` → «رمادي فاتح».
2. `src/components/AddToCartPanel.tsx` — use `next/link` for internal links; add mobile sticky
   buy bar (≤899 px only) portaled to `document.body` (the `.pdp-info` entrance transform would
   otherwise trap a fixed descendant). It appears when the in-page buy block is off-screen,
   mirrors the price/size state, scrolls to sizes when none is selected, and turns into
   «مراجعة السلة» after adding. No change to cart/analytics logic.
3. `src/components/CheckoutForm.tsx` — initialise payment method from enabled methods, make the
   lead copy conditional on COD availability, stop the coupon button from being clipped.
4. `src/components/StoreHeader.tsx` — solid dark header background once the overlay header
   scrolls (`is-scrolled`); focus first drawer link on open, return focus on Escape, trap Tab
   inside header + drawer, add `aria-controls`.
5. `src/components/SnakeLoader.tsx` — play the brand intro only on the Home route and only once
   per browser session; other routes / repeat visits render nothing (no delay, no flash).
6. `src/components/ShopList.tsx` — sold sizes removed from tab order (`tabIndex={-1}`).
7. `src/components/CartView.tsx` — disable "+" at max qty 9.
8. `<main>` landmarks on cart, checkout, track-order, 404 (order detail already had one). The
   cart/checkout/track-order wrappers were overwritten once by the concurrent store-control
   commit (`0011524`) and have been re-applied on top of it; checkout has `<main>` in both its
   normal and orders-paused branches (the password/status gate renders its own `<main>`).
9. `src/app/shop.css`, `home.css`, `store.css` — legibility of micro sub-labels (8 px, disabled
   opacity 0.45–0.5), touch targets (44 px swatches/qty/remove/coarse links), input focus ring,
   44 px inputs, scrolled header style, sticky bar styles, coupon/qty disabled states and
   84 px + safe-area footer padding under the mobile sticky bar so the last footer row clears it.
   The coarse colour-hint links keep a tight underline via `text-decoration` rather than a border
   moved away from the label. All selectors scoped to existing storefront surfaces; no global
   resets or token changes.

## 6. Verification evidence (Phase 5)

All runs below are against the running production build with the store-access cookie when the
concurrent store-control work had the store temporarily in `PASSWORD_PROTECTED` mode.

- **Static audit** (`node tools/ui-audit.mjs http://localhost:3100`): all 11 routes (home, shop,
  about, policies, size-guide, track-order, cart, checkout, PDP, mobile/tablet menu open) returned
  `200` at desktop/tablet/mobile with `overflowX=0`, `offscreen=0`, `noAlt=0`, `errors=0`.
- **Journey flow** (`node tools/ui-flow.mjs http://localhost:3100`, 390×844 touch, Melton PDP):
  - sticky bar `visible: true`, `onScreen: true`, text `750 EGP · SELECT SIZE · ADD TO CART`;
  - tapping the bar with no size shows «يرجى اختيار المقاس أولًا.» in the viewport and scrolls
    sizes into view (`scrollY 724`);
  - adding shows the success feedback, cart count `1`, and the bar switches to
    «CART — مراجعة السلة →»;
  - colour swatches `44×44` with labels «أسود», «برجندي», «رمادي فاتح»; colour label text «أسود»;
  - cart qty/remove `44×44`, `overflowX 0`; checkout inputs `362×44`, coupon input `301×47`,
    focus ring `rgb(255, 255, 255) solid 2px` with white border; no console or 5xx errors.
- **Targeted probes**:
  - loader: first home load `1`, home reload `0`, fresh `/shop` `0`;
  - home overlay header: transparent at top → `rgba(0, 0, 0, 0.94)` + `.is-scrolled` at
    `scrollY 1600`, header `1440×63` at top `0`, logo/nav legible over the white product photo;
  - drawer: first `.st-menu-link` focused on open, `Tab` moves to the second link, `Escape`
    closes the panel (`aria-expanded="false"`) and restores focus to `.st-menu-btn`
    (`aria-controls="st-menu-panel"`);
  - PDP desktop: sticky bar `display: none`; sub-labels `8px` / `8.5px`; desktop swatches `28×28`
    (coarse rule does not leak to fine pointers);
  - coupon button: idle `53×47` (text 23 px inside 25 px), busy `95×47` (text 65 px inside
    67 px), invalid code returns `400` and renders «كود الخصم غير صحيح».
- **Final CSS delta** (the last two CSS refinements were verified by injecting the updated
  `shop.css` / `home.css` into the running build, since rebuilding would clobber the concurrent
  session's `.next`): shop/home colour-hint links `44px` tall with underline only under
  `(pointer: coarse)` (desktop remains `23px`, border-bottom, no underline); home CTA `44px`;
  menu secondary links `44px`; PDP footer `padding-bottom: 84px`, sticky bar top `775`, last
  footer glyph bottom `746` (cleared), `overflowX 0`, zero console errors.
- **Types**: `npx tsc --noEmit` reports 0 errors in every file touched here; the only error is in
  an in-flight concurrent file (`src/app/api/admin/drops/route.ts`). CSS brace counts balanced.
- **Unit tests**: `tests/mobile.test.ts` passed; `tests/meta.test.ts` passed.
  `tests/finance.test.ts` failed at line 507 (`uncostedWarnings.inventoryQty` 8 vs expected 2) —
  it asserts absolute counts against the live DB, whose inventory was altered by the concurrent
  session's work; unrelated to the UI files changed here.
- **Limitation**: the cookie-less browser suites (`test:home`, `test:store`, `test:e2e`) could not
  be run reliably because the concurrent store-control work was actively cycling the live
  `StoreControl` row (`PASSWORD_PROTECTED` / `ONLINE`, checkout on/off) and rebuilding `.next`.
  Re-run them once that work is merged and the store is `ONLINE`.

## 7. Remaining recommendations (not implemented)

- Move the order summary above the submit button (or make it a collapsible at top) on mobile
  checkout — needs a layout decision from design.
- Cart page still says "InstaPay only" in its note; align with checkout settings when COD is
  enabled (needs settings passed into `CartView`).
- Unify the repeated "VIEW PIECE" + "فيه ألوان تانية — دوس هنا" card links into one primary link
  per card if content ownership agrees — kept as-is to avoid changing CMS copy/behaviour.
- Consider a lightweight content-visibility rule for below-the-fold lookbook sections if the CMS
  starts publishing many images.
- Product data hygiene: the Single-Zip Hoodie is currently sold out in all sizes and two sets
  have price 0 ("السعر قريبًا") — content/merchandising, not UI.
