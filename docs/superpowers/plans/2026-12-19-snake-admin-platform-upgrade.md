# SNAKE Admin Upgrade + Admin PWA — Audit and Phased Implementation Plan

Date: 2026-12-19  
Repo: `snake-store` (Next.js 15 App Router, React 19, Prisma 6, PostgreSQL/Neon, Vercel)  
Status: Audit complete. No application code changed. Implementation waits for approval.

This spec covers several independent subsystems (auth/security, orders, inventory, CMS, commerce operations, notifications/PWA). This document is the audit and master roadmap. Before each phase starts, create a phase-specific task plan with bite-sized TDD steps in `docs/superpowers/plans/`.

---

## 1. Existing Features Inventory

### 1.1 Stack and architecture (as found)

- Next.js 15.5 App Router, React 19, TypeScript, Prisma 6.19, PostgreSQL (`DATABASE_URL`), deployed on Vercel.
- Server components read Prisma directly; client components mutate through `/api/admin/*` route handlers.
- Single admin screen at `src/app/admin/page.tsx` renders `AdminLogin` when unauthenticated, otherwise server-loads data and renders `AdminPanel` tabs.
- `src/app/admin/page.tsx` loads up to 1,000 orders, all products, and up to 1,000 newsletter subscribers on every page load and passes them to the client.
- No `middleware.ts`, no `AdminUser` table, no sessions table, no migrations directory, no test framework beyond Playwright/tsx scripts in `tools/`.

### 1.2 Feature classification matrix

Legend: **AI** = Already Implemented; **PI** = Partially Implemented; **M** = Missing; **NR** = Needs Refactoring.

#### Phase 1 — Admin Dashboard UI/UX

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Consistent admin layout with main content, top bar, collapsible sidebar | **NR** | `AdminPanel.tsx` is one page with 5 horizontal tabs; no sidebar, no nested routes. |
| Global search | **M** | No global search. Per-tab search exists for orders, products, customers, newsletter only. |
| Notifications center | **M** | Only a transient toast (`note`) after local actions. |
| Admin profile/account settings | **M** | Only a shared password login and logout. |
| Breadcrumbs | **M** | None. |
| Responsive layout | **PI** | Existing CSS has responsive rules for current admin tables/cards, but mobile UX is largely shrink-to-fit; no mobile-first workflows. |
| SNAKE visual identity | **PI** | Existing admin uses light monochrome styling in `src/app/store.css`; needs the structured charcoal/bone/grey/moss system. |

#### Phase 2 — Dashboard Overview

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Real DB-backed metrics | **PI** | `AdminOverview.tsx` computes totals client-side from data loaded in `admin/page.tsx`. |
| Total orders / active orders | **AI** | `orderStats()` in `admin-crm.ts`. |
| Total revenue, paid revenue, outstanding, AOV | **NR** | `totalRevenue` includes all non-cancelled orders including unpaid/pending orders; spec requires clear separation of confirmed/collected/pending revenue. |
| Pending/confirmed/processing/shipped/delivered/cancelled counts | **PI** | Only active vs cancelled and pending-payment counts. No per-status cards. |
| Conversion rate | **M** | No analytics/event data exists. Must not fabricate; show "unavailable" until real visitor/order tracking exists. |
| Recent orders | **AI** | Last 6 orders, but rows are not links to a detail page. |
| Sales overview (daily/weekly/monthly, trends, date filters) | **M** | No date filtering or time series. |
| Top selling products | **AI** | Top 5 by qty from loaded orders, excluding cancelled. Revenue still includes unpaid orders. |
| Inventory alerts | **PI** | Fixed threshold `stock <= 3`, top 8 rows; no config, no out-of-stock/discrepancy/unavailable-size grouping. |
| Attention Required section | **M** | No dedicated section for pending payment verification, delayed orders, failed notifications, fulfillment problems. |

