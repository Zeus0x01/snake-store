# SNAKE Finance & BI + Meta Ads — Design Decisions

**Date:** 2026-12-19 (reconciled 2026-12-20 against the implemented code)
**Status:** Implemented; see `docs/FINANCE_META_SETUP.md` for setup, migrations, tests, and operating notes.

## Baseline before this module

- Prisma/PostgreSQL with `Product`, `SizeStock`, `Order`, `OrderItem`, `Discount`, `DiscountRedemption`, `PaymentSubmission`, `ActivityLog`, `AdminUser`/roles, `StoreSetting`.
- Order lifecycle already separated `status`, `fulfillmentStatus`, `paymentStatus`, and shipping fields (`shippingCost`, `shippingProvider`, `trackingNumber`).
- All pre-existing prices/amounts were integer EGP (`Int`). There were no cost fields, expenses, capital movements, refunds, ad spend, attribution fields, Meta models, or pixel/CAPI code.
- Admin APIs enforced role permissions through `requireAdminApi(permission)` and `logActivity` already existed.
- Finance data is entered by the admin or derived from real orders; nothing is invented or backfilled with guessed values.

## Chosen approach

**Native SNAKE finance module on the existing Prisma/Next.js backend** — no duplicate order tables or external accounting service. New tables store only records that do not exist today (historical cost/fee snapshots, refunds, expenses, capital movements, manual campaign spend, Meta connection/insights/CAPI events). Existing orders/products remain the source of truth.

Rejected alternatives:
- Double-entry general ledger: stronger accounting purity, but far larger migration/UI and unnecessary for this single-store scope.
- External accounting/Meta SDK worker: adds infrastructure and credentials not present in the current Vercel app; native Graph API calls + Vercel cron fit better.

**Meta integration is native OAuth + Marketing API sync + server-side Conversions API relay**, using `ads_read` only for reporting. CAPI uses a stored encrypted token, `META_CAPI_ACCESS_TOKEN`, or the unexpired OAuth token; OAuth never requests `ads_management`.

## Money, dates, and idempotency

- New financial columns use PostgreSQL `Decimal(14,2)` and server arithmetic uses `Prisma.Decimal`; no JS floats for stored/computed amounts.
- API money values are serialized as decimal strings; the UI formats for display.
- Date filters use Cairo (`Africa/Cairo`) day boundaries and half-open UTC intervals `[start, end)`. Plain dates on expenses/capital/ads are anchored at Cairo day start; `Order.createdAt`, `Order.collectedAt`, `Refund.createdAt`, and `paidAt` are exact timestamps.
- Existing integer EGP order columns are converted to Decimal in calculations; order cost/fee snapshots are Decimal.
- Mutating finance records accept an idempotency key (unique in the DB); records are edited/voided with audit metadata instead of hard deletion. Refund creation locks the order row with `SELECT … FOR UPDATE`, checks remaining refundable balance, and resolves idempotency-key races via the unique key.

## Financial formulas (as implemented)

### Recognition and profit & loss (accrual/booked basis)

- **Recognized orders:** orders created in the selected range excluding `CANCELLED`, `RETURNED`, and `REFUNDED` (full reversal). Revenue recognition is status-based: a later full cancellation/return/refund restates earlier periods' P&L. Unpaid orders can count in booked revenue but never in collected cash.
- **Reverse/return handling:** reversed orders contribute no product sales, shipping, discounts, COGS, or fulfillment cost. If the order was not restocked (`restockedAt` null), each item's historical `unitCost × qty` is an **inventory loss**; missing costs stay flagged, never estimated.
- **Gross Product Sales** = recognized order `subtotal` at historical sale prices.
- **Shipping Revenue** = shipping charged to customers on recognized orders.
- **Gross Revenue** = product sales + shipping revenue.
- **Discounts** = order discounts on recognized orders.
- **Partial Refunds** = refund records dated in range whose order is not cancelled and not in a reversed status. Refunds on reversed orders are represented by excluding the order, not counted again as partial refunds.
- **Net Revenue** = Gross Revenue − Discounts − Partial Refunds.
- **COGS** = `OrderItem.unitCost × qty` snapshots for recognized orders. Missing `unitCost` is never replaced by selling price; it is flagged as uncosted sold quantity.
- **Fulfillment Costs** = recorded order `shippingCost` + captured `paymentFee` on recognized orders. Payment fee is snapshotted from payment settings at payment confirmation.
- **Manual Operating Expenses** = non-voided `Expense` rows dated in range excluding category `MARKETING`.
- **Operating Expenses** = Fulfillment Costs + Manual Operating Expenses + Inventory Loss Cost.
- **Gross Profit** = Net Revenue − COGS.
- **Operating Profit** = Gross Profit − Operating Expenses.
- **Net Profit** = Operating Profit − Advertising Spend.
- **Gross Margin %** = Gross Profit ÷ Net Revenue × 100 (null if Net Revenue ≤ 0). **Profit Margin %** = Net Profit ÷ Net Revenue × 100 (null if Net Revenue ≤ 0).
- **AOV** = Net Revenue ÷ recognized orders (0 when none).
- **Contribution Margin** = Net Revenue − COGS − Fulfillment Costs. **Break-even ROAS** = Net Revenue ÷ Contribution Margin (equivalently the inverse of contribution-margin ratio); null when Contribution Margin ≤ 0.

