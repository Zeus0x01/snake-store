# Commerce OS Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the missing core Commerce OS backend/admin capabilities (scheduler, store control, drop lifecycle, product/customer/discount enhancements, correctness fixes) without rebuilding existing modules.

**Architecture:** Extend the existing Next.js 15 App Router + Prisma/PostgreSQL backend with additive schema models and focused server modules. Reuse existing auth/RBAC, audit, inventory, CMS, discount, order, and admin UI patterns. Enforce every rule server-side and keep desktop admin intact.

**Tech Stack:** Next.js 15, TypeScript, Prisma 6, PostgreSQL/Neon, zod, existing Playwright/tsx tests.

**Spec:** `docs/superpowers/specs/2026-12-22-snake-commerce-os-native-mobile-design.md`

## Global Constraints

- Preserve existing tables, IDs, routes, PWA, storefront, and working modules; changes are additive.
- No mock data or fake integrations.
- Every admin mutation requires server-side permission check + `requireMutationOrigin` + `logActivity`.
- Use `Africa/Cairo` day boundaries where dates are interpreted for business reporting; scheduling timestamps are stored UTC.
- Use transactions/conditional updates for stock, order, discount redemption, and scheduler/automation claiming.
- Do not expose secrets or tokens in APIs/logs; encrypt sensitive credentials with existing `src/lib/secrets.ts`.
- Run `npm test`, `npx tsc --noEmit`, and relevant build/smoke checks before finishing tasks that touch build surfaces.

## Review Focus

- Store gate must never block `/admin` or `/api/admin/*`; checkout-disabled mode must still allow storefront browsing.
- Scheduler must not execute the same task twice under concurrent cron/storefront triggers and must retry failures safely.
- Drop access checks must be enforced on both product listing and `POST /api/orders` (not just UI).
- Discount math must use the same server function in preview and order creation; cancelled orders must release usage.
- All new admin APIs must return machine-readable error codes and enforce permissions for non-owner roles.

---

