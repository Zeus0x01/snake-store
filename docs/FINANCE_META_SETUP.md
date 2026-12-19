# SNAKE Finance & BI + Meta Ads — Setup, Operations & Verification

This guide covers the Finance & Business Intelligence module (`/admin/finance`) and the native Meta Ads / Pixel / Conversions API integration (`/admin/marketing`). For formula definitions and design decisions, see `docs/superpowers/specs/2026-12-19-finance-bi-meta-ads-design.md`.

## 1. Architecture at a glance

- **Backend:** existing Next.js 15 App Router + Prisma/PostgreSQL. No separate service or duplicated order data.
- **Finance engine:** `src/server/finance.ts` performs Decimal-safe P&L, marketing/ROAS, capital, cash-flow, receivables/payables, inventory valuation, refund recording, and dashboard assembly. `src/server/finance-admin.ts` handles audited/idempotent manual expenses, capital movements, and manual ad spend. `src/server/finance-reports.ts` builds CSV/XLS reports and monthly/cumulative P&L.
- **Order integration:** `src/lib/orders.ts` and `src/server/orders.ts` snapshot historical item costs and payment fees, persist attribution fields, track `collectedAt`/`returnedAt`/`refundedAt`, normalize attribution, and perform idempotent refund restocking. Existing lifecycle rules remain the source of truth.
- **Admin APIs:** `/api/admin/finance/*`, `/api/admin/meta/*`, `/api/admin/orders/[id]/refund`, `/api/admin/orders`, `/api/admin/products`, plus `/api/cron/meta-sync`.
- **Meta integration:** `src/server/meta-api.ts` (Graph fetch, retry/pagination, OAuth helpers, secret redaction), `src/server/meta.ts` (connection state, sync, dashboard), `src/server/meta-capi.ts` (hashed Purchase payload, dedupe, retries).
- **Storefront:** `src/components/MetaPixel.tsx`, `src/lib/meta-client.ts`, product/cart/checkout/order-confirmation hooks, and `after()` Purchase dispatch in `src/app/api/orders/route.ts`.
- **Admin pages:** `/admin/finance` (`FinanceClient.tsx`) and `/admin/marketing` (`MarketingClient.tsx`); refund UI in `OrderDetailClient.tsx`; cost/costOverride inputs in `ProductsClient.tsx`.
- **Environment:** all new environment variables are optional until you enable Meta/CAPI/cron. Pixel ID is stored in the existing `StoreSetting` `meta` group from the admin UI (public config; no secret tokens in browser code).

## 2. Database migration

The additive migration is at `prisma/migrations/20261219000000_finance_meta_ads/migration.sql`.

It adds:

- `Product.cost`, `SizeStock.costOverride`, `OrderItem.unitCost`, and order snapshots/attribution/timestamps (`collectedAt`, `paymentFee`, `returnedAt`, `refundedAt`, `utm*`, `fbclid`, `fbp`, `fbc`, `landingPage`, `referrer`).
- Tables: `Refund`, `Expense`, `CapitalMovement`, `AdExpense`, `MetaConnection`, `MetaCampaign`, `MetaAdSet`, `MetaAd`, `MetaInsightDaily`, `MetaSyncRun`, `MetaConversionEvent`.
- Indexes and unique constraints for idempotency keys, Meta upsert keys, and conversion `eventId`.
- Only `ALTER TABLE … ADD COLUMN`, `CREATE TABLE`, `CREATE INDEX/UNIQUE INDEX`, and FK constraints — no drops or destructive changes.

Migration application notes:

- **Fresh local database:** this project historically uses `prisma db push` without baseline migrations, so `npx prisma db push && npm run db:seed` creates the complete schema. Running only `prisma migrate deploy` on a completely empty database will not create the pre-existing baseline tables.
- **Existing database without this feature yet:** back up first, then run `npx prisma migrate deploy`. Because there is no prior migration history, Prisma applies only this additive SQL migration and creates `_prisma_migrations`. Verify tables/columns afterward.
- **Database already updated via `prisma db push`:** do not re-run the SQL. Record it as applied:
  `npx prisma migrate resolve --applied 20261219000000_finance_meta_ads`
  The local development database was synced via `db push` and marked with this command on 2026-12-20.
- After applying anywhere: `npx prisma generate`, then build/deploy.
- Never use `prisma migrate reset` against production or a database you need to keep.

## 3. Environment variables

Add only the variables you need. `.env.example` documents placeholders. Never print `.env` values or commit real secrets.

