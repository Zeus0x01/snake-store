# SNAKE Commerce OS Expansion + Native Mobile App Design

Date: 2026-12-22
Status: Proposed — awaiting approval

## Goal

Complete the missing Admin Commerce OS capabilities without rebuilding existing working modules, then add a separate native React Native/Expo admin app that reuses the same SNAKE backend, database, business logic, auth, RBAC, and audit trail.

Two delivery tracks:

1. **Web Admin/Backend gap implementation** — Store Control, Drop lifecycle, Launch Scheduler, Product/Customer/Discount/Operations enhancements, Automation engine, Integrations Hub, audit coverage, navigation.
2. **Native Expo app** — dedicated Android-first mobile client with native screens, bearer auth + secure storage + biometrics, Expo push notifications, camera/gallery upload, and APK/AAB builds.

## Audit Summary (What Exists vs What Is Missing)

### Existing and working — preserve

- Product/Inventory/Collections CRUD, per-size stock, atomic checkout decrement, inventory movement ledger, low-stock/out-of-stock notifications, restock on cancel/full refund/whole return, inventory valuation.
- Orders lifecycle, fulfillment status, payment verification, partial refunds with idempotency, internal notes, tracking fields, customer tracking API, CSV export, single/bulk status changes.
- Customers auto-upsert, profiles, basic segments, notes (create/read), newsletter list/delete/CSV.
- Discounts admin CRUD, scoping, dates, usage/per-customer limits, server-side validate + authoritative order-time recomputation/redemption.
- CMS homepage sections draft/publish/preview, hero, announcement draft/publish, content pages, nav, templates, lookbooks, media upload validation, revisions.
- Finance module (P&L, cash flow, expenses, capital, ad spend, reports, valuation, refunds) and Meta Ads/Pixel/CAPI integration with OAuth/sync/CAPI dedupe/retry.
- Auth/RBAC (4 roles, 28 permissions), sessions, origin/CSRF checks, audit logs, notification catalog/preferences, Web Push/VAPID, PWA manifest/service worker/offline fallback.
- Meta sync cron with `CRON_SECRET` bearer auth.

### Broken / incomplete existing behavior — fix first

- `maintenanceMode` is stored but never enforced on storefront or orders.
- `Product.scheduledFor` and `Drop.status='SCHEDULED'` are dead fields; no scheduler executes them.
- Checkout shipping uses env values in `createOrder` but admin settings in the checkout UI, so displayed and charged shipping can differ.
- Per-size `priceOverride` is ignored in storefront display/cart while server order pricing uses it.
- Bulk order cancel passes an override reason that can force-cancel shipped/delivered orders.
- Cancelled orders keep `DiscountRedemption` rows and consume global usage limits; per-customer check uses un-normalized phone.
- Inventory low-stock count uses hardcoded `<= 3` in API while UI uses `lowStockLimit`.
- Notification dedupe keys for payment-verification/attention contain `Date.now()`; `PAYMENT_VERIFIED` is missing from the preference catalog.
- Settings PATCH accepts arbitrary values; order prefix/default status/allowAdminCancel settings are unused.
- Deleting a product size with stock loses stock without an inventory movement.
- Rate limiter double-counts first request and is non-atomic; several sensitive routes are unthrottled.

### Missing capabilities — implement