### Marketing and attribution

- **Meta Spend / Meta Purchase Value** = sum of synced `MetaInsightDaily` rows at `CAMPAIGN` level for the selected dates in EGP only. Non-EGP Meta currencies are listed as warnings and excluded from EGP totals.
- **Manual Ad Spend / Manual Attributed Revenue** = non-voided `AdExpense` rows dated in range in EGP only.
- **Marketing Expenses** = manual `Expense` category `MARKETING` in range.
- **Advertising Spend** = Meta Spend + Manual Ad Spend + Marketing Expenses.
- **Attributed Revenue** = Meta Purchase Value + Manual Attributed Revenue. Manual attribution is always labeled manual and is not server-verified Meta attribution.
- **ROAS** = Attributed Revenue ÷ Advertising Spend. **Meta ROAS** = Meta Purchase Value ÷ Meta Spend.
- **SNAKE tracked orders:** recognized orders whose `fbclid`, `fbc`, or normalized `utmSource` is a Meta source (`facebook`, `meta`, `fb`, `instagram`, `ig`). Tracked revenue is order `total`; confirmed count uses `CONFIRMED`, `PROCESSING`, `READY_FOR_SHIPMENT`, `SHIPPED`, `OUT_FOR_DELIVERY`, `DELIVERED`; delivered uses `DELIVERED`; tracked collected revenue sums tracked orders with `collectedAt` and `paymentStatus` `PAID` or `REFUNDED`. Partial refunds are not allocated per campaign/order tracked totals.
- **New Customers** = customers whose `firstOrderAt` falls in range. **Acquired Customers** = distinct new-customer ids among recognized tracked orders.
- **CPA** = Advertising Spend ÷ Acquired Customers. **CAC** = Advertising Spend ÷ New Customers. **Cost per Order** = Advertising Spend ÷ Confirmed Tracked Orders. **Conversion Rate %** = Confirmed Tracked Orders ÷ Meta Link Clicks × 100.
- **Meta campaign/adset/ad tables:** aggregate synced insights over the period. Reach is the sum of daily reported reach, not deduplicated unique reach. Budgets synced from Marketing API minor units are shown in major currency units (`/100`). Meta campaign/ad tables are displayed in account currency; only EGP Meta data enters finance totals.
- **Meta attribution comparison:** campaign-level tracked orders match SNAKE `utmCampaign` (case-insensitive) to synced campaign id or name. Meta-reported purchases/value are never equated to SNAKE tracked, confirmed, delivered, or collected results; unmatched tracked orders are shown as unattributed.

### Cash flow (collected/paid basis)