#### Phase 3 — Order Management

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Orders table | **PI** | `AdminOrders.tsx` shows order, date, customer, items, total, payment status, status, actions. Payment method is always InstaPay and not shown distinctly; no fulfillment status. |
| Filters: status, payment status | **AI** | Supported. |
| Filters: payment method, date range, customer, order number, product, fulfillment status | **M** | No dedicated filters for these; free-text query covers some fields only. |
| Search | **AI** | Free-text search over number/customer/phone/etc. |
| Sorting | **AI** | Newest, oldest, total desc/asc. |
| Pagination | **M** | All loaded orders (max 1,000) shown in one table. |
| Bulk selection and bulk updates | **M** | None. |
| CSV export | **AI** | Client-side export of filtered orders. |
| Full lifecycle statuses (10 states) | **M / NR** | Only `AWAITING_PAYMENT`, `PLACED`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED` in `admin-labels.ts` and `/api/admin/orders`. |
| Status history, previous/new, timestamp, admin, timeline entry | **M** | PATCH endpoint only updates `status`/`paymentStatus`; no history. |
| Status transition rules and override with reason | **M** | Any allowed status can be set to any other status arbitrarily. |
| Customer notification on status change | **M** | No channel or template system. |
| Dedicated order details page | **M** | Order detail is a modal inside the orders table; no routed order page. |
| Customer info, products, financial info in details | **AI** | Modal shows customer, items, subtotal, shipping, total, payment reference. |
| Order source and last updated in details | **M / PI** | `updatedAt` exists in DB/data but order source does not exist and last update is not surfaced as a lifecycle field. |
| Admin actions: confirm, update status, cancel, mark shipped/delivered | **PI** | Only status dropdown, payment Paid/Unpaid buttons, and delete order. No explicit cancel/refund flow. |
| Tracking number, shipping fields, shipping management | **M** | No shipping provider/tracking/dispatch/ETA/delivery notes fields. |
| Internal notes separate from customer tracking | **M** | `Order.notes` is only customer checkout note; no admin internal notes. |
| Print invoice / packing slip | **M** | None. |
| Cancellation/refund with inventory and accounting handling | **M / NR** | PATCH cancellation does not restore stock. DELETE order restores stock then hard-deletes the order, erasing history. Refunds are only a payment status string. |
| Order timeline | **M** | No event table/UI. |

#### Phase 3.5 — Public Order Tracking

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Track with order number + verification | **AI** | `TrackOrderForm.tsx` + `GET /api/orders/track?id=&phone=`. |
| Show order number, status, date, products, city, total | **AI** | Returned by tracking API and displayed. |
| Visual progress indicator | **AI / PI** | 4-step progress (`تم الاستلام → تم التأكيد → تم الشحن → تم التوصيل`) for 6 legacy statuses. |
| Cancelled presentation | **PI** | Existing component handles cancelled message, but new statuses/returned/refunded not supported. |
| Timeline, ETA, tracking number, shipping info, last update, stage messages | **M** | Not in schema or API/UI. |
| Secure lookup + rate limiting | **NR** | Lookup uses order number/ID + phone with no rate limit. Direct route `/order/[id]` exposes full order/PII to anyone with the cuid URL. |
| Do not expose sensitive data via predictable IDs | **NR** | Order IDs are cuid (not sequential), but `/order/[id]` is unprotected and shows phone/address/payment details; needs access control or signed token. |

#### Phase 4 — Payment Management

| Requested capability | Status | Evidence / gap |
|---|---|---|
| InstaPay manual verification flow | **PI** | New orders start `AWAITING_PAYMENT`/`UNPAID`; admin can mark `PAID` which auto-confirms only `AWAITING_PAYMENT`/`PLACED`. Correctly does not treat clicking the link as paid. |
| States: Awaiting Payment / Submitted / Under Verification / Verified / Rejected / Refunded | **NR / M** | Existing statuses are only `UNPAID`, `PAID`, `FAILED`, `REFUNDED`; no submission/verification/rejection workflow or timestamps/admin. |
| Payment proof upload and secure inspection | **M** | No upload/storage or proof model. |
| COD workflow | **M / N/A** | Storefront enforces InstaPay-only in `createOrder` and `instapayEnabled()`. Schema default `paymentMethod = "COD"` and label maps mention COD/CARD/WALLET/PAYPAL as dead code. Preserve InstaPay-only behavior unless owner explicitly enables other methods; remove misleading dead states or make configurable. |
| Verify actor/date and audit trail | **M** | No admin identity/session or payment history. |

#### Phase 5 — Product Management

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Products list | **PI** | `AdminProducts.tsx` lists cards with image, title, badges, price, stock editor, active/hot toggles; filters active/hidden/all; CSV export. No product table with SKU/collection/stock/status/last updated. |
| Create product | **AI** | `AdminProductCreate.tsx` + `POST /api/admin/products`; slug generation, unique slug handling, sizes, images, variants, active/hot. No draft/preview/scheduled upload. |
| Edit product fields | **AI / PI** | `AdminProductCard.tsx` + `PATCH /api/admin/products` edits name, Arabic name, type, code, size label, sub, blurb, care, badge, price, variants, images, sizes, active, hot. |
| Compare-at price | **M** | No field. |
| Upload multiple images | **M** | Only URL/path text area; images must already exist in `/img/` or direct URL. No file upload. |
| Reorder images / set thumbnail | **PI / M** | Order of text lines determines order and first image is thumbnail; no drag/reorder UI or explicit thumbnail control. |
| Variants: size, unique SKU, individual stock, availability, price override, image | **PI / NR** | Sizes have stock rows (`SizeStock`), but no SKU, no price override, no image per size/color. Colors are a JSON hex array; images and colors are coupled by array index in `orders.ts`/gallery, which is fragile. |
| Custom variant options | **M** | Fixed sizes + color hex list only. |
| Collections / assign collections | **M** | No collection model. |
| Visibility: draft/active/archived/scheduled | **PI** | Only boolean `active` (plus delete/archive-if-ordered). No draft status, archived status separate from hidden, or scheduling. |
| Preview before publishing | **M** | None. |
| Avoid duplicate product records | **AI / PI** | Create checks slug/id uniqueness and returns 409; no duplicate SKU check (no SKU field). |
| Product detail fields | **PI** | Existing `blurb`, `care`, `sub`; no structured details. |
| Product search/filter | **M** | Only active/hidden/all; no search or stock/collection filter. |

#### Phase 6 — Inventory Management

| Requested capability | Status | Evidence / gap |
|---|---|---|
| View stock by product and size | **AI** | Product cards edit sizes/stock; overview low-stock list. |
| Stock by color/variant | **M** | Stock is per product+size only; order color does not split stock. |
| Stock adjustment API | **PI** | `PATCH /api/admin/stock` exists and validates auth/stock range but is unused by the frontend; product PATCH also sets stock directly. |
| Prevent overselling / server validation | **AI / PI** | `createOrder` validates active product, size, stock, and uses conditional `updateMany(stock >= qty)` inside a Prisma transaction; good foundation. Official stock deduction happens only on active product/size. |
| Transactional inventory changes | **AI** | Order creation and delete use `prisma.$transaction`. |
| Stock movement history (previous/new, delta, reason, admin, timestamp) | **M** | No ledger table; overwriting stock loses history. |
| Low-stock threshold configuration | **M** | Hardcoded `<= 3` in overview. |
| Out-of-stock alerts / unavailable sizes / discrepancies | **PI / M** | Overview lists <=3 including 0; no configurable alerts, discrepancy detection, or notifications. |
| Restore stock on eligible cancellation | **M** | Only DELETE order restores stock; status change to `CANCELLED` does not. |
| Avoid duplicate stock restoration | **M / NR** | Delete is one-time because order is removed, but deleting a cancelled order after adding cancellation restore would double-restore unless an idempotent ledger/flag is added. |
| Returns/restock decision | **M** | No returns flow. |
| Inventory adjustment history UI | **M** | None. |

#### Phase 7 — Website CMS

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Editable homepage content | **M** | Storefront is hardcoded React components (`Home.tsx`, `layout.tsx`, page components); only products/newsletter are dynamic. |
| Hero editor / desktop+mobile assets / CTA / overlay / alignment | **M** | Hero is hardcoded in `src/components/Home.tsx`. |
| Homepage section builder (controlled templates, reorder, hide, preview, draft/publish) | **M** | None. |
| Navigation manager (header/footer links, reorder, visibility, validation) | **M** | Navigation likely hardcoded in `StoreHeader`/footer components. |
| Content pages (About, Contact, Shipping, Returns, Privacy, Terms, FAQ) with SEO and draft/publish | **PI / M** | Static routes exist for about/policies/size-guide; content is hardcoded, not database-backed. |
| Lookbook manager | **M** | No lookbook model/UI; may be hardcoded or absent. |
| Drops manager and current drop | **M** | No drop model; marketing copy is hardcoded DROP 01. |
| Collections manager | **M** | No collection model. |
| Media library (upload, folders, replace, delete-safe, dimensions/size, copy refs) | **M** | No upload API, storage adapter, or media model. |
| Draft/published content and preview | **M** | None. |
| Public rendering from published CMS data with fallback if CMS fails | **M** | All marketing content is static code. Note: making the public site DB-dependent must preserve fallback behavior and performance. |
| Revision history | **M** | None. |

#### Phase 8 — Customer Management

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Customer list with name, phone, email | **AI** | `AdminCustomers.tsx` derives customers from orders in `admin-crm.ts` (`buildCustomers`). |
| Total orders, total spending, last order | **AI / PI** | Computed client-side from loaded orders; `totalSpent` excludes cancelled orders; paid total also computed. |
| Customer since | **M** | Not shown, though earliest order date could derive it. |
| Customer details page with contact, addresses, order history, spending, AOV, cancelled orders, internal notes | **M** | Clicking a customer only filters the orders tab. No customer detail page, addresses, notes, or per-customer aggregates route. |
| Search/filter customers | **AI / PI** | Text search; no sort/filter/pagination. |
| Avoid unnecessary customer accounts for guest checkout | **AI** | Checkout is guest-only; good. |
| Do not expose customer data to unauthorized users | **AI / PI** | Admin page/API are cookie-protected, but no RBAC/audit/rate limiting and up to 1,000 full orders are serialized into admin HTML. |
| Customer persistence/notes | **M** | No `Customer` model; derived view loses notes/address history and will not scale. |

#### Phase 9 — Discounts & Promotions

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Percentage / fixed amount discounts | **M** | No discount schema/API/UI. |
| Coupon codes, min order, max discount, usage limits, per-customer limits, start/end dates, active/inactive | **M** | Missing. |
| Product/collection targeting | **M** | Collections missing; no discount targeting. |
| Server-side eligibility validation and client tamper prevention | **M** | Checkout/order creation has no discount concept; will need server validation in `createOrder`. |

#### Phase 10 — Real-time Notifications

| Requested capability | Status | Evidence / gap |
|---|---|---|
| In-dashboard instant notification, sound, pending counter, shortcut | **M** | Only local toast after admin actions; no polling/SSE/WebSocket. |
| Event notifications: new order, payment submitted/verification, low/out of stock, cancelled, new customer, processing failure, inventory issue | **M** | No notification model/events; order create only writes DB. |
| Channels: dashboard, browser push, Telegram, Email, WhatsApp | **M** | None implemented; no VAPID, no bot/email/WA credentials, no notification tables. |
| Notification center: read/unread, mark all, history, categories, timestamps, related resources | **M** | None. |
| Avoid duplicate notifications on retry | **M** | Requires idempotency/dedupe key design. |

#### Phase 11 — Customer Communication

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Order message templates (confirmation, processing, shipped, out for delivery, delivered, cancelled, payment verified/rejected) | **M** | None; no outbound messaging infrastructure. |
| Editable templates preserving required order data | **M** | None. |
| Send only through configured/functioning channels; separate customer-visible vs internal | **M** | None. |

#### Phase 12 — Analytics & Reports

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Overview KPI values | **PI / NR** | Basic order/revenue/pending/AOV/top-products/low-stock computed in client from max 1,000 orders. Revenue definition mixes unpaid invoices into total sales. |
| Sales analytics: gross/net revenue, orders, AOV, by date/product/collection/payment method | **M** | No date-filtered reports; no collections; no net/paid separation; no server aggregation. |
| Product analytics: best/lowest sellers, sales by size, turnover, out-of-stock frequency | **PI / M** | Only top 5 sellers by qty/revenue. No size analytics, turnover, or stockout history. |
| Order analytics: status counts, cancellation/return rate, fulfillment time, pending age | **M** | No fulfillment/event history to compute times/rates. |
| Customer analytics: new/returning, repeat rate, CLTV | **M** | Only basic customer counts/TCP from derived orders. |
| CSV report exports | **PI** | Orders, products, customers, newsletter CSV exports exist client-side; no analytics report exports. |
| Never count unpaid orders as collected revenue | **NR** | Current `orderStats.totalRevenue` includes unpaid active orders; must redefine labels and computations. |

#### Phase 13 — Admin Security & Activity Logs

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Secure admin login | **PI** | `POST /api/admin/login` checks single `ADMIN_PASSWORD` env with timingSafeEqual and sets HttpOnly cookie. No rate limiting, lockout, or per-user credentials. |
| Protected admin routes / server-side authorization | **AI / PI** | `/admin` page and admin APIs check `isAdmin()` cookie; every API repeats the check. No middleware/RBAC helper. |
| Session expiration, revocation, secure logout | **NR** | Cookie token is deterministic `sha256(password::snake::admin)` and valid for 8h in browser; server accepts it indefinitely if replayed. Logout clears cookie only; no session table/revocation. |
| Password reset | **M / N/A** | Not supported; spec says "where supported." Single env password has no reset flow. |
| Roles/permissions (Owner, Manager, Content Editor, Order Staff) | **M** | Single shared admin role. |
| Backend-enforced permissions | **M** | None. |
| Activity logs for order/product/inventory/content/price/discount/login/permissions | **M** | No audit log table; status changes are not recorded. |
| Protect logs from unauthorized modification | **M** | No logs exist; will need append-only API/DB policy. |
| CSRF protection where applicable | **PI** | Cookie is SameSite=Lax; APIs are same-origin JSON; no CSRF tokens. Need explicit check/origin validation for mutations. |
| Secrets not exposed in frontend | **AI** | InstaPay env config is server-read; no admin password in client. Ensure new notification/media credentials stay server-only. |

#### Phase 14 — Store Settings

| Requested capability | Status | Evidence / gap |
|---|---|---|
| General settings (store name, logo, contact, support email, currency, timezone, shipping fee) | **M** | Hardcoded/env/static (`money.ts`, `instapay.ts`, layout copy). |
| Checkout settings (enable/disable COD, InstaPay, required fields, shipping info, validation) | **PI / M** | InstaPay enabled via `instapayEnabled()` env; COD disabled hard-coded. No settings UI/DB. |
| Order settings (number config, default status, inventory reservation, cancellation rules) | **M** | Hardcoded in `orders.ts`. |
| Notification settings (channels, sound, preferences, Telegram/Email config status) | **M** | None. |
| Website settings (announcement bar, maintenance mode, SEO defaults, social links) | **M** | Hardcoded/static metadata. |
| Secure secret storage (no API keys/tokens in frontend) | **PI** | Current secrets are env-only; new settings must keep secrets server-side (env/encrypted secret store), never in public CMS JSON. |

#### PWA / Mobile Admin specification

| Requested capability | Status | Evidence / gap |
|---|---|---|
| Installable PWA, manifest, app icon, standalone, HTTPS | **M** | `public/` contains only `img/` and `models/`; no manifest, icons, or service worker. Vercel HTTPS already available. |
| Service worker / offline fallback | **M** | None. |
| Real Web Push (VAPID), event types, click-to-open order, dedupe, preferences, subscription revocation | **M** | No push subscriptions, VAPID configuration, web-push dependency, or SW push handler. |
| Mobile admin screens: dashboard, orders, order details, status editor, timeline, payment verification, inventory, products, customers, notifications, CMS editors, drops, collections, settings | **M** | Only desktop-oriented tabbed `AdminPanel` exists; no mobile-first screens/routes. |
| Quick order actions from notification/details | **PI / M** | Some actions exist in desktop modal, but no routed details page, no push deep link, no mobile quick-action screen. |
| Mobile CMS editing with preview/publish | **M** | CMS does not exist. |
| Mobile security (session revocation, RBAC, audit, rate limit, CSRF, safe uploads) | **M / PI** | Same gaps as Phase 13; upload safety also missing. |
| Shared backend/APIs/auth/business logic | **AI / PI** | Admin UI already uses `/api/admin/*` and shared Prisma; new PWA must reuse service layer, not duplicate logic. |

### 1.3 Existing data snapshot (read-only audit)

Read from the configured database at audit time:

- Products: **8** total, **3** active.
- SizeStock rows: **29**.
- Orders: **1** (`status = PLACED`, `paymentStatus = UNPAID`).
- OrderItems: **1**.
- Newsletter subscribers: **8**.
- No admin/user/session/audit/notification/media/CMS/discount/inventory-history tables.

> Treat this as a temporary snapshot. The database is shared with the live storefront and may change during planning.

### 1.4 Existing API surface

- `POST/DELETE /api/admin/login` — password login/logout.
- `PATCH/DELETE /api/admin/orders` — status/payment update; delete order + restore stock.
- `POST/PATCH/DELETE /api/admin/products` — create/edit/delete products and size stock.
- `PATCH /api/admin/stock` — stock update endpoint (not used by current UI).
- `POST /api/orders` — public InstaPay-only order creation with transactional stock decrement.
- `GET /api/orders/track` — public tracking by order id/number + phone.
- `POST /api/newsletter` — public newsletter signup with honeypot.
- Public pages: `/`, `/shop`, `/product/[slug]`, `/cart`, `/checkout`, `/order/[id]`, `/track-order`, static content pages, `/admin`.

### 1.5 Existing verification tooling

- `tools/e2e.ts`, `tools/home-test.ts`, `tools/store-test.ts`, `tools/smoke.ts`, `tools/admin-test.ts`, `tools/lab-test.ts` run Playwright/tsx flows against a running app/configured DB.
- No unit test runner configured (`vitest`/`jest` absent), no test database branch/env documented, and no migration-based test setup. Tests currently depend on live/shared data and product assumptions.

---

## 2. Current Database Schema Assessment

`prisma/schema.prisma` currently has 4 models, all with string status fields and no relations/indexes for operations:

### `Product`
- Fields: `id`, `slug` (unique), `name`, `nameAr`, `type`, `code`, `sizeLabel`, `sub`, `blurb`, `price`, `color`, `accent`, `badge`, `hot`, `care`, `images` (JSON string), `frames` (JSON string), `variants` (JSON string hex list), `active`, `createdAt`.
- Gaps: no `updatedAt`, `status`/draft/archive/scheduled, `compareAtPrice`, `sku`, collection/drop links, media/image relations, structured details, low-stock threshold. JSON arrays have no referential integrity or per-color image/variant mapping.

### `SizeStock`
- Fields: `id`, `productId`, `size`, `stock`, unique `(productId, size)`, cascade delete with product.
- Good: unique stock row and atomic conditional decrement path exists in `createOrder`.
- Gaps: stock only per product+size, not per color/combined variant; no SKU/price override/image; no movement history; cascade delete can silently remove stock if product is deleted outside order guard.

### `Order`
- Fields: `id` (cuid), `number` (unique), `status`, `paymentMethod` (default `"COD"` despite InstaPay-only app), `paymentStatus`, `paymentRef`, `subtotal`, `shipping`, `total`, `customerName`, `phone`, `email`, `city`, `address`, `notes`, `createdAt`, `updatedAt`, items relation.
- Gaps: no fulfillment status, order source, shipping provider/tracking/ETA/dispatch/delivery notes, cancellation/refund fields, payment verification timestamps/actors, discount fields, timeline/notes; statuses are unconstrained strings.

### `OrderItem`
- Snapshot fields: `orderId`, `productId`, `name`, `size`, `color`, `price`, `qty`, `image`; order-on-delete cascade; product relation restrict.
- Good: snapshot of name/price/size/color protects history from product edits.
- Gaps: no SKU snapshot, no variant reference, no product collection/discount attribution.

### `Newsletter`
- `id`, unique `email`, `createdAt`.
- Basic only; no status/unsubscribe metadata (not central to this upgrade).

### Structural/migration gaps
- No `prisma/migrations/` directory. Workflow uses `prisma db push` (`db:push`, `setup` scripts), which is unsafe for production evolution and gives no migration history/rollback.
- No indexes declared beyond unique constraints; order queries/filtering/pagination would lack supporting indexes.
- No audit/timeline tables; no soft delete.
- Prisma datasource has only `DATABASE_URL`; Neon pooled connections + migrations may need `directUrl` (`DIRECT_URL`) for safe `prisma migrate deploy`.

---

## 3. Existing Order Workflow Assessment

### Current flow
1. Customer adds product/color/size to localStorage cart (`src/lib/cart-client.ts`).
2. Checkout `CheckoutForm.tsx` collects name, phone (Egypt 11-digit), optional email, governorate/city, optional notes, detailed address, honeypot.
3. `POST /api/orders` → `createOrder()` in `src/lib/orders.ts`:
   - Validates InstaPay config is enabled via env; rejects other payment methods.
   - Loads active products + sizes.
   - Validates price > 0, size exists, stock >= qty.
   - Snapshot item name/size/color/price/image (color→image by index in `variants`/`images`).
   - Computes subtotal, shipping (`shippingFor(city, subtotal)`), total.
   - In a Prisma transaction, decrements `SizeStock` with `where stock >= qty` (sets count !== 1 error), then creates Order `AWAITING_PAYMENT` / `UNPAID` / `INSTAPAY` + items.
4. Public order page `/order/[id]` (cuid) shows order details/payment instructions; tracking form queries `/api/orders/track`.
5. Admin updates order status/payment in `PATCH /api/admin/orders`; marking payment `PAID` auto-confirms `AWAITING_PAYMENT`/`PLACED` orders. Delete order restores stock and hard-deletes order.
6. No server-side address/customer persistence beyond order; no notifications; no payment proof; no cancellation restoration.

### Strengths
- Server-side validation and transactional stock decrement already prevent overselling for active product+size.
- Manual InstaPay verification principle is already respected (link click does not mark paid).
- Guest checkout avoids unwanted customer accounts.
- Order items snapshot product/price data.

### Gaps to fix
- Add proper state machines for order/payment/fulfillment, transition rules, override reason.
- Record every change in an order timeline with actor/timestamp/visibility.
- Make inventory adjustments ledger-driven and idempotent; restore stock once on eligible cancellation; no hard delete of orders that are part of accounting history (use cancel/archive).
- Add payment submission/proof and verification states.
- Add shipping fields and customer-facing secure tracking with rate limiting.
- Fix revenue definition and add server-side filtering/pagination/aggregation.
- Align schema default payment method/dead COD labels with actual InstaPay-only storefront (or support configurable methods only after explicit owner decision).
- Add notifications/templates and delivery logging.

---

## 4. Current CMS / Website Content Assessment

- Public marketing content is rendered from hardcoded TSX/data in `src/app/**` and `src/components/**` (hero, headings, descriptions, CTAs, sections, about/policies static pages, layout metadata/OG images, footer/header links). There is no CMS table, API, draft/publish flow, or admin editor.
- Products, size stock, orders, newsletter are database-backed; the storefront renders products dynamically from Prisma (`Home`, `ShopList`, product pages).
- No media upload/storage; product images are URL/path strings under `/img/` (or external URLs). On Vercel the application filesystem is not persistent, so uploads require an object storage adapter and media metadata table.
- No lookbook, drops, collections, navigation manager, or store settings model.
- Existing static content pages include about/policies/size-guide, but legal copy must stay accurate and must not be invented during CMS migration.
- Public rendering must continue working if the CMS query fails: plan a published-content read model with hardcoded fallback defaults and cache/revalidate on publish.

---

## 5. Missing Features List (prioritized by operational impact)

### P0 — Safety/Foundation blockers
- Isolated non-production database branch + seed/snapshot/backup workflow; migration history (`prisma migrate`) replacing `db push`; CI typecheck/build/test.
- Real admin identity/session management with server-enforced roles/permissions, session expiration/revocation, login rate limiting, CSRF/origin validation, audit logs.
- Scalable admin server layer (server queries/pagination/aggregation instead of loading 1,000 orders/products/subscribers into one HTML payload).
- Fix revenue definitions (confirmed/collected/pending/cancelled) before displaying KPIs.

### P1 — Core daily operations
- Routed admin layout/sidebar/topbar/breadcrumbs/responsive mobile-first navigation.
- Full order detail page with timeline, status state machine, shipping fields, internal notes, cancellation/refund/restock flow, print invoice/packing slip.
- Expanded order table: filters (date/product/customer/order/method/fulfillment), server pagination, bulk actions, CSV, secure lookup/tracking.
- Product management complete fields: status/draft/archived/scheduled, compare-at price, SKU, image upload/reorder/thumbnail, product images/gallery, preview, collection assignment; file upload storage.
- Inventory ledger + adjustment reasons + low-stock thresholds + idempotent restock + alerts.
- Payment verification workflow with proof submission/inspection (InstaPay-first; do not enable COD without owner confirmation).
- Customer persistence/notes/detail page and customer analytics.
- Store settings foundation (InstaPay/store/checkout/order defaults, notification settings statuses).

### P2 — Growth/content
- Structured CMS: homepage sections, hero editor, draft/publish/preview/revision, navigation manager, content pages (with legal copy preserved), lookbook, drops, collections, media library.
- Discounts/coupons with server-side eligibility and checkout/order application.
- Analytics/reports with date filters, confirmed vs pending revenue, product/customer/order analytics, CSV exports.
- Notification system: DB inbox, real-time delivery (SSE/polling fallback), browser Web Push, Telegram/Email/WhatsApp adapters only when configured, preferences, dedupe, delivery logs.
- Message templates and customer communication through configured channels.

### P3 — Mobile/PWA
- Manifest, icons, service worker/offline shell, install prompt, standalone admin layout.
- VAPID Web Push subscribe/unsubscribe API, push event handling/deep links to orders, preferences.
- Mobile-first admin screens and quick order actions built on shared service layer/APIs.
- Mobile CMS editing with preview/publish.

### Explicitly not included in current code (must be built, not assumed)
- Conversion rate analytics: only add when reliable visitor/session analytics exist; otherwise show unavailable rather than invented numbers.
- Live shipping carrier tracking API: not integrated; shipping updates remain manual with clear status fields.
- External notification channels until credentials/config are provided and deliverability is verified.

---

## 6. Technical Risks

| Risk | Impact | Mitigation |
|---|---|---|
| **Shared/production DB is the only DB configured; tests and admin scripts hit it** | Test or migration can alter live orders/catalog; data loss during schema changes | Create a Neon dev/staging branch and separate env before Phase 0; take a backup/snapshot; never run mutating tests against production; use transactions and dry runs; document backup/restore. |
| **No Prisma migration history (`db push`)** | Destructive/untracked schema drift; hard rollback | Baseline current schema with SQL migration reviewed against actual DB; switch to `prisma migrate deploy`; use direct connection URL for migration; review SQL before applying; deploy migrations before app code that depends on new columns. |
| **JSON-in-string product fields (`images`, `variants`, `frames`) and positional color↔image coupling** | Fragile gallery/cart/order data; impossible constraints; current production color/image order mismatch already causes incorrect visuals | Add normalized/related media & variant models incrementally; keep backward-compatible read/write adapters during migration; validate JSON with zod; backfill and verify against existing data; make color→image binding explicit. |
| **Shared size stock vs per-color variant stock** | Moving to per-variant stock can misallocate existing stock or make colors unavailable; risk to checkout | Phase C migration plan: preserve existing `SizeStock` as compatibility source during transition; create variant rows and require owner allocation or keep stock shared until explicit migration; dual-read/write and feature-flag enforcement; reconcile before switching order decrement. |
| **Order delete/restock and cancellation become double-restore** | Inventory inflation or loss | Stop hard-deleting orders in normal UI (cancel/archive instead); add inventory ledger with unique idempotency keys and `restockedAt`/movement reference; transactional state machine. |
| **Stateless deterministic password cookie** | Stolen cookie valid indefinitely; cannot revoke a device; no audit actor; single role | AdminUser/AdminSession with hashed random tokens, DB expiry/revocation, role permissions checked server-side, login rate limiting, logout revoke; migrate env owner login safely. |
| **Large unpaginated admin payload (1,000 orders/newsletter)** | Slow mobile dashboard, memory/latency, PII overexposure | Server-side pagination/filtering/aggregation APIs; select only needed fields; defer heavy analytics; add DB indexes. |
| **Revenue KPI mixes unpaid orders into total sales** | Owner makes wrong decisions; violates requirement not to count unpaid as collected | Define metrics once in shared server module: gross/collected/verified/outstanding/pending; display labels clearly; tests for each state. |
| **Payment scope conflict (InstaPay-only current requirement vs spec's COD section)** | Enabling COD could violate existing owner requirement; dead COD defaults confuse logic | Keep InstaPay-only default; make payment methods configurable/settings-ready but require explicit owner opt-in for COD; remove dead COD assumptions or guard them; never auto-verify InstaPay. |
| **Public order page/PII and tracking endpoint unauthenticated beyond phone** | Customer data exposure; brute-force lookup | Rate limit tracking/login/subscribe; use secure opaque lookup token or signed access link; mask PII in tracking API; review `/order/[id]` access (token/cookie/expiry); audit logging; never use predictable IDs. |
| **Vercel serverless + Web Push/real-time** | Long-lived WebSocket connections are unreliable on serverless; push may fail silently; iOS PWA needs install + user gesture + HTTPS | Use DB-backed notifications + SSE/polling fallback; service worker + `web-push` with VAPID; store subscriptions with revocation; event emission after transaction commit; dedupe keys; delivery logs/retries; real device E2E testing and permission prompts; do not claim delivery without confirmed test. |
| **File uploads on Vercel local filesystem** | Uploaded media lost on redeploy; large files/abuse | Object storage adapter (e.g., Vercel Blob/S3/Supabase Storage) + DB MediaAsset; server-side MIME/size/dimension validation, safe filenames, signed/controlled access where needed; image optimization; delete-reference checks. |
| **CMS could make public storefront dependent on DB/admin or degrade performance** | Storefront outage/slowness if CMS fails; visual regressions | Published snapshot read model + fallback constants; cache/revalidate tagged sections; validate controlled section schemas; preview via admin draft only; preserve existing art direction and responsive assets. |
| **No test DB/unit tests; existing tests assume live catalog (currently 3 active products, previously 4)** | False passes/failures, accidental data mutation | Phase 0 test harness: dedicated branch, deterministic fixtures/reset, integration/unit tests (Vitest recommendation) + Playwright E2E for critical flows, CI gate; update brittle catalog assumptions. |
| **Activity logs/RBAC added after features** | Hard to retrofit actor/permission checks; unauthorized data exposure | Build auth/RBAC/audit foundation in Phase A and require `requirePermission()` on every new server action; audit log append-only. |
| **External channel secrets (Telegram/WhatsApp/Email/VAPID)** | Secret exposure, spam/duplicate alerts | Server-only env/secret storage; never expose tokens in CMS JSON/client; config-status endpoint returns only configured/not configured; per-channel delivery logs and dedupe. |
| **CSP/current security headers** | New SW/manifest/upload/push endpoints may be blocked; CSP allows `unsafe-inline` scripts | Update headers deliberately for service worker/push; consider nonce/hash hardening; keep same-origin policies; verify no secrets in client bundles. |
| **Prisma/SQLite leftover (`prisma/dev.db`) vs PostgreSQL** | Confusion/tests accidentally using wrong DB | Remove or clearly ignore legacy dev.db; enforce env checks; document PostgreSQL-only local/dev branch. |
| **Migrations on Neon pooled connection** | Migration failure | Configure `directUrl`/`DIRECT_URL`, run `prisma migrate deploy` in CI/release step, verify migration status. |

---

## 7. Proposed Database Changes

All changes are additive/backward-compatible first, with backfills and compatibility adapters; run on an isolated branch and verify before production. Use `prisma migrate` from Phase 0 onward. Status values remain validated strings initially (less migration risk than Postgres enums, and compatible with existing data), with shared TypeScript constants/zod.

### 7.1 Identity, security, audit (Phase A)

- `AdminUser`
  - `id`, `email`/`username` unique, `name`, `passwordHash`, `role` (`OWNER | MANAGER | CONTENT_EDITOR | ORDER_STAFF`), `active`, `createdAt`, `updatedAt`, `lastLoginAt`.
- `AdminSession`
  - `id`, `tokenHash` unique, `userId`, `expiresAt`, `revokedAt?`, `createdAt`, `lastSeenAt`, `userAgent?`, `ipHash?`; index `(userId, revokedAt)` and `expiresAt`.
- `RateLimitBucket`
  - `key` unique, `windowStart`, `count`, `expiresAt` (for login, tracking, push subscribe if Redis/Upstash unavailable; alternatively pluggable rate-limit store later).
- `ActivityLog`
  - `id`, `adminId?`, `action`, `resourceType`, `resourceId?`, `summary`, `metadata Json?`, `createdAt`; append-only (no update/delete API), indexes `(resourceType, resourceId)`, `createdAt`.
- Optional `PasswordResetToken` only if email reset is later configured; not required for initial single-owner login.

Migration path: bootstrap first Owner from existing `ADMIN_PASSWORD` via a one-time setup script/hash (do not store plaintext), keep old cookie login temporary only for migration window if needed, then retire deterministic token.

### 7.2 Orders, payments, shipping, timeline (Phase B)

Extend `Order` (nullable/defaulted columns to preserve existing rows):
- `fulfillmentStatus String @default("UNFULFILLED")`
- `orderSource String @default("STOREFRONT")`
- `shippingProvider String?`, `trackingNumber String?`, `dispatchDate DateTime?`, `estimatedDelivery DateTime?`, `deliveryNotes String?`
- `paymentVerifiedAt DateTime?`, `paymentVerifiedBy String?` (FK nullable to AdminUser), `cancelledAt DateTime?`, `cancelReason String?`, `restockedAt DateTime?`
- `discountId String?`, `discountAmount Int @default(0)` (introduced with Phase F, nullable compatible)
- Indexes: `createdAt`, `status`, `paymentStatus`, `fulfillmentStatus`, `phone`, `customerId?`.

New models:
- `OrderEvent` (timeline)
  - `id`, `orderId`, `type`, `fromStatus?`, `toStatus?`, `previousValue?`, `newValue?`, `note?`, `visibility` (`CUSTOMER | INTERNAL`), `actorType` (`ADMIN | SYSTEM | CUSTOMER`), `adminId?`, `createdAt`; index `(orderId, createdAt)`.
  - Records status/payment/fulfillment/shipping changes with actor/time/previous/new.
- `OrderNote` (internal admin notes; separate from customer-visible events)
  - `id`, `orderId`, `adminId`, `body`, `createdAt`, `updatedAt`.
- `PaymentSubmission`
  - `id`, `orderId`, `method`, `reference?`, `amount`, `proofMediaId?`/`proofUrl?`, `status` (`AWAITING_PAYMENT | PAYMENT_SUBMITTED | UNDER_VERIFICATION | VERIFIED | REJECTED | REFUNDED`), `submittedAt`, `verifiedAt?`, `verifiedBy?`, `rejectionReason?`, `createdAt`.
  - Payment links/clicks never create `VERIFIED`; only explicit verification action does.
- `Order.status` keeps existing values as legacy and adds processing/ready/out-for-delivery/returned/refunded via shared constants/zod; migrate labels/UI. No destructive enum change.

Redefine metrics in server service (not necessarily schema): collected = paid active orders, pending = unpaid/verification, cancelled separate, gross/net clearly labeled.

### 7.3 Products, media, collections, inventory (Phase C; media core needed here)

Extend `Product`:
- `status String @default("ACTIVE")` (`DRAFT | ACTIVE | ARCHIVED | SCHEDULED`) with `active` kept in sync for current storefront reads during migration; `publishedAt?`, `scheduledFor?`, `updatedAt @updatedAt`, `compareAtPrice Int?`, `sku String?` (unique nullable), `lowStockThreshold Int?` (or store default), optional `details Json?`.
- Keep existing JSON fields temporarily for backward compatibility; new writes maintain them from normalized models until storefront migration completes.

New models:
- `MediaAsset`
  - `id`, `storageKey`/`url`, `filename`, `mimeType`, `width?`, `height?`, `sizeBytes?`, `folder?`, `alt?`, `createdBy?`, `createdAt`; indexes `folder`, `createdAt`.
  - Storage adapter interface (`src/server/media.ts`) with server-side validation; no writes to local `public/` on Vercel.
- `ProductImage`
  - `id`, `productId`, `mediaId`, `colorHex?`, `alt?`, `position`, `isPrimary`; backfill existing image URLs/media references; index `(productId, position)`.
- `ProductVariant` (future-proof variant matrix)
  - `id`, `productId`, `colorHex?`, `colorName?`, `size`, `sku` unique (nullable during backfill), `stock Int @default(0)`, `priceOverride Int?`, `imageMediaId?`, `active`, `position`; unique `(productId, colorHex, size)`.
  - Migration gate: existing `SizeStock` is product+size shared across colors. Do **not** blindly duplicate stock across colors. Stage migration: create variant rows for primary color with legacy stock, explicitly review/allocate stock for other colors, keep `SizeStock` as compatibility source and dual-run checks before switching `createOrder` to variant-level stock. This decision must be confirmed before enforcement.
- `InventoryMovement`
  - `id`, `productId`, `variantId?`, `size?`, `color?`, `delta`, `previousQty`, `newQty`, `reason` (`OPENING_BALANCE | MANUAL_CORRECTION | ORDER_CREATED | ORDER_CANCELLED | ORDER_REFUNDED | RETURN_RESTOCK | IMPORT | RESERVATION_RELEASE`), `referenceType?`, `referenceId?`, `note?`, `adminId?`, `idempotencyKey String? @unique`, `createdAt`; index `(productId, createdAt)`.
  - Every stock change goes through service transaction writing movement; cancellation restore uses unique idempotency key like `order-cancel:<orderId>`.
- `Collection` + `CollectionProduct` (can create schema in C/F; UI in E):
  - `Collection`: `id`, `slug` unique, `name`, `description?`, `coverMediaId?`, `active`, `position`, `createdAt`, `updatedAt`.
  - `CollectionProduct`: composite unique `(collectionId, productId)`, `position`.
- `Discount` and joins can wait until Phase F (below).

Event/inventory integration: order creation writes `ORDER_CREATED` movements; eligible cancellation writes `ORDER_CANCELLED` once; returns require explicit restock decision movement.

### 7.4 CMS, settings, brand management (Phases D/E)

- `StoreSetting` (singleton/key-value)
  - `key String @id`, `group`, `value Json`, `updatedAt`, `updatedBy?`; or singleton `id = "default"` JSON. Validate each key with zod; keep secrets out of CMS tables (status flags only).
  - Covers general, checkout/order defaults, notification preferences/config status, website flags (announcement/maintenance), SEO/social. Payment enable flags default InstaPay only.
- `HomepageSection`
  - `id`, `key`/`type` (`HERO`, `IMAGE_TEXT`, `FULL_WIDTH_IMAGE`, `FEATURED_PRODUCTS`, `PRODUCT_GRID`, `FEATURED_COLLECTION`, `EDITORIAL_BANNER`, `LOOKBOOK_PREVIEW`, `TEXT_BLOCK`, `MARQUEE`, `NEWSLETTER`, `BRAND_STORY`), `name`, `position`, `visible`, `draftContent Json`, `publishedContent Json?`, `publishedAt?`, `updatedBy?`, `createdAt`, `updatedAt`.
  - Controlled JSON schemas per type; hero fields (headings, description, desktop/mobile media, CTA, alignment, height, overlay) validated server-side. `ContentRevision` stores snapshots.
- `ContentPage`
  - `id`, `slug` unique, `title`, `draftBody`, `publishedBody?`, `seoTitle?`, `seoDescription?`, `status` (`DRAFT | PUBLISHED`), `publishedAt?`, `updatedBy?`, `createdAt`, `updatedAt`.
  - Prepopulate About/policies/FAQ with current accurate text (no invented legal copy).
- `NavItem`
  - `id`, `location` (`HEADER | FOOTER`), `parentId?`, `label`, `href`, `position`, `visible`, `published?`/draft support; server link validation (allow internal `/` paths, whitelisted external/WhatsApp/InstaPay rules).
- `Drop`
  - `id`, `slug` unique, `name`, `number Int`, `description`, `coverMediaId?`, `releaseDate?`, `status` (`DRAFT | UPCOMING | ACTIVE | SOLD_OUT | ARCHIVED`), `isCurrent Boolean @default(false)`, `publishedAt?`, timestamps; `DropProduct` join; enforce single current drop transactionally (plus DB partial unique index where supported).
- `Lookbook`, `LookbookImage`, optional `LookbookProduct`/collection association:
  - `Lookbook`: `id`, `title`, `slug`, `coverMediaId?`, `published`, `position`, `createdAt`, `updatedAt`.
  - `LookbookImage`: `id`, `lookbookId`, `mediaId`, `caption?`, `position`.
- `ContentRevision`
  - `id`, `entityType`, `entityId`, `snapshot Json`, `createdBy?`, `createdAt`; helps preview/publish/rollback and audit.

### 7.5 Customers, discounts (Phase F)

- `Customer`
  - `id`, `phone` unique (canonical normalized digits), `name`, `email?`, `city?`, `firstOrderAt?`, `lastOrderAt?`, `createdAt`, `updatedAt`.
  - Backfill from existing orders by normalized phone; add nullable `Order.customerId` FK; keep order snapshot fields. Guest checkout remains; customer is a CRM record, not an auth account.
- `CustomerNote`: `id`, `customerId`, `adminId`, `body`, `createdAt`, `updatedAt`.
- Addresses can be derived as distinct historical shipping addresses; add `CustomerAddress` only if saved-address management is needed (YAGNI initially).
- `Discount`
  - `id`, `code` unique (stored uppercase), `type` (`PERCENT | FIXED`), `value` (percent basis points or piasters; define clearly), `minOrderValue?`, `maxDiscount?`, `usageLimit?`, `perCustomerLimit?`, `startsAt?`, `expiresAt?`, `active`, `createdBy?`, `createdAt`, `updatedAt`.
- `DiscountProduct`, `DiscountCollection` joins for scope; `DiscountRedemption` (`discountId`, `orderId` unique, `customerPhone`/customerId, `amount`, `createdAt`) to count usage and prevent abuse.
- Add `Order.discountId?`, `Order.discountAmount` (default 0), adjust `createOrder` and totals validation server-side.

### 7.6 Notifications, push, communication (Phase G)

- `Notification`
  - `id`, `type` (NEW_ORDER, PAYMENT_SUBMITTED, PAYMENT_VERIFICATION_REQUIRED, LOW_STOCK, OUT_OF_STOCK, ORDER_CANCELLED, NEW_CUSTOMER, FAILED_ORDER_PROCESSING, INVENTORY_ISSUE), `category`, `title`, `body`, `data Json?`, `relatedOrderId?`, `relatedProductId?`, `dedupeKey String? @unique`, `createdAt`.
- `NotificationRead`
  - composite unique `(notificationId, adminId)`, `readAt`; supports multiple admins/roles. If single-owner initially, can still use this model.
- `NotificationPreference`
  - `id`/unique `(adminId, eventType, channel)`, `enabled`, sound preference per admin or global in settings.
- `PushSubscription`
  - `id`, `adminId`, `endpoint` unique, `p256dh`, `auth`, `userAgent?`, `createdAt`, `lastSeenAt`, `revokedAt?`; subscribe/unsubscribe endpoints revoke cleanly.
- `NotificationDelivery`
  - `id`, `notificationId`, `channel` (`IN_APP | PUSH | TELEGRAM | EMAIL | WHATSAPP`), `status` (`PENDING | SENT | FAILED | SKIPPED`), `attempts`, `lastError?`, `sentAt?`, `createdAt`; unique `(notificationId, channel, targetKey)` to prevent duplicate sends on retry.
- `MessageTemplate`
  - `id`, `key` unique, `name`, `body`, `subject?`, `enabled`, `updatedBy?`, `updatedAt`; required order placeholders validated; customer-visible messages separate from internal notes.
- Optional `NotificationOutbox` if async dispatch needed; `NotificationDelivery` can serve as the durable queue/outbox with retry status. Real-time to admin via SSE endpoint polling DB cursor (serverless-friendly) + client polling fallback; Web Push sent from server with `web-push` VAPID keys. Event creation must happen once after successful transaction; dedupe via `dedupeKey`.

### 7.7 Indexes / constraints summary

Add indexes for all admin filters/sorts: `Order(createdAt)`, `Order(status)`, `Order(paymentStatus)`, `Order(fulfillmentStatus)`, `Order(phone)`, `Order(number unique exists)`, `OrderItem(productId)`, `OrderEvent(orderId, createdAt)`, `InventoryMovement(productId, createdAt)`, `Notification(createdAt)`, `MediaAsset(folder)`, `Product(status)`, `Product(sku unique nullable)`. Unique idempotency keys on inventory movements and notification dedupe.

---

## 8. Phased Implementation Plan

### Cross-phase rules
- Every phase starts with a phase-specific task plan and test list; use TDD/red-green where practical.
- All admin mutations go through server services with zod validation, `requirePermission()`, CSRF/origin check, audit logging, and transactions where multiple records change.
- Keep existing public storefront working after every phase; run typecheck/build and critical E2E smoke.
- Keep InstaPay as the only active payment method unless the owner explicitly requests enabling another method.
- Never fabricate analytics or shipping tracking; show honest "not available/not configured" states.
- Every phase documents completed work, tests run, remaining issues, and migrates only after verification on non-production DB branch.

### Phase 0 — Safety, baseline, and test harness (must be first)
**Goal:** Make database/app changes safe to perform.
- Create Neon dev/staging branch; separate env vars; back up production; document restore procedure.
- Baseline Prisma migrations from current schema; add `DIRECT_URL` if needed; replace `db push` for deploy path with `prisma migrate`; verify `migrate status` on empty/dev branch.
- Add unit/integration test setup (Vitest recommended) + deterministic test DB reset/fixtures; split Playwright E2E to use test branch; remove reliance on production catalog assumptions.
- Add CI scripts: lint/typecheck (if lint configured), `tsc --noEmit`, unit tests, build; document verification commands.
- Audit/remove legacy `prisma/dev.db` confusion; confirm no secrets in client/logs.
- **Acceptance:** fresh DB branch can be migrated + seeded + tested; current production untouched; existing storefront build/smoke passes against test branch.

### Phase A — Foundation: auth/RBAC, admin shell, scalable APIs, data overview
**Goal:** Professional admin foundation every later phase plugs into.
- Schema: `AdminUser`, `AdminSession`, `RateLimitBucket`, `ActivityLog`; bootstrap Owner flow; hashed random session tokens, DB expiry/revocation, login rate limiting, CSRF/origin checks; remove deterministic cookie after migration compatibility window.
- Create nested admin route structure `src/app/admin/...` with shared server layout: collapsible desktop sidebar (Overview: Dashboard, Analytics; Commerce: Orders, Products, Collections, Inventory, Customers, Discounts; Website: Homepage, Hero, Content, Navigation, Lookbook, Drops, Media; Operations: Notifications, Activity Logs, Settings), topbar, global search, notifications placeholder/count, profile/account menu, breadcrumbs, responsive mobile drawer/bottom nav.
- Split `AdminPanel` monolith; create shared service layer (`src/server/auth.ts`, `src/server/orders.ts`, `src/server/products.ts`, `src/server/analytics.ts`, `src/server/audit.ts`) and API adapter layer; do not duplicate desktop/mobile logic.
- Server-side dashboard overview: real DB metrics (order status counts, AOV, cancelled, etc.), clear revenue buckets (collected/verified vs pending vs cancelled), recent orders linked to future detail route, top products server-side, inventory alerts placeholder using existing stock until Phase C, Attention Required placeholder based on real state.
- Add audit logging helper and wire login/logout/status/product/stock mutations.
- Accessibility/keyboard/empty/loading/error states; SNAKE design tokens (charcoal/bone/grey/muted moss/minimal red), avoid generic card/gradient styling.
- **Acceptance:** unauthorized users get 401/redirect from UI and APIs; revoked/expired sessions rejected server-side; role permissions enforced server-side (even if UI hides controls); owner login/logout works; responsive layout usable on mobile; overview numbers match DB; existing `/admin` capabilities remain reachable while migrating.

### Phase B — Order operations, payment verification, shipping, tracking
**Goal:** Complete end-to-end order lifecycle with accurate inventory and customer tracking.
- Schema: order extensions + `OrderEvent`, `OrderNote`, `PaymentSubmission` (and later discount fields nullable).
- State machines for order/payment/fulfillment with allowed transitions (`pending confirmation → confirmed → processing → ready for shipment → shipped → out for delivery → delivered`; cancelled/returned/refunded paths); authorized override with reason; every change persists previous/new, timestamp, admin, timeline event (internal vs customer-visible).
- Routed order list + details page (desktop + mobile): filters (status, payment status/method, fulfillment, date range, customer, order number, product), search, sort, server pagination, bulk safe updates, CSV export; order details with customer, items, financials, actions (confirm/status/cancel/mark shipped/delivered), tracking fields, internal notes, print invoice/packing slip (print-friendly HTML).
- Inventory integration: order creation already decrements; cancellation eligible restores once via ledger/idempotency (coordinated with Phase C ledger; if ledger not yet present, add minimal restock log in B then upgrade); remove normal hard-delete of orders—cancel/archive with audit trail; refund flow explicit (no silent data erasure); handle stock/cancellation transaction.
- Payment: InstaPay manual workflow with PaymentSubmission + proof upload (needs Phase C media storage; if Phase B before C, sequence media storage core earlier or keep proof upload staged behind C), states Awaiting Payment/Submitted/Under Verification/Verified/Rejected/Refunded; admin verify/reject with actor/time; COD remains disabled unless explicitly enabled via settings (Phase F/earlier settings).
- Public tracking upgrade: secure lookup with rate limiting and opaque token/signed link option; mask/limit PII, protect `/order/[id]` via token/cookie; display progress for all statuses, cancelled/returned/refunded separate state, timeline, shipping/tracking/ETA/last update, meaningful stage messages.
- Notifications hooks: emit domain events (new order, payment submitted/verification, cancelled) through notification service stub/outbox for Phase G; no duplicate events.
- **Acceptance (tests):** create order → stock decremented once; concurrent orders cannot oversell; status transitions recorded with timeline/actor; cancel restores stock exactly once; double-cancel/delete impossible; InstaPay link click never marks paid; verify/reject persists; tracking shows updated status/timeline and rate limits; public storefront checkout still works; order CSV/pagination/filter tests.

### Phase C — Products, variants, media storage, inventory ledger
**Goal:** Complete product/inventory management with scalable media and auditable stock.
- Schema: Product fields (`status`, `compareAtPrice`, `sku`, `updatedAt`, etc.), `MediaAsset`, `ProductImage`, `ProductVariant`, `InventoryMovement`, `Collection`/`CollectionProduct` base; storage adapter and upload API (`/api/admin/media/upload` or presigned direct upload) server-side validation; integrate proof uploads from Phase B.
- Shared product service: create/edit without duplicates, draft/active/archived/scheduled visibility, preview (admin-only), compare-at, details, SKU, images upload/reorder/primary/color binding, variant rows (sizes/colors/SKU/stock/price override/image), collection assignment, product search/filters/pagination in admin; preserve storefront/back-compat JSON serialization during migration.
- Variant stock migration gate: backfill variant rows from current products; explicit owner review/confirmation for per-color stock allocation before enforcing per-color inventory; keep legacy `SizeStock` writes/reads synchronized until switch; tests verify no stock is lost/duplicated and storefront checkout still safe.
- Inventory management UI/API: stock by product/size/variant, adjustment with reason/note, movement history, low-stock threshold config (product or store), out-of-stock/low alerts, discrepancy checks, opening balances; all changes transactional + ledger; order create/cancel/return flows write movements with idempotency (integrate with Phase B).
- Product list columns/filters (SKU, collection, price, stock, status, last updated), CSV export, delete/archive safety rules; product deletion blocks/archives if referenced by orders/media.
- **Acceptance:** media upload persists on object storage and is served after redeploy; product CRUD + preview/publish + variant matrix + images work; stock adjustment updates stock and writes correct movement with previous/new/reason/admin; overselling prevented under concurrency tests; cancellation restore idempotent; low-stock alerts reflect configured threshold; storefront product pages/gallery/checkout still render and validate.

### Phase D — Website CMS (homepage, hero, sections, navigation, pages, media library)
**Goal:** Owner can edit public marketing content without code, safely.
- Schema: `HomepageSection`, `ContentPage`, `NavItem`, `ContentRevision`, media library expansions/folders; `StoreSetting` website keys.
- CMS service + APIs: draft/published content separation, zod schema per section/type, preview (admin draft query/cookie), publish with confirmation/revision snapshot, rollback from revision, safe fallback to current hardcoded defaults on DB error; caching/tag revalidation; draft save does not affect public.
- Admin UI: Homepage Editor (list/reorder/enable/disable/add/edit/duplicate/delete controlled section types), Hero Editor (fields incl. desktop/mobile image, CTA, alignment/height/overlay, preview), section builder, Navigation Manager (header/footer links reorder/visibility/link validation), Content & Pages editor (About/Contact/Shipping/Returns/Privacy/Terms/FAQ with SEO title/description and publish status; preserve existing legal copy accurately), Media Library UI (upload/search/folders/preview/replace/delete-safe with reference checks/copy refs/dimensions/size; image optimization/responsive variants).
- Public storefront integration: `Home.tsx`/header/footer/static routes read published CMS sections/pages/nav with fallbacks; preserve SNAKE art direction/proportions/responsive behavior; ensure no dependence on admin panel open.
- **Acceptance:** edit hero/section/nav/page draft → preview shows draft, public unchanged; publish → public reflects changes without deploy, fallback works if CMS data missing/DB error; media delete blocked while referenced; unpublished/draft pages inaccessible publicly; legal page content preserved; performance/caching verified; tests cover publish/rollback/validation.

### Phase E — Brand management: drops, collections, lookbooks
**Goal:** Manage limited-release merchandising and editorial content.
- Schema/UI/API for Drops (draft/upcoming/active/sold-out/archived, number, description, cover, products, release date, current drop selection/archival; enforce one current drop), Collections (CRUD, cover, products, ordering), Lookbooks (CRUD, image upload/reorder/cover/captions, publish/hide, collection associations).
- Public storefront renders current drop/collections/lookbook from published DB data with fallback; drop/collection linking with products and discounts.
- Admin mobile-first management screens and preview/publish confirmations.
- **Acceptance:** create/publish drop/collection/lookbook → visible on public site; archive/switch current drop works; product associations persist; no fake products/drops created; unauthorized roles (e.g., Order Staff) cannot publish CMS changes (permissions enforced server-side).

### Phase F — Customers, discounts, analytics/reports, store settings
**Goal:** Complete business operations.
- Schema: `Customer`, `CustomerNote`, `Discount` + joins/redemptions, order discount fields; backfill customers from orders.
- Customers: list/server pagination/search/filter; detail page (contact, addresses, full order history, total spent/paid/AOV, cancelled/returned, internal notes); role restricted; guest checkout unchanged.
- Discounts: admin CRUD, percentage/fixed, min order, max discount, usage/per-customer limits, start/expiry, active toggle, product/collection scope; apply in cart/checkout and validate server-side in `createOrder`; persist `Order.discountAmount`/redemption; prevent tampering/reuse; tests for each eligibility rule and usage limit.
- Analytics/reports: server-side aggregations with date filters; clearly separate confirmed/collected vs pending COD/InstaPay vs cancelled/refunded; gross/net where definable; sales by date/product/collection/payment method; product best/lowest/size/turnover/stockout frequency; order status/cancellation/return/fulfillment time/pending age; customer new/returning/repeat/CLTV; CSV exports; empty states; no fabricated conversion rate (show unavailable unless real tracking added).
- Store settings: General (store name, logo, contact, support email, currency, timezone, default shipping), Checkout (InstaPay enabled, COD disabled by default with explicit opt-in only if requested, required fields, validation), Order settings (number prefix/config if safe, default status, inventory rules, cancellation rules), Notification settings status/prefs, Website settings (announcement/maintenance/SEO/social); secrets remain env/server-only; settings drive `orders.ts`/`instapay.ts`/storefront where safe with validation/defaults.
- **Acceptance:** customer stats/notes persist and match orders; discount correctly changes order total server-side and blocks invalid/expired/limit-exceeded codes; analytics reconcile with raw orders (test fixtures including unpaid/cancelled/refunded); settings changes affect public checkout/storefront/provider behavior and persist; permissions/audit logs present.

### Phase G — Notifications, templates, PWA, mobile admin quick actions
**Goal:** Real-time owner operations and installable mobile admin.
- Schema: Notification/NotificationRead/Preference/PushSubscription/NotificationDelivery/MessageTemplate (+ outbox behavior).
- Notification service: create notifications after successful order/payment/inventory/customer events; dedupe keys + unique delivery keys; admin inbox UI with read/unread, mark all, categories, history, related links, sound preference; SSE stream with polling fallback for dashboard instant updates; pending counter updates automatically; failed order processing/inventory issue events.
- Web Push: generate/configure VAPID keys env (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), `web-push` server sender, subscription register/unregister/revoke API with authenticated admin, service worker `push` + `notificationclick` handling deep-linking to `/admin/orders/[id]`; respect admin preferences; test actual delivery on HTTPS test deployment with real browser; prove subscription revocation stops delivery.
- PWA: manifest (`start_url /admin`, standalone, SNAKE icons 192/512/maskable, theme colors), service worker caching safe offline fallback/shell only (never cache sensitive API responses), install UI guidance, responsive standalone layout, check iOS Safari/Android Chrome behavior.
- Mobile admin screens/routes: Dashboard, Orders, Order Details, Status Editor, Timeline, Payment Verification, Inventory, Products, Customers, Notifications Center, Website Content/Hero/Drops/Collections/Settings; use shared services/APIs and mobile-first cards/bottom nav; quick actions (confirm/cancel/fulfillment/shipped/tracking/delivered/internal notes) with permission checks and optimistic/refresh behavior; push notification click opens correct order.
- Customer messaging: editable templates with required placeholders; configured channels only; separate customer-visible vs internal; delivery logs/errors; channels Telegram/Email/WhatsApp config status without exposing secrets; send only when server credentials configured and tested.
- **Acceptance (real E2E):** install PWA on mobile/desktop; create real test order → push received; click opens correct order; confirm order on mobile → desktop sees updated status → customer tracking reflects status; edit/publish CMS from mobile → public site updates; unauthorized user cannot access APIs; revoked session/subscription cannot act/receive; duplicate event/retry sends one notification; offline fallback works; external channels verified only if configured.

### Phase H — Security hardening, performance, quality, documentation
**Goal:** Verify acceptance criteria across the whole system.
- Security review: RBAC matrix tests for every admin API/route; session expiry/revocation; login/track/push rate limits; CSRF/origin checks; safe upload MIME/size/scan policy; CSP/security headers updated for SW/push; audit log completeness/immutability; no secrets in client bundles/logs; PII minimization/masking in tracking/order pages/push payloads.
- Performance: pagination/query indexes, avoid overfetching, server aggregation caching, image optimization/responsive media, bundle checks, admin mobile responsiveness; verify public storefront performance and fallback behavior.
- End-to-end acceptance test matrix covering all 10 PWA acceptance tests + phase acceptance criteria; regression storefront tests (home/shop/PDP/cart/checkout/tracking).
- Documentation: schema/migration runbook, env/secrets list, backup/restore, admin role/permission matrix, notification channel setup, PWA/VAPID setup, testing commands, remaining known issues.
- **Acceptance:** full test suite green on clean migrated branch; production-like staging verification; no regressions on public site; final report of completed work and remaining issues.

---

## 9. Immediate Next Slice (recommended)

Before building all features, execute **Phase 0 + Phase A** first (separate detailed plans):
1. Isolated test DB + baseline migrations + test harness.
2. AdminUser/Session/RBAC/audit foundation.
3. New routed admin shell (responsive sidebar/layout) with server-side overview and shared service layer, preserving current admin capabilities during migration.
4. Then Phase B order operations, because orders/payment/inventory are the highest daily operational priority.

No code has been modified as part of this audit.