- Store Control modes (online/offline, maintenance, coming soon, password-protected, disable checkout, emergency kill switch), custom maintenance/coming-soon pages, store status scheduling.
- Drop lifecycle (Draft → Scheduled → Live → Sold Out/Closed → Archived), countdown, early access, private access codes, drop landing pages, automatic activation/closure/archive, sold-out state, drop-scoped discounts.
- Central Launch Scheduler with timeline/calendar, task states, cron execution, idempotent claiming, retry/error logging, cancellation.
- Product bulk editing, bulk price, bulk inventory, duplication, visibility scheduling, historical cost table, product-side drop assignment, advanced collection metadata.
- Discount types: free shipping, BXGY, first-order, automatic discounts, drop-specific, customer-specific; server validation at checkout.
- Customer tags, manual/automatic VIP, proper LTV/new-vs-returning, abandoned cart tracking, editable notes, configurable risk indicator (advisory only).
- Automation engine: configurable triggers/actions, enable/disable, execution history, per-action logs, retries, duplicate prevention, no double financial/inventory execution.
- Operations: shipping provider configuration, printable labels/tracking URLs, bulk order processing, item-level returns, exchanges, order risk indicators.
- Integrations Hub composing Meta, Pixel, CAPI, Shipping, Email, WhatsApp, Analytics status without duplicating Meta credentials or faking unimplemented providers.
- Audit coverage for store status, drop launches, product publication, price/discount/finance/permission/integration/automation events.
- Mobile-friendly Admin navigation reorganization and all-screen responsive fixes.
- Native Expo mobile client, bearer auth/refresh, secure token storage, biometrics, device push registration, Expo push delivery, camera/gallery upload, deep linking, read-only offline caching.

## Architecture Decisions

### Backend and database

- Preserve Next.js 15 App Router, TypeScript, Prisma/PostgreSQL, existing tables and business services. All schema changes are additive; no table replacement.
- New server modules:
  - `src/server/store-control.ts` — store state read/write, scheduling, storefront gate, checkout gate, password hashing/cookie verification.
  - `src/server/scheduler.ts` — `ScheduledTask` claim/execute/retry/cancel, handlers for product publish, drop launch/close/archive, content publish, announcement, hero, discount start/end, store status; task creation helper used by module APIs.
  - `src/server/drops.ts` — drop lifecycle, access codes/early access, public drop loader, sold-out detection.
  - `src/server/automations.ts` — trigger dispatch, conditions, action executor, run/action logs, retries, idempotency.
  - `src/server/operations.ts` — shipping providers, labels/tracking URLs, returns, exchanges, order risk.
  - `src/server/integrations.ts` — provider status composition from existing Meta/settings/shipping/analytics.
  - `src/server/mobile-auth.ts` — bearer login/refresh/logout/session introspection.
  - `src/server/push.ts` (or extend `notifications.ts`) — Expo push delivery alongside Web Push, device token management/revocation.
- Every sensitive admin mutation uses existing `requireAdminApi(permission)` + `requireMutationOrigin` + rate limiting + `logActivity`.
- New permission keys (OWNER gets all; MANAGER gets operational ones; CONTENT_EDITOR gets content scheduling; ORDER_STAFF unchanged):
  - `store.control`, `scheduler.manage`, `automation.view`, `automation.manage`, `integrations.view`, `integrations.manage`, `operations.manage`.
  - Reuse existing permissions for products/inventory/orders/customers/discounts/drops/content.
- Storefront enforcement:
  - `getStoreControlState()` evaluates scheduled/active state and returns allowed/mode/checkout.
  - Storefront pages use a shared gate helper/component; admin routes and `/api/admin/*` bypass it.
  - `POST /api/orders` and checkout reject when store is unavailable or checkout disabled with a machine-readable error code; browsing remains available when only checkout is disabled.
  - Password-protected mode sets a signed HttpOnly store-access cookie after server verification; no customer account system is invented.
  - Offline/maintenance/coming-soon/emergency render dedicated pages; admin users can always access `/admin`.
- Scheduler reliability:
  - `ScheduledTask` uses conditional claim (`SCHEDULED → RUNNING` with `runAt <= now`), unique `dedupeKey`, attempts/error, statuses `DRAFT | SCHEDULED | RUNNING | PUBLISHED | FAILED | CANCELLED`.
  - Cron endpoint `/api/cron/scheduler` guarded by `CRON_SECRET`, registered in `vercel.json` (frequent schedule) and combined with opportunistic due-task processing on public storefront requests (throttled) so time-sensitive releases still execute without an admin logged in.
  - Handlers are idempotent and use transactions/conditional updates for stock/order-sensitive work.