- Cash events are dated by `Order.collectedAt`, `Expense.paidAt`, `AdExpense.paidAt`, `Refund.createdAt`, and capital movement `date`. Recorded refunds are treated as paid on their recorded date. Only `PAID` expenses/manual ads affect cash; voided records are excluded.
- **Opening Cash** for a range = cumulative cash effects before `range.start` (all dates since `2000-01-01`): capital injections − owner withdrawals − `INVENTORY_INVESTMENT` capital movements + collected customer payments (`paymentStatus` `PAID`/`REFUNDED`) − recorded refunds − paid expenses − paid EGP manual ad expenses.
- **Period Inflows** = non-COD customer payments collected in range + COD collections in range + capital injections (`INITIAL_CAPITAL`, `ADDITIONAL_CAPITAL`).
- **Period Outflows** = refunds recorded in range + paid `MANUFACTURING` expenses + `INVENTORY_INVESTMENT` capital movements + paid `MARKETING` expenses + paid EGP manual ads + paid `SHIPPING` expenses + all other paid expense categories + owner `WITHDRAWAL`s.
- **Net Cash Flow** = Inflows − Outflows. **Closing Cash** = Opening Cash + Net Cash Flow.
- **Available Cash / Current Cash Balance** on the dashboard is closing cash as of the selected range end. It can be negative; inventory is an asset and never cash.
- **Collected Revenue** overview metric = non-COD customer payments + COD collections − refunds paid, all within the selected range (customer cash net of refunds). **Gross Customer Payments** are shown separately in cash flow; online/InstaPay and COD collections are reported separately.
- Operational warning: record a given cash outlay once — either as an expense (e.g. `MANUFACTURING`) or an `INVENTORY_INVESTMENT` capital movement, not both, because both reduce cash.

### Receivables, payables, capital, inventory

- **Outstanding Receivables** = booked order `total` for orders created before the range end, status not in `CANCELLED`/`RETURNED`/`REFUNDED`/`AWAITING_PAYMENT`, and `paymentStatus` not in `PAID`/`REFUNDED` (therefore unpaid or failed-payment orders in an active workflow state). No partial-payment allocation or aging is modeled.
- **Outstanding Payables** = unpaid non-voided expenses dated before range end + unpaid non-voided EGP manual ad expenses dated before range end + **Refunds Due**. Refunds Due = for orders that were collected before range end and now have status `CANCELLED`/`RETURNED`/`REFUNDED`, `order.total` minus refunds recorded before range end, when positive. Accrued unpaid Meta spend is not treated as paid cash and is not included in payables. Payables/receivables use current statuses at query time.
- **Contributed Capital** = non-voided `INITIAL_CAPITAL` + `ADDITIONAL_CAPITAL` movements dated before range end.
- **Reinvested Profits** = cumulative Net Profit from `2000-01-01` through range end (using the same status-based P&L engine) − cumulative non-voided owner `WITHDRAWAL`s dated before range end. It may be negative; withdrawals are not expenses in P&L.
- **Total Invested Capital** = Contributed Capital + Reinvested Profits. Capital injections are never revenue. `INVENTORY_INVESTMENT` is a cash outflow classification and is not added again to contributed capital.
- **Inventory Valuation** = for active products, every variant with remaining stock (including variants marked inactive) × current effective cost (`variant.costOverride ?? product.cost`). Missing cost contributes `0` and is flagged as uncosted quantity; selling price is never substituted. **Retail Value** = variant stock × effective selling price (`variant.priceOverride ?? product.price`) and is shown separately.

## Meta Ads behavior

