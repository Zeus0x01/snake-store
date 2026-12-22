# Commerce OS Operations, Automation & Integrations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the operational layer on top of the Commerce OS core: shipping providers/labels, safe bulk orders, returns/exchanges, order risk, automation engine, Integrations Hub, internal tasks, and audit coverage.

**Architecture:** Additive Prisma models and focused server modules (`src/server/operations.ts`, `src/server/automations.ts`, `src/server/integrations.ts`) reusing existing order/refund/inventory/notification/Meta services. Admin APIs enforce existing RBAC and origin checks; UI extends existing admin patterns.

**Tech Stack:** Next.js 15, TypeScript, Prisma 6, PostgreSQL/Neon, zod, existing admin components/tests.

**Spec:** `docs/superpowers/specs/2026-12-22-snake-commerce-os-native-mobile-design.md`

## Global Constraints

- Preserve existing orders/refunds/inventory/finance/Meta/PWA behavior; no duplicate engines or fake integrations.
- Every admin mutation requires server-side permission + `requireMutationOrigin` + rate limit + `logActivity`.
- Financial/inventory side effects must be transactional and idempotent; never execute twice.
- Do not expose carrier credentials or service secrets in API responses/logs; encrypt with `src/lib/secrets.ts`.
- Manual label/tracking support is real; carrier API adapters are only used where credentials and adapter exist.
- Run `npm test`, `npx tsc --noEmit`, and relevant smoke tests before finishing.

## Review Focus

- Returns must never restock/refund the same item twice under repeated PATCH requests.
- Bulk order actions must respect the existing status transition rules and never force-cancel shipped/delivered orders.
- Automation triggers must dedupe repeated events and retry only failed actions, never re-run successful financial/inventory actions.
- Order/customer risk is advisory and never auto-rejects or blocks orders.
- Integrations Hub must report unimplemented providers as configuration-only, never "connected".

---

### Task 1: Operations backend, APIs, and admin UI

**Files:**
- Create: `src/server/operations.ts`
- Create: `src/lib/operations.ts` (pure label/risk helpers)
- Create: `src/app/api/admin/shipping-providers/route.ts`
- Create: `src/app/api/admin/orders/[id]/label/route.ts`
- Create: `src/app/api/admin/returns/route.ts`
- Create: `src/app/api/admin/exchanges/route.ts`
- Create: `src/app/admin/(panel)/operations/page.tsx`
- Create: `src/components/admin/OperationsClient.tsx`
- Modify: `src/app/api/admin/orders/route.ts` (bulk action safety)
- Modify: `src/app/api/admin/orders/[id]/route.ts` (risk + returns/exchanges summary)
- Modify: `src/components/admin/OrdersClient.tsx`, `src/components/admin/OrderDetailClient.tsx`
- Modify: `src/components/admin/AdminShell.tsx` (Operations nav under Commerce)
- Test: `tests/operations.test.ts`

**Interfaces:**
- Pure helpers in `src/lib/operations.ts`:
  - `export function renderShippingLabelHtml(input: { orderNumber: string; createdAt: Date; customerName: string; phone: string; city: string; address: string; items: Array<{ name: string; size: string; qty: number }>; providerName: string; trackingNumber?: string | null; codAmount: number; notes?: string | null }): string` — escapes HTML, printable A6/standard label with SNAKE header, no external assets.
  - `export function trackingUrl(template: string | null | undefined, trackingNumber: string | null | undefined): string | null` — replaces `{tracking}`; rejects non-http(s) templates.
  - `export function computeOrderRisk(input: { orderTotal: number; paymentMethod: string; paymentStatus: string; customerOrdersCount: number; customerCancelledCount: number; customerReturnedCount: number; customerRefundedCount: number; customerUnpaidCount: number }): { score: number; level: 'LOW'|'MEDIUM'|'HIGH'; factors: string[] }` — documented weights: new customer +10, COD +10, high value >= 5000 +15, cancellation ratio > 0.3 +25, any returns/refunds +20, unpaid count > 1 +15, score capped 100; LOW <30, MEDIUM 30-59, HIGH >=60. Advisory only.
