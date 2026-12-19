# Finance & BI + Meta Ads Implementation Plan

> **Status:** Completed 2026-12-20. All tasks and verification steps below were executed; see `docs/FINANCE_META_SETUP.md` for setup, formulas, migrations, tests, and limitations. This plan is the record of work, not the live checklist for the follow-up Admin Mobile/PWA work.

**Goal:** Add a real, auditable Finance & BI module and native Meta Marketing API/Pixel/CAPI integration to the existing SNAKE admin platform without replacing the storefront, backend, or existing data.

**Architecture:** Extend the existing Prisma/PostgreSQL schema with additive Decimal financial tables and Meta integration tables; compute all reporting server-side; expose permissioned admin APIs and responsive Arabic admin UI following the existing charcoal/bone/moss design system. Reuse existing Order, OrderItem, Product, SizeStock, ActivityLog, and auth/permission infrastructure.

**Tech Stack:** Next.js 15 App Router, TypeScript, Prisma 6/PostgreSQL, Zod, `web-push` (existing), Graph API via server fetch, Vercel cron.

**Spec:** `docs/superpowers/specs/2026-12-19-finance-bi-meta-ads-design.md`

## Global Constraints

- Preserve existing data and architecture; additive migrations only, no destructive changes.
- Never fabricate cost, spend, attribution, or customer data.
- All new stored monetary values are Decimal(14,2) and calculated with Prisma.Decimal on the server.
- Unpaid/cancelled/returned orders must not inflate collected cash; Meta-reported metrics are labeled separately from SNAKE actuals.
- All finance routes require server-side RBAC; all mutations are audit logged.
- Meta OAuth uses only `ads_read`; tokens stay server-side encrypted.
- Existing InstaPay-only active payment configuration remains unchanged.

---

### Task 1: Database schema, Decimal/date/permission foundations — complete

**Actual files:** `prisma/schema.prisma`, `prisma/migrations/20261219000000_finance_meta_ads/migration.sql`, `src/lib/decimal.ts`, `src/lib/dates.ts`, `src/lib/permissions.ts`, `src/lib/secrets.ts`, `src/lib/finance-types.ts`, `src/server/settings.ts`, `.env.example`.

- [x] Add `Product.cost`, `SizeStock.costOverride`, `OrderItem.unitCost`, Order `collectedAt/paymentFee/returnedAt/refundedAt` and attribution fields.
- [x] Add `Refund`, `Expense`, `CapitalMovement`, `AdExpense`, `MetaConnection`, `MetaCampaign`, `MetaAdSet`, `MetaAd`, `MetaInsightDaily`, `MetaSyncRun`, `MetaConversionEvent`.
- [x] Add Decimal helpers, Cairo date range resolver, AES-256-GCM secret encryption, finance labels/constants, and new permissions.
- [x] Create additive migration SQL (UTF-8) and sync schema; local migration marked applied with `prisma migrate resolve --applied` after `db push`.

### Task 2: Order lifecycle, cost snapshots, refunds, attribution — complete

**Actual files:** `src/lib/orders.ts`, `src/server/orders.ts`, `src/app/api/orders/route.ts`, `src/app/api/admin/orders/route.ts`, `src/app/api/admin/orders/[id]/refund/route.ts`, `src/app/admin/(panel)/orders/[id]/page.tsx`, `src/components/admin/OrderDetailClient.tsx`, `src/server/finance.ts`.

- [x] Snapshot effective product/variant cost on order creation; persist attribution payload/cookies.
- [x] Capture `collectedAt`, payment fee snapshot, `returnedAt`, `refundedAt` on lifecycle transitions.
- [x] Implement idempotent, row-locked refund endpoint (full/partial, paid-only validation, optional full-refund restock via `REFUND_RESTOCK`), audit log, and export audit coverage.
- [x] Expose refunds in order detail and add refund UI (history, remaining amount, reason, optional restock, stable idempotency key, paid-state guard).

### Task 3: Finance calculation engine and API — complete

**Actual files:** `src/server/finance.ts`, `src/server/finance-admin.ts`, `src/server/finance-reports.ts`, `src/app/api/admin/finance/**`, `src/app/api/admin/orders/[id]/refund/route.ts`.

- [x] Implement period engine for P&L, marketing/ROAS, capital, inventory valuation, cash flow, receivables/payables (formulas reconciled in spec).
- [x] Implement expenses/capital/manual campaign create/edit/void with audit trails and idempotency keys.
- [x] Implement finance settings (payment fee config) and CSV/XLS report endpoints (7 reports) matching dashboard figures.
- [x] Add server-side permission checks for view, expenses, capital, export, manage.