| Variable | Required for | Notes |
| --- | --- | --- |
| `META_APP_ID` | Meta OAuth/sync | Meta Developer app ID. |
| `META_APP_SECRET` | Meta OAuth/sync | Server-only. Never expose to browser. |
| `META_REDIRECT_URI` | Meta OAuth | Optional if it equals `${NEXT_PUBLIC_SITE_URL}/api/admin/meta/oauth/callback`; otherwise must exactly match the Valid OAuth Redirect URI in the Meta app. |
| `META_GRAPH_VERSION` | Meta APIs | Optional, defaults to `v23.0`. |
| `META_ENCRYPTION_KEY` | Token encryption | Strongly recommended dedicated key: 64 hex chars (32 bytes) or base64 32 bytes. If omitted the server derives a key from `ADMIN_PASSWORD`; changing `ADMIN_PASSWORD` then invalidates stored tokens. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `META_CAPI_ACCESS_TOKEN` | Server CAPI (optional) | System User / Events Manager token with pixel events permission. Can instead be saved encrypted in `/admin/marketing`. |
| `CRON_SECRET` | Scheduled sync | Long random secret. Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; without it `/api/cron/meta-sync` returns 503. |

Existing variables (`DATABASE_URL`, `NEXT_PUBLIC_SITE_URL`, `ADMIN_PASSWORD`, shipping/InstaPay/WhatsApp settings) are unchanged. Do not put Meta tokens in `NEXT_PUBLIC_*` variables.

## 4. Manual Meta Developer setup

1. Create/configure a Meta Developer app (Business type) with the Marketing API product.
2. Under **Facebook Login / OAuth settings**, add the exact redirect URI:
   `https://<your-production-domain>/api/admin/meta/oauth/callback`
   (or your `META_REDIRECT_URI`). Add the production domain where required.
3. Keep OAuth scope at **`ads_read` only**. The app never requests `ads_management`.
4. Set `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` (if needed), and `META_ENCRYPTION_KEY` in Vercel/local env. Restart/redeploy after env changes.
5. In **Business Settings → Data Sources → Datasets/Pixels**, create or locate the Meta Pixel. Copy its numeric Pixel ID and save it in `/admin/marketing` (Meta Pixel ID).
6. For server-side Purchase events, create a Conversions API token (System User token or Events Manager dataset token with pixel events permission). Either:
   - save it in `/admin/marketing` (encrypted at rest with AES-256-GCM), or
   - set `META_CAPI_ACCESS_TOKEN`.
   Token resolution order is: stored encrypted token → env token → unexpired connected OAuth token.
7. On `/admin/marketing`, click **ربط حساب Meta عبر OAuth** (only shown when app config is complete), approve `ads_read`, then select the ad account and currency in the account selector.
8. Click **مزامنة** for a date range (max 92 days per manual sync) and verify the **آخر مزامنة ناجحة** timestamp and run log. Sync stores daily campaign/adset/ad insights and campaign/adset/ad metadata.
9. Set `CRON_SECRET` in Vercel. `vercel.json` schedules `GET /api/cron/meta-sync` every 6 hours. The cron retries failed CAPI events and syncs the last 7 Cairo days when connected. Test manually with the bearer header once deployed.

### OAuth and token lifecycle

- OAuth state is stored in an httpOnly, same-site cookie scoped to `/api/admin/meta/oauth`; callback checks it and requires `meta.manage`.
- Tokens are encrypted server-side; API responses only return booleans such as `hasAccessToken` / `hasCapiToken`.
- Expired tokens (expiry timestamp or Meta error code 190) mark the connection `EXPIRED`, fail sync with a clear error, and require reconnecting. Reconnect replaces the encrypted token.
- Disconnecting clears the OAuth token and selected account, keeps historical insights, and retains the Pixel/CAPI settings until manually changed/cleared.
- Meta errors are redacted for `access_token`, `client_secret`, and `fb_exchange_token` query/form values before being stored or shown.
- Sync uses cursor pagination and retries transport failures and rate-limit codes (429; Meta codes 4, 17, 32, 613, 80000; subcodes 2446079, 1487534) with bounded backoff. Each run is logged in `MetaSyncRun`; `lastSyncAt` advances only on success. Daily insight rows are upserted per `(account, level, objectId, date)` and rows outside the fetched dates are preserved.
- Budgets come from Marketing API minor units and are divided by 100 for display in the account currency.

## 5. Pixel, CAPI and attribution

### Browser Pixel

- Pixel ID is public site config from `StoreSetting` (`meta.pixelId`), read by `getPublicSettings()`. No access token ever reaches the browser.
- When a valid Pixel ID is set, `MetaPixel.tsx` initializes the base code and fires:
  - `PageView` on initial load and SPA route changes;
  - `ViewContent` on product pages;
  - `AddToCart` when items are added;
  - `InitiateCheckout` from cart/checkout entry;
  - `Purchase` on order confirmation using `eventID = purchase_<orderId>`.