- Server `src/server/operations.ts`:
  - `export async function listShippingProviders(includeSecrets?: false)`, `upsertShippingProvider(adminId, input)` (encrypt apiKey/apiSecret; audit `SHIPPING_PROVIDER_UPDATED`), `deleteShippingProvider` (only if not referenced; audit).
  - `export async function getOrderLabelData(orderId)` returning safe label input (404 if missing; 409 if no provider/tracking? allow label without tracking), and `export async function getOrderRisk(orderId)`.
  - `export async function createReturn(adminId, input: { orderId: string; reason: string; note?: string; items: Array<{ orderItemId: number; quantity: number; condition?: string; restock?: boolean }> })` — validate quantities against ordered minus already returned/active return quantities, order not cancelled; create `OrderReturn` + items status `REQUESTED`; audit `ORDER_RETURN_CREATED`.
  - `export async function updateReturn(adminId, id, action: 'approve'|'reject'|'receive'|'complete'|'cancel', note?: string)` — guarded transitions REQUESTED→APPROVED/REJECTED/CANCELLED, APPROVED→RECEIVED/CANCELLED, RECEIVED→COMPLETED. On `receive`: for each item with `restock=true` and `restockedAt=null`, inside transaction increment SizeStock quantity by returned qty, create `InventoryMovement` with idempotency key `return:${returnId}:${item.id}` (or unique reference check) and mark `restockedAt`; on `complete`: create `Refund` via existing refund service or directly in transaction with `orderId`, amount = sum of eligible item line totals (use order item unitPrice * qty; no double refund), mark completed; set order status `RETURNED` only when all order item quantities are returned across completed returns; audit `ORDER_RETURN_<ACTION>`. Repeated calls on already-completed return must be idempotent (no second stock/refund).
  - `export async function createExchange(adminId, input: { orderId: string; returnId?: string; reason?: string; note?: string; items: Array<{ productId: string; size: string; quantity: number }> })` — validate product/size active, stock sufficient; create `OrderExchange` status `REQUESTED`; audit `ORDER_EXCHANGE_CREATED`.
  - `export async function updateExchange(adminId, id, action: 'approve'|'ship'|'complete'|'cancel')` — guarded transitions REQUESTED→APPROVED/CANCELLED, APPROVED→SHIPPED/CANCELLED, SHIPPED→COMPLETED. On `complete` (once, `stockAppliedAt null`), transaction decrement SizeStock for each replacement item, create `InventoryMovement` type `EXCHANGE_OUT` with reference `exchange:${id}:${item.id}`, set `stockAppliedAt`; audit `ORDER_EXCHANGE_<ACTION>`.
  - `export async function listReturns(filters?)`, `listExchanges(filters?)`.
- Admin APIs:
  - `/api/admin/shipping-providers`: GET (`operations.manage` or `orders.view`) returns providers with `hasApiKey`/`hasApiSecret` flags, never encrypted values; POST/PATCH upsert (`operations.manage`); DELETE remove if unused.
  - `/api/admin/orders/[id]/label`: GET (`orders.view`) returns `text/html` label; sets `Content-Disposition: inline; filename="label-<orderNumber>.html"`; no secrets.
  - `/api/admin/returns`: GET (`orders.view`) list; POST create (`orders.edit`); PATCH `{id, action, note?}` (`orders.edit`) with rate limit 60/10min and audit.
  - `/api/admin/exchanges`: same pattern.
  - `/api/admin/orders` bulk PATCH: remove force-cancel bypass; for each id apply existing transition validation and return `{results: Array<{id, ok, error?}>, updated}`; max 100; all-or-nothing not required but no invalid status changes; audit summary.
  - `/api/admin/orders/[id]` GET adds `risk` object.
- Admin UI:
  - `/admin/operations` with tabs: Shipping Providers (add/edit/toggle/delete; fields name/code/mode/trackingUrlTemplate/apiBaseUrl/apiKey/apiSecret/notes), Returns (list + create from order detail via modal/select), Exchanges (list + create), Labels maybe per-order link from OrderDetail.
  - OrderDetail: risk badge/factors, create return/exchange actions, print label button opening `/api/admin/orders/[id]/label` in new tab, tracking link using provider template if configured; preserve existing status/refund/notes UI.
  - Orders list: bulk selection actions (confirm, processing, shipped, delivered, cancel with reason) using safe bulk endpoint; no override bypass.
- [ ] **Step 1: Write `tests/operations.test.ts`** pure tests: label HTML escaping/required fields, tracking template validation, risk score boundaries/factors, return transition validation pure helper (export `canTransitionReturn`/`canTransitionExchange` from lib), exchange/return idempotency key format. Run fail.
- [ ] **Step 2: Implement lib + server + APIs + UI.** Add nav item. Ensure existing order detail route shape remains backward-compatible.
- [ ] **Step 3: Run tests, `npx tsc --noEmit`; commit** (`feat: add operations returns exchanges and shipping`).

### Task 2: Automation engine backend and trigger wiring