### Task 4: Finance admin UI — complete

**Actual files:** `src/app/admin/(panel)/finance/page.tsx`, `src/components/admin/FinanceClient.tsx`, `src/app/admin/admin.css`, `src/components/admin/AdminShell.tsx`, `src/components/admin/ProductsClient.tsx`, `src/app/api/admin/products/route.ts`, `src/lib/admin-types.ts`.

- [x] Add Finance nav entry + mobile access.
- [x] Build tabs for Overview, P&L, Marketing, Capital, Expenses, Inventory, Cash Flow, Reports with Cairo period filters, stat cards/tables, forms, loading/empty/error states, and report download buttons.
- [x] Add cost/costOverride entry/edit to product admin so missing costs can be entered.
- [x] Add analytics/format helpers, uncosted/non-EGP warnings, and Reports export buttons.

### Task 5: Meta Ads backend — complete (live credentials unavailable; mocked tests pass)

**Actual files:** `src/server/meta-api.ts`, `src/server/meta.ts`, `src/server/meta-capi.ts`, `src/app/api/admin/meta/**`, `src/app/api/cron/meta-sync/route.ts`, `vercel.json`.

- [x] OAuth start/callback with state cookie, long-lived token exchange, ad account listing/selection, encrypted token/CAPI storage, disconnect/clear.
- [x] Marketing API sync (campaigns/ad sets/ads/daily insights, cursor pagination, rate-limit retry, upserts, sync run log, token expiry/revocation handling, secret redaction).
- [x] Meta dashboard calculations separating Meta-reported vs SNAKE tracked/confirmed/delivered/collected with campaign-level UTM matching.
- [x] CAPI Purchase sender with hashing, `purchase_<orderId>` event ID dedupe, attempts/error logging, cron retry, never exposing tokens.

### Task 6: Storefront Pixel + attribution — complete

**Actual files:** `src/components/MetaPixel.tsx`, `src/lib/meta-client.ts`, `src/components/AddToCartPanel.tsx`, `src/components/CheckoutForm.tsx`, `src/components/ProductExperience.tsx`, `src/app/layout.tsx`, `src/app/api/orders/route.ts`, `src/server/settings.ts` (public config emitted through the existing `/api/public/site` route).

- [x] Add public Meta config to site settings and Meta Pixel initialization with safe no-op when unset.
- [x] Fire PageView (initial + SPA), ViewContent, AddToCart, InitiateCheckout, Purchase with real IDs/values/currency and stable `purchase_<orderId>` event ID dedupe.
- [x] Capture and submit UTMs/fbclid/fbp/fbc/landing/referrer; normalize and persist on orders; send CAPI Purchase via Next `after()` after order creation.

### Task 7: Meta admin UI — complete

**Actual files:** `src/app/admin/(panel)/marketing/page.tsx`, `src/components/admin/MarketingClient.tsx`.

- [x] Connection status, setup requirements, OAuth connect/reconnect, account selector, disconnected/expired handling, Pixel/CAPI configuration, manual sync, last success/errors, sync run log, conversion event log.
- [x] KPI cards, Meta vs SNAKE comparison, campaign/adset/ad tables, date filters, history note, loading/empty/error states.

### Task 8: Tests, verification, documentation — complete

**Actual files:** `tests/finance.test.ts`, `tests/meta.test.ts`, `tools/finance-meta-smoke.ts`, `package.json` (`test`, `test:finance`, `test:meta`, `test:finance-smoke`), `docs/FINANCE_META_SETUP.md`.

- [x] Test COD collected/uncollected, cancelled, returned, partial/full refunds, ads/profit/ROAS, historical cost, capital not revenue, Cairo date filters, export/dashboard parity, permissions, expense/capital/ad CRUD/audit/idempotency, refund restock/idempotency.
- [x] Test Meta parsing/pagination/rate-limit/token expiry/CAPI normalization/payload/dedupe/secret encryption with mocked fetch.
- [x] Run `npx tsc --noEmit`, `npm test`, `npm run build`, and production-build Playwright smoke (`tools/finance-meta-smoke.ts`): 47 checks passed, temporary RBAC test user cleaned up, test DB counts restored.
- [x] Document formulas, migrations, architecture, features, tests, limitations, and Meta Developer setup in `docs/FINANCE_META_SETUP.md` and reconciled spec.

### Deferred to follow-up request

- Dedicated Admin Mobile Application / PWA extension (architecture audit and plan to be produced before modifying the existing system).
