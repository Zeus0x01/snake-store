# SNAKE Mobile Admin PWA — Architecture Audit & Design

Date: 2026-12-20
Status: Audit complete; implementation follows in the existing Admin Dashboard/PWA.

## 1. Objective

Turn the existing SNAKE Admin Dashboard into an installable, mobile-first Admin PWA with real Web Push, mobile order workflows, mobile CMS publishing, and hardened security — without creating a separate backend or breaking the storefront or desktop admin.

## 2. Architecture Audit (as found)

| Area | Current implementation | Gap / risk | Decision |
| --- | --- | --- | --- |
| Stack | Next.js 15.5 App Router, React 19, TypeScript, Prisma 6.19, PostgreSQL, Vercel | None | Reuse unchanged |
| Admin auth | Cookie session (`snake_admin`, HttpOnly), scrypt passwords, hashed session tokens, 8h expiry, login origin check + IP rate limit, `AdminSession.revokedAt` | Logout/deactivation/password change do not revoke push subscriptions; legacy stock route skips permission + origin check | Reuse auth; revoke push subscriptions with sessions; harden routes |
| RBAC | `requireAdminApi` / `requireAdminPage`, permission map incl. finance/meta | Some routes have narrower checks than others; legacy endpoints exist | Reuse permission map; audit every mutation route |
| PWA manifest | `public/admin.webmanifest`: Arabic RTL, `/admin` start/scope, standalone, portrait, icons 192/512/maskable | Missing `id`, `display_override`, `shortcuts`; maskable icon is byte-identical to normal 512 icon (no safe-zone padding); no in-app install flow | Upgrade manifest + real padded maskable icon + install prompt |
| Service worker | `public/sw.js` (`snake-admin-v1`): offline fallback for admin navigations, push + notificationclick handlers | v1 cache; click URL parsing fragile; no `pushsubscriptionchange`; offline page minimal | Bump to v2, harden navigation target, add subscription change handling |
| Push transport | `web-push` + VAPID (`VAPID_PUBLIC_KEY/PRIVATE_KEY/SUBJECT` or encrypted generated `secrets:vapid`), `/api/admin/push`, real FCM transport verified in Chrome probe | Payloads contain customer name/city/reference; test push broadcasts to all; endpoint allowlist missing; keys not validated; fire-and-forget delivery | Safe push payload split from in-app payload; strict endpoint/key validation; caller-scoped awaited test; delivery records awaited |
| Notification triggers | New order, payment submitted, order cancelled, low stock; NOT `PAYMENT_VERIFICATION_REQUIRED` or `ORDER_REQUIRES_ATTENTION`; order creation does not check low stock afterward | Missing event types, no per-admin preferences, preferences table unused | Add event catalog, missing triggers, order-creation stock threshold check, preferences API/UI |
| Notification center | List, read/unread, sound toggle (local only), enable/test push | No per-event push preference UI; no install guidance | Add event preference matrix + sound preference persisted server-side |
| Mobile order screens | Orders list uses desktop table; detail already supports status transitions, payment verification, timeline, tracking, notes | List shrinks into horizontal scroll; no explicit Confirm/Cancel quick buttons, no fulfillment editor, no sticky mobile actions | Responsive card list + dedicated mobile quick action bar; reuse existing PATCH API |
| Mobile inventory/products/customers | Desktop tables | Same shrink-to-scroll problem | Responsive stacked-card table styling with labels |
| CMS | Tabs Home/Pages/Nav/Media/Templates; drafts + publish, revisions, visibility toggle, reorder endpoint exists; homepage hero has title/CTA/image/hero product | No explicit hero description or mobile hero image; no upload control inside section editor; no draft preview; no publish/visibility confirmation UI; announcement lives only in Settings (`settings.manage`) | Extend hero schema/render with description + mobile image; upload picker; authenticated draft preview; confirmation modal; content-scoped announcement draft/publish; reorder controls |
| Public storefront | `page.tsx` reads published sections/settings; `Home.tsx` renders hero | No preview mode; single hero image | Add authenticated `?preview=1` using draft data + preview banner; keep public output unchanged unless published |
| Media / uploads | `/api/admin/media` checks declared MIME + 4 MB; payment proof checks declared MIME + 3 MB | No magic-byte or dimension validation; data/remote URL exposure limits unclear | Validate file signature + dimensions + size for admin media and payment proofs; disallow SVG/HTML |
| Security headers | CSP in production: `default-src 'self'`, connect-src self, etc. | Missing explicit `worker-src`, `manifest-src`; `/sw.js` caching not constrained | Add worker/manifest directives and no-cache headers for `/sw.js` |
| Offline | `/admin-offline.html` with Arabic message + retry | Basic but functional | Keep + verify in E2E |
| Tests | 47-check finance/Meta smoke, unit tests; no PWA/mobile smoke | Push probe was ad-hoc only | Add mobile/PWA smoke + pure unit tests; run finance smoke regression |