### Task 1: Additive schema, permissions, and data normalization

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/normalize-commerce.ts`
- Modify: `src/lib/permissions.ts`
- Modify: `src/app/admin/(panel)/layout.tsx` (only if permission labels/types needed)
- Test: `tests/commerce-schema.test.ts`

**Interfaces:**
- Produces Prisma models/fields: `StoreControl`, `ScheduledTask`, `DropAccessCode`, `DiscountCustomer`, `AbandonedCart`, `ProductCostHistory`, `AutomationRule`, `AutomationRun`, `AutomationActionLog`, `InternalTask`, `ShippingProvider`, `OrderReturn`, `OrderReturnItem`, `OrderExchange`, `OrderExchangeItem`, `MobileSession`, `PushDevice`; fields listed in the spec plus:
  - `Order.shippingDiscount Int @default(0)`
  - `Customer.tags String[] @default([])`, `Customer.vipOverride Boolean?`
  - `Discount.automatic Boolean @default(false)`, `Discount.buyQuantity Int?`, `Discount.getQuantity Int?`, `Discount.dropId String?`
  - `Drop.earlyAccessAt DateTime?`, `Drop.closeAt DateTime?`, `Drop.archivedAt DateTime?`, `Drop.requireAccessCode Boolean @default(false)`
  - `Product` relations for cost history/exchange items; `AdminUser` relations for mobile sessions/push devices/cost changes.
- Produces permission keys: `store.control`, `scheduler.manage`, `automation.view`, `automation.manage`, `integrations.view`, `integrations.manage`, `operations.manage`. Grant all to OWNER, all except `automation.manage`? -> Decision: grant all seven to OWNER and MANAGER; grant none to CONTENT_EDITOR/ORDER_STAFF (module-specific existing permissions remain sufficient for those roles).
- Produces `prisma/normalize-commerce.ts`: creates singleton `StoreControl` if missing, converts legacy `Drop.status = 'PUBLISHED'` to `'LIVE'`, and exits non-zero on failure.

- [ ] **Step 1: Add models/fields to `prisma/schema.prisma`** exactly as named above; use `@db.Decimal(14, 2)` for money fields, `@db.Text` for encrypted/error fields, indexes on `(status, runAt)` for `ScheduledTask`, `(adminId, revokedAt)` for `MobileSession`/`PushDevice`, `(ruleId, eventKey)` unique for `AutomationRun`, `(runId, actionIndex)` unique for `AutomationActionLog`.
- [ ] **Step 2: Update `src/lib/permissions.ts`** with the seven keys and role grants (OWNER/MANAGER all; CONTENT_EDITOR/ORDER_STAFF unchanged).
- [ ] **Step 3: Run `npx prisma db push` and `npx prisma generate`**; fix any relation errors. Do not use destructive flags.
- [ ] **Step 4: Add and run `prisma/normalize-commerce.ts`** (`npx tsx prisma/normalize-commerce.ts`).
- [ ] **Step 5: Write `tests/commerce-schema.test.ts`** asserting permission grants, that schema text contains all new models/fields, and that key defaults are additive. Run `npx tsx tests/commerce-schema.test.ts`.
- [ ] **Step 6: Run `npx tsc --noEmit` and commit** (`feat: add commerce os schema and permissions`).

### Task 2: Launch Scheduler core, cron, API, and admin timeline

**Files:**
- Create: `src/server/scheduler.ts`
- Create: `src/app/api/admin/scheduler/route.ts`
- Create: `src/app/api/cron/scheduler/route.ts`
- Create: `src/app/admin/(panel)/scheduler/page.tsx`
- Create: `src/components/admin/SchedulerClient.tsx`
- Modify: `vercel.json`
- Modify: `src/components/admin/AdminShell.tsx` (add `/admin/scheduler` nav item, permission `scheduler.manage`)
- Modify: `src/lib/permissions.ts` if needed for label
- Test: `tests/scheduler.test.ts`

**Interfaces:**
- Produces:
  - `export type ScheduledTaskType = 'PRODUCT_PUBLISH' | 'DROP_LAUNCH' | 'DROP_CLOSE' | 'DROP_ARCHIVE' | 'SECTION_PUBLISH' | 'PAGE_PUBLISH' | 'ANNOUNCEMENT_PUBLISH' | 'DISCOUNT_START' | 'DISCOUNT_END' | 'STORE_STATUS';`
  - `export async function scheduleTask(input: { type: ScheduledTaskType; targetType: string; targetId?: string | null; payload?: Record<string, unknown>; runAt: Date; dedupeKey?: string | null; createdById?: string | null; maxAttempts?: number }): Promise<{ id: string }>`
  - `export async function cancelTask(id: string, adminId?: string | null): Promise<boolean>`
  - `export async function runDueScheduledTasks(opts?: { limit?: number; now?: Date }): Promise<{ processed: number; published: number; failed: number; skipped: number }>`
  - `export async function processScheduledTasksThrottled(now?: Date): Promise<void>` (skips if last opportunistic run < 20s via StoreSetting `scheduler:last-opportunistic`, catches errors)
  - `export function registerScheduledHandler(type: ScheduledTaskType, handler: (task: ScheduledTask) => Promise<void>): void` for future modules/tests; default handlers for `STORE_STATUS` call `applyScheduledStoreStatus` (imported lazily to avoid cycle), `DROP_LAUNCH/CLOSE/ARCHIVE` call drop lifecycle helpers when present, `PRODUCT_PUBLISH` updates product active/status/publishedAt, `SECTION_PUBLISH`/`PAGE_PUBLISH`/`ANNOUNCEMENT_PUBLISH` publish drafts, `DISCOUNT_START/END` toggle active.
- Claiming: `updateMany({ where: { id, status: 'SCHEDULED', runAt: { lte: now } }, data: { status: 'RUNNING', attempts: { increment: 1 }, startedAt: now } })`; only process if count===1. On success `status:'PUBLISHED', completedAt`; on error `status: attempts >= maxAttempts ? 'FAILED' : 'SCHEDULED'`, store `lastError`, next retry `runAt = now + attempts*5min`.
- API `GET /api/admin/scheduler` (`scheduler.manage`): returns `{ ok:true, tasks }` ordered `runAt asc`, optional `status` filter. `POST`: actions `{action:'create', type, targetType, targetId?, payload?, runAt}` (validate ISO future date, known type) or `{action:'cancel', id}` or `{action:'retry', id}`; rate limit 60/10min; audit `SCHEDULER_TASK_CREATED|CANCELLED|RETRIED`.
- Cron `GET /api/cron/scheduler`: copy `safeEqual`/`CRON_SECRET` guard from meta-sync route; calls `runDueScheduledTasks({limit:50})` and returns counts. Add `vercel.json` cron `{ "path": "/api/cron/scheduler", "schedule": "* * * * *" }` while preserving meta-sync.
- Admin page `/admin/scheduler`: timeline/list grouped by date, status badges, create form (type/target/date), cancel/retry buttons, loading/error/empty states. Uses `adminFetch` and `useToast` patterns from existing admin components.
- `processScheduledTasksThrottled()` called from public storefront entry/status helper in Task 3; tests can call `runDueScheduledTasks` directly.

- [ ] **Step 1: Write `tests/scheduler.test.ts`** with DB-backed cases using unique test records and cleanup in `finally`: create due task, run twice concurrently/sequentially -> one published, one skipped/no duplicate handler; failing handler -> attempts increment and failure state after maxAttempts; cancel prevents execution; dedupeKey returns existing task; permission check via route not unit needed.
- [ ] **Step 2: Implement `src/server/scheduler.ts`** with claim/retry/handlers; register default handlers; make handler idempotent (`updateMany` with status guard). For unknown handler type, mark FAILED with `'No handler registered'`.
- [ ] **Step 3: Implement API + cron route** with auth/origin/rate-limit/audit.
- [ ] **Step 4: Implement page/client** using existing admin design classes; add nav entry in `AdminShell.tsx`.
- [ ] **Step 5: Run `npx tsx tests/scheduler.test.ts`, `npx tsc --noEmit`; commit** (`feat: add launch scheduler`).

### Task 3: Store Control service, gates, API, and admin UI

**Files:**
- Create: `src/server/store-control.ts`
- Create: `src/lib/store-control.ts` (pure state/password-cookie helpers for unit tests)
- Create: `src/app/api/admin/store-control/route.ts`
- Create: `src/app/api/store-access/route.ts`
- Create: `src/app/store-access/page.tsx`
- Create: `src/components/StoreStatusPage.tsx`
- Create: `src/app/admin/(panel)/store-control/page.tsx`
- Create: `src/components/admin/StoreControlClient.tsx`
- Modify: `src/server/settings.ts` (keep legacy keys, expose store control in public settings)
- Modify: `src/app/api/orders/route.ts` and `src/lib/orders.ts` (checkout/store gate)
- Modify: `src/app/checkout/page.tsx` (show disabled state)
- Modify storefront pages to call gate: `src/app/page.tsx`, `src/app/shop/page.tsx`, `src/app/product/[slug]/page.tsx`, `src/app/cart/page.tsx`, `src/app/pages/[slug]/page.tsx`, `src/app/about/page.tsx`, `src/app/policies/page.tsx`, `src/app/order/[id]/page.tsx`
- Modify: `src/app/api/public/site/route.ts`
- Modify: `src/components/admin/AdminShell.tsx` (Store Control nav under Control)
- Test: `tests/store-control.test.ts`

**Interfaces:**
- Pure helpers in `src/lib/store-control.ts`:
  - `export type StoreMode = 'ONLINE'|'OFFLINE'|'MAINTENANCE'|'COMING_SOON'|'PASSWORD_PROTECTED'|'EMERGENCY';`
  - `export function evaluateStoreAccess(input: { mode: string; checkoutEnabled: boolean; hasAccessCookie: boolean; accessVersion: number; cookieVersion: number | null; isAdmin?: boolean }): { allowed: boolean; checkoutAllowed: boolean; reason: string | null; mode: StoreMode }`
  - `export function createAccessCookieValue(accessVersion: number, secret: string): string` and `export function verifyAccessCookieValue(value: string | undefined, accessVersion: number, secret: string): boolean` (HMAC-SHA256 of `snake-store-access:${accessVersion}`; secret from `STORE_ACCESS_SECRET || META_ENCRYPTION_KEY || ADMIN_PASSWORD`).
- Server in `src/server/store-control.ts`:
  - `export async function getStoreControl(): Promise<StoreControl>` (create default if absent; also normalize legacy `website.maintenanceMode` true into MAINTENANCE once if StoreControl absent)
  - `export async function updateStoreControl(adminId: string, patch: { mode?: StoreMode; checkoutEnabled?: boolean; password?: string; clearPassword?: boolean; maintenanceTitle?: string; maintenanceMessage?: string; comingSoonTitle?: string; comingSoonMessage?: string; comingSoonMediaUrl?: string; emergencyTitle?: string; emergencyMessage?: string }): Promise<StoreControl>` (hash password with scrypt via helper; increment `accessVersion` on password/mode change; log `STORE_CONTROL_UPDATED` with before/after metadata)
  - `export async function verifyStorePassword(password: string): Promise<boolean>`
  - `export async function scheduleStoreStatus(adminId: string, input: { mode: StoreMode; checkoutEnabled?: boolean; runAt: Date; label?: string }): Promise<{ id: string }>` -> `scheduleTask({type:'STORE_STATUS', targetType:'StoreControl', payload:{mode,checkoutEnabled}, runAt, dedupeKey:'store-status:'+runAt.toISOString()+':'+mode})`
  - `export async function applyScheduledStoreStatus(payload: { mode: StoreMode; checkoutEnabled?: boolean }): Promise<void>` (update control + audit with system actor metadata)
  - `export async function getStorefrontGate(): Promise<{ allowed: boolean; checkoutAllowed: boolean; mode: StoreMode; control: StoreControl; reason: string | null }>` (calls `processScheduledTasksThrottled().catch` first, reads cookie `snake_store_access`, admin bypass only when `isAdmin` passed; storefront pages pass no admin)
  - `export async function assertCheckoutAvailable(): Promise<void>` throws `StoreUnavailableError` with `code` `'CHECKOUT_DISABLED'|'STORE_UNAVAILABLE'`; `src/lib/orders.ts` catches/returns API 503 with code in `src/app/api/orders/route.ts`.
- Storefront pages: call `getStorefrontGate()`; if `!allowed` render `<StoreStatusPage mode=... control=... />` instead of page content (no redirect loop); for `PASSWORD_PROTECTED` render password form to `/api/store-access`; for `OFFLINE/MAINTENANCE/COMING_SOON/EMERGENCY` render dedicated custom page. `POST /api/store-access` validates password (rate limit 10/15min/IP, origin check not required public), sets HttpOnly SameSite=Lax cookie `snake_store_access` for 24h on success; audit `STORE_ACCESS_GRANTED`? no admin; no PII.
- Admin API `/api/admin/store-control`: GET (`store.control` or `settings.manage`) returns control with `hasPassword` not hash; PATCH (`store.control`) validates mode/enums/lengths/safe image URL; actions `update`, `schedule` (runAt future), `clearSchedule`? cancel via scheduler API; rate limit 60/10min; audit.
- Admin UI `/admin/store-control`: status cards/buttons for each mode, checkout toggle, custom maintenance/coming soon/emergency fields, password set/clear, schedule form + upcoming tasks list (from `/api/admin/scheduler`), confirmation dialogs, loading/error states.
- `getPublicSettings` includes `storeControl: { mode, checkoutEnabled, maintenanceTitle, maintenanceMessage, comingSoonTitle, comingSoonMessage, comingSoonMediaUrl, emergencyTitle, emergencyMessage }` (no password hash).

- [ ] **Step 1: Write pure unit tests** in `tests/store-control.test.ts` for evaluateStoreAccess matrix (all modes, checkout disabled independent, admin bypass, cookie version mismatch), cookie sign/verify tamper/version, password hashing verify, and API/smoke helper shape. Run and see fail.
- [ ] **Step 2: Implement pure helpers + server store control**; run tests.
- [ ] **Step 3: Add API routes, admin UI, and storefront gates/checkout enforcement.** Ensure `/admin` routes untouched and `/api/admin/*` unaffected.
- [ ] **Step 4: Add store control state to public site API and nav link; run `npx tsx tests/store-control.test.ts`, `npx tsc --noEmit`; commit** (`feat: add store control gates`).

### Task 4: Drop lifecycle, access codes, landing pages, and drop scheduling

**Files:**
- Create: `src/server/drops.ts`
- Create: `src/lib/drop-access.ts` (pure code hashing/cookie helpers, lifecycle predicates)
- Create: `src/app/api/admin/drops/access-codes/route.ts`
- Create: `src/app/api/drops/access/route.ts`
- Create: `src/app/drops/[slug]/page.tsx`
- Create: `src/components/DropLanding.tsx`
- Create: `src/components/CountdownTimer.tsx`
- Modify: `src/app/api/admin/drops/route.ts`
- Modify: `src/components/admin/DropsClient.tsx`
- Modify: `src/server/cms.ts` (`getCurrentDrop`, `getPublishedDrops` -> use lifecycle/access helpers; add `getPublicDropBySlug`)
- Modify: `src/lib/products.ts` and `src/lib/orders.ts` (drop availability gating)
- Modify: `src/app/page.tsx`, `src/app/shop/page.tsx` (home ribbon link/countdown, product visibility)
- Modify: `src/server/scheduler.ts` (ensure drop handlers call lifecycle functions)
- Test: `tests/drops.test.ts`

**Interfaces:**
- Pure helpers `src/lib/drop-access.ts`:
  - `export type DropStatus = 'DRAFT'|'SCHEDULED'|'LIVE'|'SOLD_OUT'|'CLOSED'|'ARCHIVED';`
  - `export function normalizeDropStatus(status: string): DropStatus` (legacy PUBLISHED -> LIVE)
  - `export function isDropPubliclyVisible(drop: { status: string; releaseDate: Date | null; earlyAccessAt: Date | null; closeAt: Date | null; requireAccessCode: boolean }, now: Date, hasAccessGrant: boolean): { visible: boolean; purchasable: boolean; earlyAccess: boolean }` (rules: LIVE visible/purchasable; SOLD_OUT visible not purchasable; SCHEDULED with earlyAccessAt <= now and grant visible/purchasable early; before early access hidden; closeAt <= now -> CLOSED; DRAFT/ARCHIVED hidden)
  - `export function hashDropAccessCode(code: string): string` (sha256 uppercase trimmed) and `export function generateDropAccessCode(): string` (e.g., `SNAKE-` + 8 uppercase alnum)
- Server `src/server/drops.ts`:
  - `export async function refreshDropLifecycle(now?: Date): Promise<void>` — auto transitions: SCHEDULED/LIVE due releaseDate -> LIVE (unless closeAt passed -> CLOSED), LIVE with closeAt <= now -> CLOSED, LIVE/SOLD_OUT with zero total stock across linked products -> SOLD_OUT; archiving previous LIVE drops when new drop becomes live only if `archivePrevious` setting/payload; logs `DROP_LAUNCHED`/`DROP_CLOSED`/`DROP_ARCHIVED` with adminId null/system; calls `dispatchAutomationTrigger('DROP_LAUNCH_TIME_REACHED', ...)` if available (dynamic import).
  - `export async function launchDropNow(dropId, adminId)`, `closeDropNow`, `archiveDropNow`; scheduler handlers use these.
  - `export async function validateDropAccessCode(dropId, code): Promise<{ ok: boolean; codeId?: string; error?: string }>` (active, not expired, uses < maxUses; increments uses atomically; sets drop access cookie via route)
  - `export async function getDropAccessForRequest(dropId): Promise<boolean>` (verifies cookie `snake_drop_${dropId}` HMAC with drop accessVersion? use simple HMAC of dropId + codeId + secret; cookie set after valid code; grant per drop; verify signature)
  - `export async function getPublicDrop(slug, hasAccess): Promise<...>` returns drop + linked products with per-size stock and sold-out flags, only products with `active`? For drop page show linked active products; drop gating enforced in `getProducts`/`createOrder`: `isProductAvailableForPublic(product, now, accessDropIds)` helper in `drops.ts` or `lib/drop-access.ts`; product with any DropProduct must have at least one accessible drop unless no drop links. Add `getDropAccessStateForProducts(productIds)` or query drops per product.
- Admin drops API: extend POST/PATCH validation: name/slug/number/description/releaseDate/earlyAccessAt/closeAt/requireAccessCode/status (`DRAFT|SCHEDULED|LIVE|SOLD_OUT|CLOSED|ARCHIVED`), coverMediaId; on save if status SCHEDULED or future releaseDate create/update `ScheduledTask` DROP_LAUNCH at releaseDate and DROP_CLOSE at closeAt; cancel old tasks for target when status changes/cancelled; audit `DROP_SCHEDULED` etc. DELETE only DRAFT/ARCHIVED (otherwise 409). Add access codes CRUD under `/api/admin/drops/access-codes` (GET by dropId, POST create returns generated code once, PATCH toggle/revoke, DELETE) permission `drops.manage`, audit `DROP_ACCESS_CODE_CREATED|REVOKED`.
- Public `/api/drops/access`: POST `{slug, code}` validates, sets HttpOnly SameSite=Lax cookie, returns `{ok:true}`; rate limit 10/15min/IP; invalid 400 generic error.
- `/drops/[slug]` page: uses `getStorefrontGate` (from Task 3), `getPublicDrop`; renders `DropLanding` with hero/cover, description, countdown to release/earlyAccess/close, product cards (limited stock labels, sold out states), access code form if required/early access; links from home ribbon `Home.tsx` current drop to `/drops/[slug]`.
- `src/lib/products.ts`: filter out products whose drop links are not publicly accessible; expose per-size `priceOverride` effective price in `toPublic` (fix from Task 5 too) and `dropIds` maybe; `createOrder` rejects if product drop not purchasable (code `DROP_NOT_AVAILABLE`).
- `DropsClient.tsx`: add fields description/releaseDate/earlyAccessAt/closeAt/requireAccessCode/status lifecycle; access codes manager per drop; schedule hint; product assignment preserved.

- [ ] **Step 1: Write `tests/drops.test.ts`** pure tests for lifecycle visibility/purchasability matrix, code hash/generation, access cookie HMAC, status normalization. Run to fail.
- [ ] **Step 2: Implement pure helpers + server drops + lifecycle transitions + scheduler integration.**
- [ ] **Step 3: Implement admin API validation/access codes/public API/page/UI + product/order gating.**
- [ ] **Step 4: Run tests, `npx tsc --noEmit`; commit** (`feat: add drop lifecycle and landing pages`).

### Task 5: Correctness fixes + Product/Inventory enhancements

**Files:**
- Modify: `src/lib/products.ts`, `src/lib/orders.ts`, `src/lib/money.ts`, `src/app/api/admin/products/route.ts`, `src/app/api/admin/inventory/route.ts`, `src/server/orders.ts`, `src/app/api/admin/orders/route.ts`, `src/components/admin/ProductsClient.tsx`, `src/components/admin/InventoryClient.tsx`, `src/components/admin/OrdersClient.tsx`, `src/components/AddToCartPanel.tsx`, `src/components/CheckoutForm.tsx`, `src/app/checkout/page.tsx`, `src/server/analytics.ts`, `src/server/notifications.ts` (only product stock alert dedupe/threshold fixes)
- Create: `src/server/products.ts` (or add helpers in existing `src/lib/products.ts` if small) for bulk/duplicate/cost history; create `src/app/api/admin/products/bulk/route.ts`
- Test: `tests/products-enhancements.test.ts`

**Interfaces:**
- Fixes:
  - `toPublic` includes `price`/effective price and per-size `priceOverride`; `AddToCartPanel` displays/uses effective price; cart totals/checkout use server-consistent per-size price; `createOrder`/validate already use override.
  - `createOrder` uses admin shipping settings from `getSetting('general')` via `shippingFor()` accepting settings values with env fallback; `CheckoutForm` receives same server-computed shipping config (or server quote endpoint) so displayed = charged.
  - Product size deletion with stock > 0 creates `InventoryMovement` (`MANUAL_CORRECTION` delta -stock, reference `SIZE_DELETED`) in transaction before delete; stock 0 can delete without movement.
  - Low-stock count in inventory GET and product PATCH notifications uses `product.lowStockLimit ?? 3` and active products consistently.
  - Bulk order cancel in `/api/admin/orders` PATCH bulk mode must not pass `overrideReason` unless explicit allowed status; use normal transition validation; return per-id errors.
- Product enhancements:
  - `GET /api/admin/products` adds `includeDropIds` in list response? existing returns drops? Add drop assignment data for editor (`dropIds` from DropProduct).
  - POST/PATCH product accepts `scheduledFor` ISO date and `dropIds?: string[]`; when status `SCHEDULED` require scheduledFor future and create `ScheduledTask` PRODUCT_PUBLISH with payload `{productId}`; when status ACTIVE/DRAFT cancel pending PRODUCT_PUBLISH tasks for product; when scheduling changes update dedupe key `product-publish:${productId}:${scheduledFor.toISOString()}`; product active=false while scheduled; publishedAt set on ACTIVE/publish. `createOrder` only allows active & not pending schedule & drop purchasable.
  - `src/server/products.ts` exports:
    - `export async function duplicateProduct(productId: string, adminId: string): Promise<{ id: string; slug: string }>` — clone product fields, new id (`cuid` generated by Prisma? Product.id has no default; use `crypto.randomUUID()` or existing ID format? Existing Product.id likely slug-like; use `crypto.randomUUID()`), new slug `${slug}-copy-${short}`, new SKU suffixes, copy sizes/images/variants/collections/drop links, status DRAFT active false, price/cost preserved, log `PRODUCT_DUPLICATED`.
    - `export async function bulkUpdateProducts(adminId: string, input: { ids: string[]; action: 'update'|'price'|'inventory'; patch?: { status?: string; collectionIds?: string[]; dropIds?: string[]; lowStockLimit?: number|null; hot?: boolean }; price?: { mode: 'set'|'increase'|'decrease'; amount: number; percent?: boolean }; inventory?: { size?: string; mode: 'set'|'adjust'; value: number; reason?: string } }): Promise<{ updated: number; results: Array<{ id: string; ok: boolean; error?: string }> }>` — max 100 ids, zod validated, transactions per product, bulk price updates product.price and size priceOverride? Decision: update base `Product.price` (and if `size` specified update SizeStock.priceOverride? Keep simple: base price; validate non-negative integer), bulk inventory updates all active sizes or specific size using `recordInventoryAdjustment` with reason `BULK_ADJUSTMENT`, audit `PRODUCTS_BULK_UPDATED`.
  - `ProductCostHistory` recorded in product create/update when `cost` or any size `costOverride` changes (old/new values; size null for base cost).
  - `/api/admin/products/bulk` POST actions `duplicate` `{productId}`, `bulk_update` input above; permission `products.edit`, origin, rate limit 60/10min, audit.
  - UI ProductsClient: selection checkboxes, bulk action sheet (status/collection/drop/price/inventory), duplicate button, scheduledFor datetime input shown when status SCHEDULED, drop assignment multi-select, cost history maybe display in edit sheet if API returns; keep mobile layout.
  - Inventory UI: low stock count consistent, bulk inventory maybe handled from Products bulk; no duplicate module.
  - Cart/checkout shipping setting fix test.
- `src/server/notifications.ts`: fix dedupe keys for `notifyPaymentVerificationRequired` (`payment-verification:${order.id}:${order.status}` or order id+event transition) and `notifyOrderRequiresAttention` (`order-attention:${order.id}:${order.status}`) removing Date.now(); add `PAYMENT_VERIFIED` and `TEST_NOTIFICATION` to catalog; update NotificationsClient to render catalog dynamically (it likely maps catalog). Add `DROP_LAUNCHED`, `SYSTEM_ALERT` keys in catalog? Task 4/Plan B can add; include now for future.

- [ ] **Step 1: Write unit tests** for effective price, shipping settings parity (pure `shippingFor` with settings), bulk price calculation helper, duplicate slug/sku helper, low-stock threshold helper, dedupe key format, bulk cancel validation. Run fail.
- [ ] **Step 2: Implement fixes and product server/API/UI**; apply cost history and scheduler task hooks.
- [ ] **Step 3: Run `tests/products-enhancements.test.ts`, `npx tsc --noEmit`; commit** (`feat: enhance products and fix commerce correctness`).

### Task 6: Discount engine extensions and checkout integration

**Files:**
- Modify: `src/lib/discounts.ts`
- Modify: `src/lib/orders.ts`
- Modify: `src/app/api/discounts/validate/route.ts`
- Modify: `src/app/api/admin/discounts/route.ts`
- Modify: `src/components/admin/DiscountsClient.tsx`
- Modify: `src/components/CheckoutForm.tsx`
- Modify: `src/server/orders.ts` (release redemption on cancel; discount totals/shippingDiscount)
- Modify: `src/server/finance.ts` if order totals/shippingDiscount affects reports (ensure total math uses stored fields; no fake revenue)
- Modify: `src/lib/money.ts` if shipping discount helper needed
- Test: `tests/discounts-extended.test.ts`

**Interfaces:**
- Extend `src/lib/discounts.ts`:
  - `export type DiscountType = 'PERCENT'|'FIXED'|'FREE_SHIPPING'|'BXGY'|'FIRST_ORDER';`
  - `export type DiscountContext = { items: Array<{ productId: string; size: string; qty: number; price: number }>; subtotal: number; shipping: number; customerId?: string | null; phone?: string | null; isFirstOrder?: boolean; dropId?: string | null; now?: Date };`
  - `export function calculateDiscount(input: { discount: DiscountWithRelations; context: DiscountContext }): { applicable: boolean; discountAmount: number; shippingDiscount: number; reason?: string }` — PERCENT/FIXED existing semantics with scoped eligible subtotal; FREE_SHIPPING -> shippingDiscount=shipping (if eligible items or min order met); BXGY -> eligible qty, groups = floor(totalQty/(buy+get)), freeUnits = groups*get, discountAmount=sum cheapest? deterministic: sort eligible unit prices descending? Use cheapest free units or proportional; specify sum of cheapest `freeUnits` eligible unit prices (bounded by eligible item value), cap `maxDiscount`; FIRST_ORDER requires `isFirstOrder`; `automatic` discounts need code optional; `dropId` filters eligible products to products in DropProduct for that drop and requires drop accessible; `DiscountCustomer` filters customerId match.
  - `export function discountEligibility(discount, context): { ok: boolean; reason?: string }` include minOrderValue check against full subtotal? Decision: minOrderValue against full cart subtotal (existing behavior) but scoped discount value only eligible items; keep documented. Check startsAt/expiresAt using now UTC; `active`.
  - `export async function resolveBestAutomaticDiscount(context, prismaClient?): Promise<DiscountWithRelations | null>` queries active automatic discounts ordered by priority? no priority field; deterministic by highest calculated discount then id; avoid applying code discount + automatic simultaneously? Decision: if explicit code applied, use code discount only; otherwise best automatic. Validate at order creation.
  - `export async function releaseDiscountRedemption(tx, orderId): Promise<void>` delete redemption when order cancelled (and maybe refunded? Decision: release on CANCELLED only; refunded keeps usage? User says cancelled orders release; keep refunds as used to prevent abuse).
- `createOrder` in `src/lib/orders.ts`:
  - Accept `couponCode?`; if no code resolve best automatic discount (code = null, discountId set, automatic true; Order.couponCode null).
  - Compute `discountAmount` and `shippingDiscount`; total = max(0, subtotal - discountAmount + shipping - shippingDiscount). Store `shippingDiscount`.
  - Per-customer limit: use normalized phoneKey lookup customer; inside transaction count active redemptions for discountId + customerId (or normalized orders) excluding CANCELLED; global usageLimit count redemptions joined orders where status != CANCELLED; lock discount row with `SELECT ... FOR UPDATE` or serializable transaction to prevent concurrent overuse (use `$queryRaw` row lock).
  - Validate drop/customer/first-order eligibility server-side; return machine-readable error code.
- `/api/discounts/validate`: accept `{items, code?, phone?, shipping?}`; if no code use best automatic; include phone for per-customer limit preview; rate limit 60/10min/IP; return `{ok, discountAmount, shippingDiscount, total, code, automatic, error?}`. Recompute from DB prices including size priceOverride and stock checks? keep existing product active/size active; add stock qty check.
- Admin discounts route: extend zod for new fields, accept `automatic`, `buyQuantity`, `getQuantity`, `dropId`, `customerIds` (connect/set DiscountCustomer via customerId), validate type-specific rules (BXGY buy/get >=1; FIRST_ORDER value may be percent/fixed? Use value as discount amount/percent? Decision: FIRST_ORDER uses `value` with `type`? Better type `FIRST_ORDER` + `value` percent? Hmm; define FIRST_ORDER as percentage `value` (1-100) applied to first order subtotal, or allow `value` percent. To keep UI clear: `FIRST_ORDER` type uses `value` as percent (1-100) and `maxDiscount` cap. Document in plan/UI. Free shipping ignores value (set 0). BXGY uses buyQuantity/getQuantity and `value` ignored; free item discount equals item price of cheapest eligible units. Ensure startsAt < expiresAt on PATCH too.
- `DiscountsClient.tsx`: add type selector, automatic checkbox, BXGY buy/get inputs, drop selector, customer multi-select (from customers list endpoint? Could use simple customer IDs input or fetch `/api/admin/customers?pageSize=100`; existing admin API returns customers; use searchable multi-select simplified), help text, validation; preserve existing fields.
- CheckoutForm: show automatic discount if returned by validate; send phone on apply coupon; display shippingDiscount and final total; server order response total authoritative.
- `src/server/orders.ts` updateOrder: when status becomes CANCELLED, call `releaseDiscountRedemption` inside transaction; ensure no double release. Also maybe if restored from cancelled? no.
- `Order` admin list/detail already returns shippingDiscount? `getOrderById` returns order fields; admin serialization likely includes; ensure detail displays shippingDiscount if >0 (OrderDetailClient summary) and finance reports? Finance revenue uses `order.total`/subtotal? Check later; keep totals consistent.

- [ ] **Step 1: Write pure unit tests** for calculateDiscount across types: percent/fixed, free shipping, BXGY free units, first order eligibility, automatic selection, drop/customer scope, min order, cap, date window; usage release helper maybe DB test later.
- [ ] **Step 2: Implement lib + createOrder + validate + admin API + UI.**
- [ ] **Step 3: Run tests, `npx tsc --noEmit`; commit** (`feat: extend discount engine`).

### Task 7: Customer enhancements, abandoned carts, tags/risk/LTV, notes

**Files:**
- Create: `src/lib/customers.ts` (pure segmentation/risk/LTV helpers)
- Create: `src/server/customers.ts` (or extend existing `src/lib/admin-crm.ts` if appropriate)
- Create: `src/app/api/cart/track/route.ts`
- Create: `src/app/api/admin/abandoned-carts/route.ts`
- Modify: `src/app/api/admin/customers/route.ts`, `src/app/api/admin/customers/[id]/route.ts`
- Modify: `src/components/admin/CustomersClient.tsx`, `src/components/admin/CustomerDetailClient.tsx`
- Modify: `src/lib/cart-client.ts` and cart components (`src/components/CartView.tsx`/cart page/checkout form as needed) to sync cart tracking with anonymous `cartToken`
- Modify: `src/lib/orders.ts` (mark cart recovered by token on order create; attach customer)
- Modify: `src/app/api/newsletter/route.ts` (rate limit; keep behavior)
- Modify: `src/components/admin/AdminShell.tsx` maybe add abandoned carts tab/page? Decision: add `/admin/abandoned-carts` page under Commerce (Customers group) or integrate as Customers page tab. Add page `/admin/abandoned-carts` + client to list open/recovered carts, filter status, last activity, items summary, mark contacted/cleared; permission `customers.view` / `customers.edit`.
- Test: `tests/customers-enhancements.test.ts`

**Interfaces:**
- `src/lib/customers.ts`:
  - `export type CustomerRiskLevel = 'LOW'|'MEDIUM'|'HIGH';`
  - `export function computeCustomerMetrics(orders: Array<{ total: number; status: string; paymentStatus: string; createdAt: Date; refundedAmount?: number }>): { ordersCount: number; nonCancelledOrders: number; cancelledOrders: number; returnedOrders: number; refundedOrders: number; paidSpent: number; netSpent: number; lifetimeValue: number; isReturning: boolean; averageOrderValue: number; }` — count non-cancelled orders; netSpent = sum(max(0,total-refunded)) for non-cancelled orders; lifetimeValue = netSpent for PAID/partially refunded? Decision: LTV = net paid spend: orders with paymentStatus PAID/REFUNDED (or collectedAt not null), excluding CANCELLED; paidSpent uses same; document.
  - `export function computeCustomerRisk(input: { ordersCount; cancelledOrders; returnedOrders; refundedOrders; unpaidOrders; totalSpent; createdAt; lastOrderAt; now? }): { score: number; level: CustomerRiskLevel; factors: string[] }` — score 0-100: cancelled ratio * 30, returns/refunds * 25, unpaid orders * 20, new customer <7d +10? high COD total +? Document; advisory only.
  - `export function computeSegments(customer, metrics, vipThreshold=3000): { isVip: boolean; isReturning: boolean; isNew: boolean; atRisk: boolean; tags: string[] }` — VIP if vipOverride===true or (vipOverride!==false and lifetimeValue >= threshold); new = nonCancelledOrders <= 1? Decision: new = nonCancelledOrders === 1 and firstOrderAt within 30 days? Existing segment new used ordersCount <=1; keep UI compatible: new = nonCancelledOrders <= 1; returning = nonCancelledOrders > 1; at-risk = lastOrderAt < now-45d and nonCancelledOrders > 0.
- Customer admin list API: query DB with filters/search/pagination; include orders with refunds to compute metrics; segment filter uses computed metrics (can fetch filtered? For DB pagination, compute all matching search then filter/paginate in memory after DB query? Existing loads all; requirement fix in-memory summary/filter bug. Decision: compute all customer rows with needed order aggregates in one query, apply segment filter, compute summary from all customers (unfiltered by segment), then paginate slice; avoids N+1 and fixes summary; document performance acceptable for store scale). Return `customers` each with `tags`, `vip`, `isReturning`, `risk`, `lifetimeValue`, `ordersCount`, `nonCancelledOrders`, `cancelledOrders`, `totalSpent` (net), plus `summary` independent of segment filter and `pagination`.
- Customer detail GET: include metrics/risk/segments/tags, orders, notes, redemptions, abandoned carts. PATCH: validate email format optional, name/city lengths, tags array max 20 unique trimmed max 30 chars, `vipOverride` boolean|null, note create; add actions for note update/delete? Better PATCH body supports `{note}` create, `{updateNote:{id, body}}`, `{deleteNoteId}`; validate ownership; audit `CUSTOMER_UPDATED|CUSTOMER_NOTE_ADDED|CUSTOMER_NOTE_UPDATED|CUSTOMER_NOTE_DELETED|CUSTOMER_TAGS_UPDATED`.
- Abandoned carts:
  - Public `POST /api/cart/track` body `{token, items: Array<{productId,size,qty,price?}>, phone?, email?}` — validate token 16-100 chars alnum/dash, items max 50, recompute subtotal from DB prices (not trust client), upsert AbandonedCart by token; if status RECOVERED and new items, reopen OPEN? Decision: if items non-empty update status OPEN and clear recoveredOrderId? keep history maybe; if empty mark CLEARED; rate limit 120/10min/IP; no PII beyond optional phone/email; return `{ok:true}`. Link customer if phone matches normalized phoneKey.
  - Admin `/api/admin/abandoned-carts`: GET (`customers.view`) filters status/search/page/pageSize -> carts with customer info, items count/subtotal, lastActivityAt; PATCH (`customers.edit`) `{id,status:'CONTACTED'|'CLEARED'|'ABANDONED'}`; DELETE? no. audit.
  - `createOrder` accepts optional `cartToken` in body/input; inside transaction update matching cart status RECOVERED, recoveredOrderId order.id; validation.
  - Cart client: generate/persist token in localStorage (`snake_cart_token_v1`), call `/api/cart/track` debounced on cart changes (including when cart loaded from localStorage); clear/empty tracking on order success; avoid sending on server. Inspect existing cart context to wire properly.
  - Admin UI: `/admin/abandoned-carts` page with list/filter/status actions; customer detail shows abandoned carts; CustomersClient add tags display/filter and link to abandoned carts maybe.
- Newsletter: add rate limit to public POST (30/10min/IP) and keep admin list/delete/CSV; add `source`? no schema change required; requirement existing subscriber management preserved.

- [ ] **Step 1: Write unit tests** for metrics/segments/risk pure functions and validation; run fail.
- [ ] **Step 2: Implement lib + customer APIs + cart tracking API + order recovery hook + admin pages/UI.**
- [ ] **Step 3: Run tests, `npx tsc --noEmit`; commit** (`feat: enhance customers and abandoned carts`).

### Task 8: Admin navigation reorganization and mobile responsive polish

**Files:**
- Modify: `src/components/admin/AdminShell.tsx` (`NAV_GROUPS`, `MOBILE_NAV`, page titles, active matching)
- Modify: `src/app/admin/admin.css`
- Create: `src/app/admin/admin-mobile.css` (import in `src/app/admin/(panel)/layout.tsx`)
- Modify: `src/app/admin/(panel)/layout.tsx`
- Modify: `src/components/admin/AdminUI.tsx` (shared mobile-friendly button/input/modal classes)
- Modify pages/components as needed for mobile tables/forms: `FinanceClient.tsx`, `MarketingClient.tsx`, `AnalyticsClient.tsx`, `ProductsClient.tsx`, `InventoryClient.tsx`, `CustomersClient.tsx`, `ContentClient.tsx`, `SettingsClient.tsx`, `DiscountsClient.tsx`, `CollectionsClient.tsx`, `DropsClient.tsx`, `LookbooksClient.tsx`, `NewsletterClient.tsx`, `ActivityClient.tsx`, `OrderDetailClient.tsx`, `OrdersClient.tsx`
- Test: extend `tools/mobile-smoke.ts` or create `tools/admin-mobile-audit.ts` (Playwright) and unit test `tests/navigation.test.ts`

**Interfaces:**
- Navigation groups exactly:
  - OVERVIEW: Dashboard `/admin`, Live Analytics `/admin/analytics`
  - COMMERCE: Orders `/admin/orders`, Products `/admin/products`, Collections `/admin/collections`, Inventory `/admin/inventory`, Customers `/admin/customers`, Abandoned Carts `/admin/abandoned-carts`, Discounts `/admin/discounts`, Newsletter `/admin/newsletter`
  - BRAND & RELEASES: Drops & Releases `/admin/drops`, Launch Scheduler `/admin/scheduler`, Store Editor `/admin/content`, Media Library `/admin/content?section=media` (or `/admin/content?tab=media`; ensure ContentClient supports section/tab anchor; if not use `/admin/content#media` or create `/admin/media` page reusing media API/client; Decision: create `/admin/media` page with simple MediaClient using `/api/admin/media` GET/POST/DELETE; nav item `media.manage`), Lookbooks `/admin/lookbooks`
  - BUSINESS: Finance `/admin/finance`, Marketing & Meta Ads `/admin/marketing`, Reports `/admin/finance?tab=reports` (deep link into FinanceClient reports tab; ensure existing FinanceClient supports `tab` query or use `/admin/finance#reports`; Decision: support `?tab=reports` in FinanceClient/page), Automations `/admin/automations` (added in Plan B; include only when permission exists; if route not yet present Plan B adds)
  - CONTROL: Store Control `/admin/store-control`, Notifications `/admin/notifications`, Integrations `/admin/integrations` (Plan B), Settings `/admin/settings`, Activity Logs `/admin/activity`
- Mobile nav: 5 items (Dashboard, Orders, Products, Content, More) + More opens drawer; notifications accessible in app bar. Existing `MOBILE_NAV` six entries -> replace with five + More button. Add `.ad-root--task` class when pathname matches detail/edit routes (`/admin/orders/...`, `/admin/customers/...`) to hide bottom nav and allow sticky task bars; back button on nested routes.
- `admin-mobile.css` scoped `@media (max-width: 900px)`:
  - `.ad-content` padding/safe-area; topbar 56px with safe-area top; bottom nav 5 items, min-height 56px, touch targets >=44px; no horizontal page overflow.
  - `.ad-table--cards` general mobile card table style; add `.ad-mobile-cards` for dedicated cards where components provide; tables in Finance/Marketing/Analytics/Activity/Newsletter etc. must not overflow viewport: wrap each table in `.ad-table-wrap` with `overflow-x:auto` as fallback OR apply `ad-table--cards` with `data-label` on td. Requirement no page-level horizontal scroll; internal horizontal scroll acceptable only for dense tables if labels not feasible, but better convert all tables to card rows by adding `data-label` attributes. Plan: update all `<td>` in admin components to include `data-label` (or wrap in existing `ad-table--cards`); add class `ad-table--cards` to every admin table; CSS hides thead and renders each row as card with labels.
  - Forms: `.ad-input, .ad-select, .ad-textarea` min-height 44px, font-size 16px; modals full-screen/bottom sheets; sticky `.ad-quick-bar` above safe area when task page; `.ad-sizes-grid` replaced on mobile with stacked `.ad-size-card` rows (ProductsClient render mobile variant list in addition to desktop grid).
  - Buttons `.ad-btn` min-height 40/44 on mobile; page head wraps; filters horizontal scroll or grid; charts scroll internal.
  - Login page mobile safe-area.
- Media page `/admin/media`: new page + `MediaClient` using existing `/api/admin/media` (list, upload multipart, delete with 409 handling); permission `media.manage`; audit? existing media route logs? preserve.
- `tests/navigation.test.ts`: assert NAV_GROUPS labels/paths unique, permissions applied, MOBILE_NAV length <=5 + More, route mapping.
- Playwright mobile audit script `tools/admin-mobile-audit.ts`: reuse login helper/temp admin? Existing `tools/mobile-smoke.ts` creates temp owner/staff; simplest extend `mobile-smoke.ts` to iterate all admin routes at 390x844 and assert `document.documentElement.scrollWidth <= clientWidth + 1`, mobile nav visible, tables not overflowing page, touch target min for nav links/buttons, and no console/page errors; or create standalone using env admin credentials and clean none. Decision: add a section to `tools/mobile-smoke.ts` after login temp owner: iterate route list, assert overflow/nav; existing cleanup preserved. Run `npm run test:mobile-smoke` (requires production server running; start/rebuild as needed).
- Ensure desktop CSS unchanged at >900px; run `npx tsc --noEmit` and build.

- [ ] **Step 1: Write `tests/navigation.test.ts`** and run fail.
- [ ] **Step 2: Update nav/shell, add media page, mobile CSS, table labels/forms/mobile cards across admin components.**
- [ ] **Step 3: Update `tools/mobile-smoke.ts` route audit; run unit tests and `npx tsc --noEmit`; if feasible build + smoke; commit** (`feat: reorganize admin navigation and mobile ui`).