- Without a valid Pixel ID all calls are safe no-ops. Events fired before initialization are queued in memory.
- Attribution in `src/lib/meta-client.ts` stores UTMs, `fbclid`, `fbp`, `fbc`, first landing page, and referrer in local storage; a new touch updates UTMs, and a new `fbclid` creates a new timestamped `fbc`. Checkout submits these fields; orders persist normalized values (`src/lib/orders.ts`).
- Normalized attribution fields are also available to existing analytics/orders (`utmSource`, `utmMedium`, `utmCampaign`, `utmContent`, `utmTerm`, `fbclid`, `fbp`, `fbc`, `landingPage`, `referrer`).

### Conversions API (server Purchase)

- `POST /api/orders` creates the order, schedules `sendPurchaseConversionForOrder()` via Next `after()` (checkout is not blocked), and returns immediately.
- Payload: `event_name = Purchase`, `event_id = purchase_<orderId>`, `event_time = order.createdAt` (Unix seconds), `action_source = website`, `currency = EGP`, `value = order.total`, contents aggregated per product, `order_id = order.number`, and hashed user data: lowercase email, normalized Egyptian phone digits, first/last name, city, country `eg`; plus `fbp`, `fbc`, client IP, and user agent when available.
- Deduplication: a unique `MetaConversionEvent.eventId` record is created/updated; once `SENT` it is never sent again, including on later order status changes. Browser and server share the same event ID so Meta can deduplicate across channels. Failures are stored with attempts/error; cron retries failed events up to 5 total attempts. Because Meta rejects old events, retries after Meta's CAPI window (about 7 days) can fail.
- A missing Pixel ID or CAPI token results in a skipped/failed log entry (`pixel_not_configured` / `capi_token_not_configured`), never a fabricated success.

## 6. Finance data entry workflow

1. **Set product costs** in `/admin/products`: product cost and optional per-size `costOverride` (EGP). Costs are used for future order-item snapshots (`unitCost`) at order placement and for current inventory valuation. Missing costs stay blank and trigger uncosted warnings; selling price is never substituted.
2. **Confirm payment** on orders when payment is actually collected (existing workflow). This sets `paymentStatus = PAID`, `collectedAt`, and the payment-fee snapshot (`paymentFee`) using the percent/fixed settings from `/admin/finance` → Reports settings.
3. **Record refunds** from `/admin/orders/[id]` (requires `finance.manage` and a paid/refunded order). Partial or full amounts are validated against the remaining refundable balance; the order row is locked during the transaction. Optional restock applies only to a full remaining refund, never double-restocks, and uses idempotent `REFUND_RESTOCK` inventory movement. A full refund sets order status `REFUNDED` (unless cancelled), payment status `REFUNDED`, and `refundedAt`. The form keeps one idempotency key per attempt to make retries safe.
4. **Enter operating expenses** in `/admin/finance` → Expenses with category, date (Cairo day), amount, payment status, and optional paid date/vendor/reference. Categories: manufacturing (extra/non-inventory), marketing, shipping, packaging, salaries, software, photography, content production, maintenance, other. Marketing expenses count in advertising spend, not manual operating expenses. Edits and voids keep audit records.
5. **Enter manual ad spend** in `/admin/finance` → Marketing for non-Meta or manually tracked campaigns (platform, campaign name, spend, manually attributed revenue, currency, payment status). Manual attribution is explicitly labeled as manual. Only EGP manual rows enter EGP finance totals.
6. **Enter capital movements** in `/admin/finance` → Capital: initial capital, additional injection, owner withdrawal, inventory investment. Capital injections are never revenue. `INVENTORY_INVESTMENT` and `WITHDRAWAL` reduce cash; `INITIAL_CAPITAL`/`ADDITIONAL_CAPITAL` increase cash. Do not also record the same inventory outlay as a `MANUFACTURING` expense or it will be counted twice in cash flow.
7. **Review tabs** in `/admin/finance`:
   - **Overview:** revenue, profit, cash, capital, inventory, uncosted/non-EGP warnings.
   - **P&L:** accrual income statement and order counts.
   - **Marketing/ROAS:** spend mix, manual vs Meta attribution, tracked orders and collected revenue.
   - **Capital:** contributed/reinvested capital, current cash, receivables/payables.
   - **Expenses / Inventory / Cash Flow:** operational detail, valuation, and opening-to-closing cash reconciliation.
   - **Reports:** 7 report types (monthly P&L, revenue, expenses, marketing, inventory, cash flow, capital) as CSV or Excel-compatible `.xls`, using the dashboard's period filter. Monthly P&L iterates Cairo month slices; its total row carries total net profit only. Exports use UTF-8 BOM and sanitize formula-like text cells.