- Drops:
  - Extend `Drop` with description, `earlyAccessAt`, `closeAt`, `accessMode`, `archivedAt`; keep existing `slug`, `releaseDate`, `isCurrent`, cover.
  - Add `DropAccessCode` (hashed code, label, maxUses, uses, expiresAt, active) and cookie-based access grant.
  - Public `/drops/[slug]` page with countdown, product grid, limited stock/sold-out indicators, access-code form; home ribbon links to live drop.
  - Product visibility/purchase checks consider drop access: products assigned only to non-live/inaccessible drops are hidden or blocked server-side; live drop products are visible, sold-out products remain visible but not buyable.
  - Drop launch/close/archive transitions scheduled automatically and logged; previous live drop archived when a new drop goes live (configurable).
- Discounts:
  - Extend existing `Discount` engine, no second engine: new types `FREE_SHIPPING`, `BXGY`, `FIRST_ORDER`; fields `automatic`, `buyQuantity`, `getQuantity`, `dropId`, relations `DiscountCustomer`.
  - Add `Order.shippingDiscount` for free-shipping; `discountAmount` remains item discount.
  - Automatic discounts resolved server-side; validate preview and order creation share one calculation function. Drop/customer/first-order eligibility enforced server-side. Cancelled orders release redemption usage; per-customer limit uses normalized customer identity; limit enforcement inside transaction/lock.
- Customers:
  - Add `Customer.tags String[]`, `vipOverride Boolean?`, `CustomerRisk` computed on read (not stored decision), `AbandonedCart` model + public cart tracking endpoint + admin list, note edit/delete.
  - Risk factors documented: cancelled/returned/refunded orders, high cancellation ratio, unpaid orders, new customer, high COD total; score/level advisory only, never auto-reject.
  - Customer LTV/segments computed from non-cancelled net paid orders; summary cards independent of active filter; DB pagination/search.
- Products/Inventory:
  - Add `ProductCostHistory`; record product/size cost changes. Fix per-size price display, size deletion stock ledger, low-stock threshold, shipping settings in order creation, bulk cancel override.
  - Bulk endpoints/actions: bulk field edit, bulk price (set/increase/decrease fixed/percent), bulk inventory (set/adjust per size), duplicate product (new IDs/SKUs, draft, copies variants/images/collections/drop links). Preserve existing IDs on updates.
  - Product scheduling writes `scheduledFor` and creates scheduler task; product editor exposes drop assignment.
- Automation:
  - Models: `AutomationRule` (name, trigger, conditions, actions, enabled, timestamps), `AutomationRun` (rule, eventKey/dedupeKey, status, attempts, input/result/error, timestamps), `AutomationActionLog` (runId, actionIndex, actionType, status, attempts, result/error; unique run+actionIndex), `InternalTask`.
  - Triggers wired from existing services: `NEW_ORDER_CREATED`, `ORDER_DELIVERED`, `PAYMENT_VERIFIED`, `STOCK_BELOW_THRESHOLD`, `DROP_LAUNCH_TIME_REACHED`, `DISCOUNT_EXPIRED`, `ORDER_CANCELLED`.
  - Actions: admin notification, customer notification (order tracking event), storefront content update (validated section/announcement), activate/close drop, low-stock alert, create internal task.
  - Dedupe: unique `(ruleId, eventKey)` prevents duplicate runs; per-action unique key + conditional status prevents double execution; retries only failed actions; financial/inventory actions use existing idempotency keys.
- Operations:
  - `ShippingProvider` model with encrypted credentials (API mode config only where real adapter exists; otherwise manual provider + tracking URL template), printable label route/UI, order bulk actions extended safely, `OrderReturn` + `OrderReturnItem` with item-level restock/refund, `OrderExchange` + items with stock movement on completion, computed order risk indicators.
  - No fake carrier API calls; manual label template and tracking URLs are real. Carrier adapters can plug in when credentials exist.
- Integrations Hub:
  - `/admin/integrations` page + API composing live status from existing Meta integration, shipping providers, email/WhatsApp settings, analytics/pixel. Meta connect/disconnect/reconnect reuses existing OAuth/disconnect functions. Unimplemented providers are labeled honestly as configuration-only, not "connected".