## 3. Design (incremental, same backend)

### 3.1 Mobile PWA shell
- Keep AdminShell, permission-filtered sidebar, and mobile bottom navigation; make bottom bar horizontally scroll-safe and safe-area aware.
- Manifest v2 adds `id: "/admin"`, `display_override`, `shortcuts` (Dashboard, Orders, Notifications, Content), real maskable icon (artwork inside 80% safe zone), and keeps scope `/admin`.
- Install prompt component listens to `beforeinstallprompt`, hides in standalone mode, remembers dismissal, and shows iOS "Share → Add to Home Screen" guidance.
- Service worker v2 precaches offline page + icons, serves offline fallback for admin navigations only, never caches admin APIs/HTML, and routes notification clicks to `/admin/orders/<id>` etc.

### 3.2 Real Web Push
- Event catalog (client-safe): `NEW_ORDER`, `PAYMENT_SUBMITTED`, `PAYMENT_VERIFICATION_REQUIRED`, `ORDER_CANCELLED`, `LOW_STOCK`, `OUT_OF_STOCK`, `ORDER_REQUIRES_ATTENTION`, plus internal `TEST_NOTIFICATION`.
- **Payload safety**: push payload carries only event type, order number/store-safe labels, and target URL; it never includes customer name, phone, address, email, payment reference, or proof URL. Full details remain in the authenticated in-app Notification Center.
- **Triggers**:
  - `NEW_ORDER` — public order creation.
  - `PAYMENT_SUBMITTED` — customer payment proof submission.
  - `PAYMENT_VERIFICATION_REQUIRED` — order payment status transitions to `UNDER_VERIFICATION` (admin workflow).
  - `ORDER_CANCELLED` — order transitions to `CANCELLED`.
  - `LOW_STOCK` / `OUT_OF_STOCK` — inventory adjustments, product stock edits, and after order stock decrement.
  - `ORDER_REQUIRES_ATTENTION` — payment marked `FAILED`/`REJECTED`, or order transitions to `RETURNED`.
- **Delivery**: awaited `web-push` send; `NotificationDelivery` rows per subscription; skip already-`SENT` same notification+subscription (dedupe); auto-revoke on 404/410; record failure count/error; respect master switch + per-admin event preference; sound flag comes from admin preference (`_SOUND` row) and is included in payload data for the client SW.
- **Subscriptions**: only HTTPS push-service endpoints (`fcm.googleapis.com`, Mozilla, Windows WNS, Apple) allowed; `p256dh` decoded length 65 (0x04 prefix), `auth` length 16; upsert reassigns endpoint to current admin; revoke one/all; subscriber-only test push (`force + onlyAdminId`) returns delivery result; logout/deactivate/password change revoke subscriptions.
- **Preferences API**: `GET/PATCH /api/admin/notifications/preferences`; per-event `enabled`, global `_SOUND` `sound`; audit logged; requires `notifications.view` + same-origin.
- **Keys**: existing VAPID env/encrypted-secret strategy retained; `.env.example` documents VAPID vars. Push code runs in Node runtime.