8. **Date filters:** Today, Last 7 Days, Last 30 Days, This Month, Previous Month, Custom — all resolved in `Africa/Cairo` and passed as half-open UTC `[start, end)` to queries.

### Recognition rules to keep in mind

- P&L is accrual/booked based. Cash flow is collected/paid based (refunds dated by record creation; recorded refunds are treated as paid).
- Full cancellation/return/refund removes the order from recognized revenue/COGS/tracked metrics, restating prior-period P&L if status changes later. Partial refunds reduce net revenue and are not allocated per campaign.
- Available Cash is closing cash as of the selected range end. Opening cash is computed from all prior records since 2000-01-01; the balance can go negative if records are incomplete or cash was spent elsewhere.
- Total Invested Capital = contributed capital + (cumulative net profit through range end − cumulative owner withdrawals).
- Inventory valuation uses active products' remaining variant stock (including inactive variants) × current effective cost (`costOverride ?? product.cost`); retail value is separate. Missing costs are flagged, not estimated.
- Outstanding receivables = booked active orders created before range end not yet paid/refunded (excluding `AWAITING_PAYMENT` and reversed statuses). Payables = unpaid expenses + unpaid EGP manual ads dated before range end + refunds due on collected reversed orders (less refunds recorded before range end). Unpaid Meta spend is not assumed paid. These balances use current statuses and have no aging.

## 7. Permissions

| Capability | Permission | OWNER | MANAGER | CONTENT_EDITOR / ORDER_STAFF |
| --- | --- | --- | --- | --- |
| View finance, reports data, Meta view | `finance.view` / `meta.view` | Yes | Yes | No |
| Create/edit/void expenses and manual ads | `finance.expenses` | Yes | Yes | No |
| Create/edit/void capital movements | `finance.capital` | Yes | Yes | No |
| Download CSV/XLS reports | `finance.export` | Yes | Yes | No |
| Payment-fee settings, refunds | `finance.manage` | Yes | Yes | No |
| Meta OAuth/account selection/Pixel/CAPI/sync | `meta.manage` | Yes | Yes | No |

All checks run server-side (`requireAdminApi(permission)` / `requireAdminPage(permission)`). Admin mutation routes verify same origin and all financial mutations write `ActivityLog` entries. `ORDER_STAFF` and `CONTENT_EDITOR` receive none of the new permissions; finance/Meta pages show an authorization denial and APIs return 403. Existing admin auth/session/rate-limiting infrastructure is reused.

## 8. Tests and verification

Run from the project root:

```bash
npx prisma generate
npx tsc --noEmit
npm test                 # finance integration/unit tests + mocked Meta/CAPI tests
npm run build
```

- `tests/finance.test.ts`: pure Decimal/date/permission/attribution/report helpers; integration tests with disposable records and `finally` cleanup covering COD collected vs uncollected, cancelled/returned/full & partial refunds, restock/idempotency, historical cost snapshots, capital not revenue, cash flow, receivables/payables, inventory valuation, dashboard formulas, exports/dashboard parity, expense/capital/ad CRUD with audit/idempotency.
- `tests/meta.test.ts`: mocked Meta fetch tests for OAuth URL/scope (`ads_read` only), code exchange, pagination, rate-limit retry, ad-account discovery, insight parsing/malformed purchases, budgets, token expiry, CAPI hashing/payload/dedupe decision, secret redaction/encryption.
- `tools/finance-meta-smoke.ts` (`npm run test:finance-smoke` after starting `npm run build && npm run start` on port 3000): production-build HTTP/UI smoke with Playwright. Verifies owner login, all 8 finance tabs, finance APIs, CSV/XLS exports matching dashboard net revenue, marketing page/API, secret non-disclosure, OAuth start behavior, cron auth rejection, unpaid order refund UI block, and 403 RBAC denial (pages + APIs + mutations + refunds) with a temporary `ORDER_STAFF` user that is cleaned up. The script reads `ADMIN_PASSWORD` from local env silently; never pass it as a CLI argument.
- The finance test intentionally logs expected Prisma unique-constraint errors during duplicate-idempotency checks; those are handled and the test still passes. Cleanup removes test orders/products/customers/finance records/audit logs.