**Files:**
- Create: `src/lib/automations.ts` (pure condition/action validation/trigger key helpers)
- Create: `src/server/automations.ts`
- Create: `src/app/api/admin/automations/route.ts`
- Create: `src/app/api/admin/automations/runs/route.ts`
- Create: `src/app/api/admin/automations/runs/[id]/retry/route.ts`
- Create: `src/app/api/admin/tasks/route.ts`
- Modify: `src/lib/orders.ts` (dispatch `NEW_ORDER_CREATED`; low stock trigger hook)
- Modify: `src/server/orders.ts` (dispatch `ORDER_DELIVERED`, `PAYMENT_VERIFIED`, `ORDER_CANCELLED`)
- Modify: `src/server/inventory.ts` (dispatch `STOCK_BELOW_THRESHOLD` after adjustments/low stock)
- Modify: `src/server/scheduler.ts` (dispatch `DROP_LAUNCH_TIME_REACHED` after drop launch; `DISCOUNT_EXPIRED` when discount end task runs)
- Modify: `src/app/api/cron/scheduler/route.ts` (call `retryDueAutomationRuns` after scheduled tasks)
- Test: `tests/automations.test.ts`

**Interfaces:**
- Triggers union: `'NEW_ORDER_CREATED'|'ORDER_DELIVERED'|'PAYMENT_VERIFIED'|'STOCK_BELOW_THRESHOLD'|'DROP_LAUNCH_TIME_REACHED'|'DISCOUNT_EXPIRED'|'ORDER_CANCELLED'`.
- Actions union: `'SEND_ADMIN_NOTIFICATION'|'SEND_CUSTOMER_NOTIFICATION'|'UPDATE_STOREFRONT_CONTENT'|'ACTIVATE_DROP'|'CLOSE_DROP'|'SEND_LOW_STOCK_ALERT'|'CREATE_INTERNAL_TASK'`.
- Pure helpers `src/lib/automations.ts`:
  - `export const AUTOMATION_TRIGGERS`, `AUTOMATION_ACTIONS`; `export function validateAutomationRule(input): { ok: boolean; error?: string }` — name 1-100, known trigger, actions non-empty max 10, each action validated (`SEND_ADMIN_NOTIFICATION` optional `title`/`body`; `SEND_CUSTOMER_NOTIFICATION` `message` required; `UPDATE_STOREFRONT_CONTENT` `sectionKey` required + optional `visible`/`title`/`subtitle`; `ACTIVATE_DROP`/`CLOSE_DROP` optional `dropId`; `SEND_LOW_STOCK_ALERT` optional `threshold`; `CREATE_INTERNAL_TASK` `title` required, optional `notes`/`dueInHours`); conditions object allowed keys `minTotal`, `maxTotal`, `paymentMethod`, `orderStatus`, `productId`, `dropId`, `customerTag`; unknown keys rejected.
  - `export function matchesAutomationConditions(conditions, payload): boolean`; `export function automationDedupeKey(ruleId, eventKey): string` = `automation:${ruleId}:${eventKey}`.