### 3.3 Mobile order workflows
- Orders list: mobile card list with order number, status/payment badges, customer + total + date, quick link; filter for payment verification; desktop table preserved.
- Order detail: sticky/action-first mobile quick actions using existing `PATCH /api/admin/orders/[id]`:
  - Confirm Order (`CONFIRMED`), Cancel Order (confirmation + reason), Update Fulfillment Status (select), Mark as Shipped (`SHIPPED`), Add/Update Tracking Number, Mark as Delivered (`DELIVERED`), Add Internal Note (focus editor), Start Payment Review (`UNDER_VERIFICATION`), Confirm/Reject payment (existing).
  - All actions call existing server service (`updateOrder`) with RBAC + origin checks; status changes write timeline events visible to desktop admin and customer tracking.
- Add direct `fulfillmentStatus` input support in server update only if not already present (single source: order service).

### 3.4 Mobile CMS
- Hero schema adds `description` and `mobileHeroImage` (backwards-compatible defaults).
- Public `Home.tsx` renders description and a `<picture>` with mobile source.
- Content editor:
  - Hero fields: heading (existing `titleLines`), description, desktop image, mobile image, CTA label/URL, hero product, featured products, count/footer toggles.
  - Inline image upload using `/api/admin/media` (requires `media.manage`; otherwise URL input remains) with upload state.
  - Save draft and Publish with explicit confirmation dialog (lists what will change/go live).
  - Section visibility toggle with confirmation; reorder up/down using existing `reorder` action.
  - Announcement card (content-scoped): text, enabled, save draft, publish with confirmation.
  - "Preview draft" opens `/?preview=1` in new tab (authenticated admin sees draft sections + draft announcement + preview banner; public visitors still see published only).
  - `/admin/content/hero` shortcut route redirects to content with Hero editor opened.
  - Optional page draft preview via `/pages/[slug]?preview=1` for authenticated admins.
- Publish writes revisions and audit logs as before; no new content store.

### 3.5 Security hardening
- Legacy `/api/admin/stock` uses `requireAdminApi('inventory.edit')`, `requireMutationOrigin`, rate limit, validation, audit log.
- Same-origin check additionally rejects `Sec-Fetch-Site: cross-site`; missing Origin from legacy clients still handled while browser cross-site is denied.
- Upload validation library: magic bytes for JPEG/PNG/WebP/GIF, pixel dimension caps (anti-decompression-bomb), declared MIME must match detected; data URL validated; no SVG. Applied to admin media and payment proofs.
- Public order/payment endpoints gain IP-hash rate limits (without breaking normal checkout).
- Notification preferences/push/media/uploads audit logged; no secrets reach the client; VAPID public key only.
- `next.config.ts`: CSP adds `worker-src 'self'`, `manifest-src 'self'`; headers make `/sw.js` no-cache with `Service-Worker-Allowed: /`; manifest short cache.

### 3.6 Acceptance test strategy
`tools/mobile-smoke.ts` runs against a production build + server and automates:
1. Manifest/icon/service-worker/offline/installability checks.
2. Temporary in-stock product + real order creation via public API → real Chrome FCM push received by SW with safe payload.
3. Notification target URL resolves to the created order; real order route loads it (OS-level notification click remains manually verified on a headed/device browser; handler target is exercised against the real payload).
4. Mobile viewport confirm order → DB/API status updated.
5. Desktop viewport/API sees new status.
6. Public customer tracking page/API reflects new status.
7. Mobile CMS hero/announcement draft edit → authenticated preview shows draft, public does not.
8. Publish confirmation → public homepage shows new heading/description/mobile image + announcement.
9. Unauthenticated/unauthorized/CSRF requests rejected.
10. Logout-revoked session cookie cannot perform admin actions; deactivated user/push subscriptions revoked.

Push preferences, subscription allowlist, safe payload, and upload signature rules are also covered. Cleanup restores content, product, settings, test users, orders, notifications, and subscriptions created by the test.

## 4. Non-goals
- No separate native Android/iOS binary or store listing; this is an installable PWA (Android Chrome installs it as a standalone app).
- No new backend service, message queue, or external push provider beyond browser push services.
- No duplicate order/CMS business logic in client code.