- Admin UI:
  - Reorganize sidebar into OVERVIEW, COMMERCE, BRAND & RELEASES, BUSINESS, CONTROL; reuse existing routes; add new pages: Store Control, Launch Scheduler, Operations (or Shipping & Returns), Automations, Integrations, Tasks; keep existing pages and desktop behavior.
  - Mobile-first responsive fixes for all screens (shared mobile shell/navigation, card lists for tables, touch targets, safe areas, bottom sheets, sticky task bars) without redesigning desktop.
  - Existing PWA remains; do not delete or break it.

### Native mobile app (React Native + Expo)

- Separate `mobile/` Expo project (TypeScript, Expo Router, React Query, Expo Notifications, SecureStore, LocalAuthentication, ImagePicker/ImageManipulator, AsyncStorage query persistence). Android first; iOS-compatible architecture.
- Auth:
  - New `MobileSession` model (adminId, accessTokenHash, refreshTokenHash, access/refresh expiry, device metadata, revokedAt).
  - Endpoints: `POST /api/admin/auth/login`, `POST /api/admin/auth/refresh` (rotate refresh token), `POST /api/admin/auth/logout` (revoke session + device push tokens), `GET /api/admin/auth/me` (admin, role, permissions, expiry).
  - `requireAdminApi` accepts existing cookie session OR Bearer access token; same RBAC checks. Password/role/deactivation/logout revoke mobile sessions. Tokens stored only in `expo-secure-store`; no secrets in app bundle. 401 triggers one refresh attempt, then lock/logout.
  - Biometric lock via `expo-local-authentication` when device supports it and user enables it; never stores passwords.
- API additions for mobile:
  - `/api/admin/overview` gated on `overview.view` (fixes ORDER_STAFF dashboard mismatch).
  - `/api/admin/push/device` register/unregister device; extend push test/status; Expo push sender in notification delivery with `NotificationDelivery.channel='EXPO'`.
  - `PushDevice` model: adminId, provider `EXPO`, platform, tokenHash unique, tokenEnc (existing AES-GCM helper), deviceId/name, appVersion, enabled, revokedAt, lastSeenAt.
  - JSON report support for finance reports or mobile-safe report endpoint; compact projections where needed. Existing CRUD endpoints reused with bearer auth.
- Push:
  - Expo push token registration on login/permission grant, refresh handling, logout unregister.
  - Server sends Expo push messages (chunked) with safe title/body/url/data; preferences and `_SOUND` reused; dedupe via `NotificationDelivery`; auto-revoke on `DeviceNotRegistered`; test push caller-only.
  - Triggers include new order, payment submitted/verified/verification required, cancellation, low/out of stock, order attention, drop launch, system alert.
  - Android channels `snake_orders` / `snake_orders_silent`; foreground handler + local notification/toast; background/terminated delivery via OS; notification tap deep-links to order/screen; cold-start pending route handled.
  - Requires Expo project ID + Firebase/FCM credentials (`google-services.json`) for real device push; app must report configuration errors honestly. Web Push remains for PWA.
- Native screens:
  - Login/unlock, Dashboard, Orders (filters/search/pull-to-refresh), Order Details (status, fulfillment, tracking, payment review, notes, timeline, cancel with reason, refund where permitted), Products (list/edit/create, image picker/camera/upload, status/price/stock/drop), Inventory (stock adjust, low stock), Customers (list/detail/tags/notes/risk), Finance (summary/reports/expenses view), Marketing & Meta Ads (status/sync/connect link), Drops & Releases (lifecycle/access codes), Store Control (modes/checkout/kill switch), Notifications (center/preferences/test push), Settings (profile/logout/biometric toggle).
  - Native UI: charcoal/bone/grey/muted moss, native navigation stacks/tabs, skeleton/loading/empty/error states, pull-to-refresh, keyboard-safe forms, read-only offline cache via React Query persistence, no offline mutations appearing successful.