- Server `src/server/automations.ts`:
  - `export async function dispatchAutomationTrigger(trigger, eventKey, payload): Promise<{ runs: number }>` — find enabled rules for trigger; for each create `AutomationRun` with unique `(ruleId,eventKey)` catch unique conflict skip; status `PENDING`; call `executeAutomationRun(runId)`; never throw to caller (catch/log) so order flows aren't broken.
  - `export async function executeAutomationRun(runId): Promise<void>` — claim PENDING/RETRYING with conditional update to RUNNING; evaluate conditions against stored input (if false mark SUCCESS skipped); for each action index, create/find `AutomationActionLog` unique `(runId, actionIndex)`, skip if already SUCCESS; execute action; on failure mark FAILED with lastError; after loop mark run SUCCESS if all success else RETRYING if attempts<maxAttempts else FAILED; update rule lastRunAt/failureCount. Concurrency-safe: conditional status updates prevent double execution; actions that touch stock/content/drop use idempotent service functions.
  - `export async function retryAutomationRun(runId): Promise<{ ok: boolean; error?: string }>` — allowed only RETRYING/FAILED; reset run status RETRYING, execute; failed actions retried, successful skipped.
  - `export async function retryDueAutomationRuns(limit=20): Promise<{ processed: number }>` — runs with status RETRYING and updatedAt older than backoff (e.g., attempts * 2 minutes) — run from cron.
  - Action implementations:
    - admin notification: `createNotification`/existing notification service with type `AUTOMATION`, category `system`, safe payload `{url:'/admin/automations', screen:'automations'}`; dedupeKey `automation:${run.id}:${index}`.
    - customer notification: find related `orderId` in payload; create `OrderEvent` customer-visible message; fail with clear error if no order.
    - update storefront content: update `HomepageSection` by `sectionKey` (visible/content patch via existing CMS validation helper; do not bypass schema); invalidate/revalidate existing cache if used; fail clearly if section missing.
    - activate/close drop: call drop service `launchDropNow`/`closeDropNow` with `adminId=null` (system); idempotent.
    - low stock alert: call existing low-stock notification function for productId/payload threshold or fail if missing.
    - internal task: create `InternalTask` with title/notes/dueAt derived, `automationRunId=run.id`, dedupeKey unique? `InternalTask.automationRunId` check existing for same run+actionIndex via action log; audit.
  - Wire triggers:
    - `createOrder` after transaction: `dispatchAutomationTrigger('NEW_ORDER_CREATED', `order.created:${order.id}`, { orderId, orderNumber, total, paymentMethod, status, items: [...] })`.
    - `updateOrder` status transitions: when paymentStatus becomes PAID/VERIFIED -> `PAYMENT_VERIFIED` eventKey `order.payment.verified:${order.id}`; when status DELIVERED -> `ORDER_DELIVERED` key `order.delivered:${order.id}`; when cancelled -> `ORDER_CANCELLED` key `order.cancelled:${order.id}`. Only dispatch on actual transition.
    - inventory low stock: after adjustment where new qty <= product.lowStockLimit, eventKey `stock.low:${productId}:${size}:${movementId or orderId or date}`; avoid repeated dispatch for same movement; use movement id if available else `productId:size:ISO day`. Payload `{productId, productName, size, quantity, threshold}`.
    - scheduler drop launch -> `DROP_LAUNCH_TIME_REACHED` key `drop.launched:${drop.id}`; discount end -> `DISCOUNT_EXPIRED` key `discount.expired:${discount.id}`.
  - Admin APIs:
    - `/api/admin/automations`: GET (`automation.view`) returns rules + recent run counts; POST (`automation.manage`) validate/create; PATCH (`automation.manage`) update/enable/disable; DELETE (`automation.manage`) delete only if no runs or soft? Decision: disallow delete if runs exist, allow disable; audit `AUTOMATION_RULE_CREATED|UPDATED|DELETED|TOGGLED`.
    - `/api/admin/automations/runs`: GET (`automation.view`) paginated/filter by rule/status; include action logs.
    - `/api/admin/automations/runs/[id]/retry`: POST (`automation.manage`) retry.
    - `/api/admin/tasks`: GET/POST/PATCH (`orders.edit` or `automation.manage`? Decision: `operations.manage` for tasks manage; GET any of `orders.view`/`automation.view`/`operations.manage`) for internal tasks status OPEN/DONE.
- [ ] **Step 1: Write `tests/automations.test.ts`** pure validation/condition/dedupe tests + DB integration: create rule with admin notification + internal task; dispatch same eventKey twice -> one run/one notification/one task; failing action -> action log failed, retry succeeds without re-running successful action; conditions false skip; audit.
- [ ] **Step 2: Implement pure lib + server + trigger hooks + APIs; run tests.**
- [ ] **Step 3: Run `npx tsc --noEmit`; commit** (`feat: add automation engine`).

### Task 3: Automation admin UI, internal tasks page, and audit coverage

**Files:**
- Create: `src/app/admin/(panel)/automations/page.tsx`
- Create: `src/components/admin/AutomationsClient.tsx`
- Create: `src/app/admin/(panel)/tasks/page.tsx`
- Create: `src/components/admin/TasksClient.tsx`
- Modify: `src/components/admin/AdminShell.tsx` (Automations under Business; Tasks under Control or Operations? Decision: Automations `/admin/automations` under Business, Tasks `/admin/tasks` under Control)
- Modify: `src/components/admin/ActivityClient.tsx` (action labels/tone mapping for new actions)
- Modify: `src/server/notifications.ts` catalog if not already includes new events
- Test: `tests/automations-ui.test.ts` (static/helper assertions) or extend automations tests