Verified locally on 2026-12-20:
- `npx tsc --noEmit` — passed.
- `npm test` — all finance and Meta checks passed.
- `npm run build` — production build passed.
- `npm run test:finance-smoke` — 47 checks passed (against production build).
- Database test cleanup left baseline counts unchanged (1 admin, 1 order, 8 products, 0 expenses/capital/ads/Meta rows, 14 audit logs, 2 settings).

## 9. Optional manual database check

```sql
-- Expected additive tables after migration
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_name IN (
  'Refund','Expense','CapitalMovement','AdExpense','MetaConnection',
  'MetaCampaign','MetaAdSet','MetaAd','MetaInsightDaily','MetaSyncRun','MetaConversionEvent'
);
```

Check `_prisma_migrations` for `20261219000000_finance_meta_ads` (once marked/applied) and verify counts via Prisma or a read-only SQL client. Do not print connection strings or secrets in logs.

## 10. Known limitations and operational cautions

- No live Meta OAuth/sync/CAPI verification was possible in this environment because Meta Developer app credentials, redirect URI, pixel, and ad account were not configured. Automated Meta tests use mocked fetch; configure real credentials and perform a live sync/CAPI test in your deployment.
- Meta-reported purchase value/purchases and ROAS are estimates from Meta and are not accounting revenue or collected cash. Manual attributed revenue is also an estimate. Meta reach is a sum of daily values, not unique reach. Meta account currency is preserved; non-EGP Meta spend is excluded from EGP totals (flagged) rather than converted with a made-up FX rate.
- The Meta Graph request hard limit in this implementation is 100 pages per paginated call (objects and insights). Very large accounts may need a wider range or follow-up sync.
- CAPI retries have a 5-attempt cap and use the original order timestamp; Meta's event freshness window can make late retries fail. Browser ad blockers may prevent Pixel events, while CAPI provides server-side coverage.
- The Storefront Pixel does not implement a cookie-consent gating UI; add consent management if legally required in your market.
- Reversing an order after the fact restates historical P&L because recognition is current-status based. There is no closed-period lock or double-entry ledger.
- Outstanding receivables/payables use current statuses, cover only modeled categories, and have no aging report. Unpaid Meta accrual is not posted as a payable; enter manual expenses/manual ad rows for non-Meta cash obligations.
- Cash flow double-counts if the same outlay is recorded as both `INVENTORY_INVESTMENT` and a manufacturing/supplier expense. Record each real cash movement once.
- Monthly P&L report's total row only aggregates net profit; per-month rows contain full P&L values.
- Existing catalog data had zero active stock and zero costs at build time; the UI will show uncosted/zero warnings until costs, products, expenses, and capital data are entered.
- Refund UI/API only allows refunds for orders whose payment was confirmed (`PAID`/`REFUNDED`). A recorded refund cannot be edited or voided in this version; create an accurate record and use audit logs for traceability (no destructive deletes).
- Finance and Meta settings are stored in existing `StoreSetting`/new tables; rotating `ADMIN_PASSWORD` invalidates stored encrypted Meta tokens if `META_ENCRYPTION_KEY` is not set. Always set a dedicated `META_ENCRYPTION_KEY`.

## 11. Troubleshooting

- **`META_APP_ID` / `META_APP_SECRET` / `META_ENCRYPTION_KEY` missing on `/admin/marketing`:** set the env vars, redeploy/restart, and reload.
- **OAuth redirect URI error:** ensure `META_REDIRECT_URI` exactly matches the Valid OAuth Redirect URI in Meta and `NEXT_PUBLIC_SITE_URL` uses the public HTTPS origin.
- **Connection becomes `EXPIRED` on sync:** reconnect via OAuth; check Meta error code 190/token revocation in the sync run error.
- **CAPI events failing with token not configured:** save a CAPI token in `/admin/marketing` or set `META_CAPI_ACCESS_TOKEN`, ensure Pixel ID is saved, then wait for `/api/cron/meta-sync` to retry failed events (there is no separate manual resend button; events already `SENT` are never resent).
- **Cron returns 401/503:** 503 means `CRON_SECRET` is missing; 401 means the bearer token does not match or is absent. Vercel Cron must send `Authorization: Bearer <CRON_SECRET>`.
- **Finance totals mostly zero:** verify order dates fall in the selected Cairo period, orders are not reversed, costs are entered before new orders, payments are confirmed for cash, and expenses/capital are dated correctly.
- **Uncosted warnings:** add `Product.cost` and/or per-size `SizeStock.costOverride` in `/admin/products`; existing order item snapshots are historical and are not rewritten retroactively.
- **Migration says column already exists:** the schema was previously pushed with `prisma db push`; record the migration with `npx prisma migrate resolve --applied 20261219000000_finance_meta_ads` after verifying columns match.