- Build/release:
  - Expo config for Android package `com.snake.admin`, version 1.0.0, adaptive icon/splash from SNAKE assets.
  - Deliver dev build instructions, signed release APK, and AAB via local Gradle/prebuild (or EAS if credentials available). Document environment (`EXPO_PUBLIC_API_URL`, project ID, `google-services.json`), signing keystore handling, and build commands.
  - Do not claim production-ready until real-device tests complete; report credential-dependent items honestly.

## Data Model Additions (Additive)

- `StoreControl` singleton + `ScheduledTask` (central scheduler) + `ScheduledRun`/use task attempts/errors; `Drop` fields, `DropAccessCode`; `Discount` fields + `DiscountCustomer`; `Order.shippingDiscount`; `Customer` tags/vip fields + `AbandonedCart`; `ProductCostHistory`; `AutomationRule`, `AutomationRun`, `AutomationActionLog`, `InternalTask`; `ShippingProvider`, `OrderReturn`, `OrderReturnItem`, `OrderExchange`, `OrderExchangeItem`; `MobileSession`; `PushDevice`.
- Migration is additive, applied through existing Prisma db push/migration workflow; no destructive changes.

## Phases

1. **Foundations + correctness fixes**: schema additions, auth/mobile session foundations, store control service + gates, scheduler core + cron, fix known broken behaviors (shipping, size price, discounts, notification dedupe, low stock, bulk cancel).
2. **Commerce gaps**: drops lifecycle/pages/access codes, product bulk/duplicate/scheduling/cost history, discount types/automatic/customer/drop scoping, customer tags/VIP/risk/abandoned carts/notes, launch scheduler UI/API.
3. **Operations/automation/integrations/audit/nav**: shipping providers/labels/bulk orders/returns/exchanges/risk, automation engine + UI, integrations hub, audit coverage, sidebar reorganization, mobile-responsive admin.
4. **Native Expo client + push backend**: Expo app scaffold/design system/auth/secure storage/biometrics, screens, media upload, Expo push delivery/device APIs, deep links, offline cache, tests.
5. **Builds + verification**: deploy backend, apply schema, run unit/smoke/e2e tests, build signed APK/AAB, verify install/device tests where possible, document setup and honest limitations.

## Testing and Acceptance

- Unit tests for store control gates/password cookie/scheduling; scheduler claim/dedupe/retry/state transitions; drop access/early access/lifecycle; discount types/eligibility/usage release; customer risk/LTV; automation dedupe/no-double-execution/retries; operations returns/exchanges/stock idempotency; bearer auth/refresh/revocation; push payload safety/Expo ticket handling; mobile API projections.
- Production web smoke / Playwright:
  - Store online/offline/maintenance/coming soon/password/checkout-disabled/kill switch; admin still accessible.
  - Scheduled drop launch and content publication via cron without admin session.
  - Early access restrictions enforced server-side.
  - Discount validation for percent/fixed/free-shipping/BXGY/first-order/automatic/drop/customer.
  - Automation triggers do not execute twice; failure/retry history visible.
  - Existing orders, finance, Meta, inventory, PWA regressions.
  - Mobile viewport navigation/workflows and no horizontal overflow.
- Native app checks: TypeScript/tests; dev build; APK/AAB build and signature/manifest checks; device tests for login/logout/session persistence, foreground/background/terminated push, tap-to-order, order status edit, product edit, inventory update, finance view, biometrics, network failure, unauthorized access, and web/storefront reflection. Where real-device or Firebase/Expo credentials are unavailable, report pending verification explicitly.

## Out of Scope / Honest Limitations

- No second backend/database or duplicated business logic.
- No fake carrier/email/WhatsApp/analytics integrations: providers without real adapters show configuration-only status.
- No customer account system beyond the existing password-protected storefront gate.
- iOS build/test is future-compatible but Android is the first deliverable.
- Live push requires Expo/Firebase credentials; live Meta remains credential-dependent as previously documented.