**Interfaces:**
- `/admin/automations` page: rule list with trigger/action summary, enabled toggle, create/edit modal builder (trigger select, conditions simple fields, actions add/remove with fields), delete disabled if runs exist, runs table with status/error/attempts and retry button; loading/empty/error states.
- `/admin/tasks`: list open/done tasks, create task form (title/notes/dueAt), mark done/reopen; permission `operations.manage`; mobile-friendly cards.
- ActivityClient: add labels for `STORE_CONTROL_*`, `DROP_*`, `SCHEDULER_*`, `AUTOMATION_*`, `INTEGRATION_*`, `SHIPPING_PROVIDER_*`, `ORDER_RETURN_*`, `ORDER_EXCHANGE_*`, `PRODUCTS_BULK_*`, `PRODUCT_DUPLICATED`, `PRODUCT_COST_CHANGED`, `STORE_ACCESS_*`; unknown actions still display raw action string.
- Notifications catalog: ensure `PAYMENT_VERIFIED`, `TEST_NOTIFICATION`, `DROP_LAUNCHED`, `SYSTEM_ALERT` exist with preferences and safe defaults; keep existing keys.
- [ ] **Step 1: Implement pages/clients using existing admin UI classes/components; add nav entries.**
- [ ] **Step 2: Extend tests for audit label coverage/catalog keys; run tests + `npx tsc --noEmit`; commit** (`feat: add automation and tasks admin ui`).

### Task 4: Integrations Hub and audit integration events

**Files:**
- Create: `src/server/integrations.ts`
- Create: `src/app/api/admin/integrations/route.ts`
- Create: `src/app/admin/(panel)/integrations/page.tsx`
- Create: `src/components/admin/IntegrationsClient.tsx`
- Modify: `src/app/api/admin/marketing/route.ts` or existing Meta disconnect route (ensure audit logs `INTEGRATION_META_DISCONNECTED`/`CONNECTED` without changing OAuth behavior)
- Modify: `src/components/admin/AdminShell.tsx` (Integrations under Control if not already)
- Test: `tests/integrations.test.ts`

**Interfaces:**
- `src/server/integrations.ts`:
  - `export type IntegrationStatus = 'CONNECTED'|'CONFIGURED'|'NOT_CONFIGURED'|'ERROR'|'DISCONNECTED';`
  - `export interface IntegrationProviderView { id: string; name: string; category: 'ads'|'pixel'|'capi'|'shipping'|'email'|'whatsapp'|'analytics'; status: IntegrationStatus; configured: boolean; connected: boolean; lastSuccessAt: string | null; lastError: string | null; details: Record<string, unknown>; actions: Array<{ id: string; label: string; href?: string; endpoint?: string; method?: 'POST'|'DELETE' }>; note?: string; }`
  - `export async function getIntegrationsOverview(): Promise<{ providers: IntegrationProviderView[]; checkedAt: string }>` — compose real status:
    - Meta Ads/Pixel/CAPI from existing `getMetaIntegrationState`/`getMetaStatus`/connection & last sync run + CAPI error status (reuse existing functions; do not read credentials into response).
    - Shipping from enabled `ShippingProvider` rows count/last updated (status CONFIGURED if any enabled; never CONNECTED unless real adapter exists).
    - Email from existing settings group (`emailEnabled`, `notificationEmail`, provider fields) — CONFIGURED if enabled with address, else NOT_CONFIGURED; note "Email provider adapter not implemented; configuration only" if no sender exists.
    - WhatsApp from settings (`whatsappEnabled`, `whatsappPhone`, token presence) — CONFIGURED/NOT_CONFIGURED; note adapter not implemented unless existing code sends.
    - Analytics from Meta Pixel settings/status + existing internal analytics; status CONFIGURED if pixel id set.
  - `export async function performIntegrationAction(adminId, action: { providerId: string; action: string }): Promise<{ ok: boolean; error?: string }>` — allowed actions: `meta:disconnect` calls existing Meta disconnect function; `meta:sync` triggers existing sync function (respect rate limit); others return `{ok:false,error:'Action not available'}`. Audit `INTEGRATION_ACTION` with provider/action metadata, no secrets.
- API `/api/admin/integrations`: GET (`integrations.view` or `settings.manage`) returns overview; POST (`integrations.manage`) action; origin/rate limit 30/10min; audit.
- UI `/admin/integrations`: grouped cards with status badges, last success, last error, details, action buttons (Meta disconnect/reconnect links to existing `/admin/marketing`; sync button), configuration links to `/admin/settings`, `/admin/operations`, `/admin/marketing`; refresh button; honest labels for configuration-only providers; loading/error/empty states.
- [ ] **Step 1: Write `tests/integrations.test.ts`** pure status classification/actions validation tests; mock/compose helper tests for provider statuses (no fake connected state). Run fail.
- [ ] **Step 2: Implement server/API/UI; ensure existing Meta integration functions reused; add audit events.**
- [ ] **Step 3: Run tests, `npx tsc --noEmit`; commit** (`feat: add integrations hub`).