- OAuth: `GET /api/admin/meta/oauth/start` (permission `meta.manage`) sets an httpOnly state cookie and redirects to Facebook OAuth with `scope=ads_read`; callback validates state, exchanges the code for a long-lived token, encrypts it with AES-256-GCM (`META_ENCRYPTION_KEY`, falling back to a key derived from `ADMIN_PASSWORD`), fetches ad accounts, and either keeps the prior valid selection or auto-selects when only one account exists. Admin selects an account in `/admin/marketing`.
- Tokens are server-only; API responses return presence booleans, never token values. Expiry is detected on expiry timestamp or Meta error code 190; the connection is marked `EXPIRED`, sync fails cleanly, and UI prompts reconnect. Reconnect replaces the encrypted token.
- Sync: campaigns, ad sets, ads, and daily insights at campaign/adset/ad levels with cursor pagination, retry/backoff on transport errors and Meta rate-limit codes, and upserts keyed by `(account, level, object, date)` (objects keyed by `(account, metaId)`). Existing rows outside fetched dates are preserved; manual sync maximum range is 92 days. Each run writes a `MetaSyncRun` row and `lastSyncAt` only advances on success; the dashboard exposes last successful run, recent runs, and last error. Failure messages have token/secret query params redacted before storage/display.
- Cron: `vercel.json` schedules `GET /api/cron/meta-sync` every 6 hours. It requires `Authorization: Bearer <CRON_SECRET>` (503 if `CRON_SECRET` is unset); it retries failed CAPI events (up to 10), then syncs the last 7 Cairo days when Meta is connected.
- CAPI Purchase: sent server-side after order creation using Next.js `after()` so checkout is not blocked. `event_id = purchase_<orderId>`, `event_name = Purchase`, `event_time = order.createdAt`, `action_source = website`, `currency = EGP`, contents aggregated by product with order value. User data includes SHA-256 hashes of normalized email, Egyptian phone, first/last name, city, country `eg`, plus `fbp`/`fbc`/client IP/user agent when available. A unique `MetaConversionEvent` row per `eventId` prevents duplicate sends; `SENT` is never resent, failures are retried by cron up to 5 attempts, and status/last error are stored without raw PII. Meta rejects events older than its CAPI window, so retries too late can fail.
- CAPI token resolution order: stored encrypted `capiTokenEnc` → `META_CAPI_ACCESS_TOKEN` → unexpired connected OAuth token. Missing pixel/CAPI config marks the event failed/skipped without fabricating success. Disconnect clears OAuth token/account selection while retaining Pixel/CAPI settings and historical insights.
- Pixel: `MetaPixel.tsx` reads public site config (pixel ID from StoreSetting `meta`, no secret) and initializes browser tracking only when a valid pixel ID exists. Events: `PageView` initial + SPA route changes, `ViewContent` on product page, `AddToCart`, `InitiateCheckout`, and `Purchase` on order confirmation with the same `purchase_<orderId>` event ID used by CAPI for browser/server deduplication. A queued event buffer holds events until initialization.
- Attribution: client stores UTMs (`source/medium/campaign/content/term`), `fbclid`, `_fbp`, `_fbc`, first landing page, and referrer in local storage, updating UTMs on a new touch; a new `fbclid` generates a fresh `fbc` timestamped click id; orders persist the payload server-side. `normalizeAttribution` limits field lengths and rejects non-string values. Only non-secret own-site attribution is stored.
- Security: URL query token parameters are redacted from Meta error summaries. CAPI and OAuth tokens are never logged or returned. Routes require `meta.view`/`meta.manage` and mutations verify same origin, are audit logged, and (where applicable) use idempotency keys.

## Permissions

Added `finance.view`, `finance.expenses`, `finance.capital`, `finance.export`, `finance.manage`, `meta.view`, `meta.manage`.
- `OWNER`: all permissions.
- `MANAGER`: all finance and Meta permissions.
- `CONTENT_EDITOR`, `ORDER_STAFF`, and unknown roles: none of these permissions.
Every finance/Meta/refund route enforces server-side permission checks; mutations verify origin and write audit logs. Refund creation also requires `finance.manage`; payment settings require `finance.manage`; expense/capital/ads require their matching mutation permissions; export requires `finance.export`; Meta view/management require `meta.view`/`meta.manage`.

## Non-goals and limitations

- No campaign management writes (`ads_management` is never requested).
- No multi-currency FX conversion; non-EGP Meta/manual data stays in its currency and is excluded from EGP finance totals (Meta currencies are flagged).
- No recurring automatic expense generation, supplier invoice matching, or double-entry ledger.
- Historical full reversal/status changes restate prior-period P&L and tracked metrics because recognition is status-based.
- Partial refunds are not allocated to individual campaigns/orders for tracked revenue; only P&L partial refunds and refunds due are modeled.
- Company-level refunds are only recordable for `PAID`/`REFUNDED` orders; restock is optional only for a full remaining refund and uses idempotent `REFUND_RESTOCK` inventory movement (skipped if already restocked or order cancelled).
- Meta sync has a 100-page-per-request ceiling (`metaGraphPaged` default), no unique-reach deduplication, and no Meta data retention pruning.
- `availableAccounts` is a JSON snapshot refreshed on OAuth/account selection; account selection fallback refetches when absent.
- Live Meta OAuth/sync/CAPI verification requires Meta Developer app credentials, a configured redirect URI, a real ad account/pixel, and environment keys; without them UI shows missing-config status and tests use mocks.
- Existing catalog had zero active stock and zero product/size costs at implementation time; real financial reports require entering costs, stock, expenses, and capital records.
