# SNAKE Mobile Admin PWA — Implementation Plan

Date: 2026-12-20
Design: `docs/superpowers/specs/2026-12-20-snake-mobile-admin-design.md`

## Phase 1 — Shared foundations
1. Add client-safe notification catalog/labels (`src/lib/notification-catalog.ts`).
2. Add push payload safety helpers + subscription validation (`src/lib/push-validation.ts`) and unit tests.
3. Add image signature/dimension validation (`src/lib/image-validation.ts`) and unit tests.
4. Harden `requireMutationOrigin` against `Sec-Fetch-Site: cross-site`.
5. Update `next.config.ts` security/cache headers for SW + manifest.

## Phase 2 — Real Web Push backend
1. Rework `src/server/notifications.ts`:
   - `NotificationInput.push` (title/body/url/data) with safe defaults; strip PII.
   - Await delivery; per-admin preferences; `_SOUND` preference; master switch; target-only test; dedupe existing SENT deliveries; revoke on 404/410.
   - New helpers: `notifyPaymentVerificationRequired`, `notifyOrderRequiresAttention`, `notifyStockLevelsForProducts`.
   - `revokePushSubscriptionsForAdmin`.
2. Update `/api/admin/push` (subscription validation, upsert/reassign, test caller-only, unsubscribe/all, GET key+state).
3. Update `/api/admin/notifications/preferences` (new GET/PATCH) and `NotificationsClient` preferences UI.
4. Wire triggers:
   - `src/lib/orders.ts`: stock threshold notifications after order creation.
   - `src/app/api/orders/[id]/payment/route.ts`: safe payment-submitted notification, rate limit, upload validation.
   - `src/server/orders.ts`: cancel / start-review / payment failed / returned events.
   - Existing low-stock call sites keep working.
5. Revoke push subscriptions + sessions on logout, user deactivation, password change (`src/app/api/admin/login` DELETE, `src/app/api/admin/users` PATCH, auth helpers).
6. Update `public/sw.js` v2: push payload safety, sound, click target resolver, focus/open window, `pushsubscriptionchange`.

## Phase 3 — PWA install & shell
1. Generate true padded maskable 512 icon; update `public/admin.webmanifest` (`id`, `display_override`, `shortcuts`, description).
2. Add `InstallPrompt` component and integrate into `AdminShell`.
3. Make bottom nav scroll-safe; ensure logout revokes push/unsubscribes local subscription.
4. Polish `public/admin-offline.html` if needed; no-cache served via Next headers.

## Phase 4 — Mobile order workflows
1. Server: ensure `updateOrder` supports fulfillment status input if absent and emits verification/attention/cancel notifications on transitions (no duplicates).
2. `OrdersClient`: mobile cards, verification quick filter, keep desktop table.
3. `OrderDetailClient`: quick action bar (confirm, cancel modal with reason, fulfillment select, ship, tracking, deliver, internal note focus, start payment review, payment verify/reject) + mobile layout.
4. `admin.css`: responsive cards, sticky/quick actions, touch targets, modals/sheets.

## Phase 5 — Mobile CMS
1. Extend `HeroContent` defaults (`description`, `mobileHeroImage`), normalize old sections.
2. `Home.tsx` + `home.css`: description + responsive `<picture>`.
3. `server/cms.ts` + `server/settings.ts`: preview reads (draft sections/pages/announcement) gated by admin permission in callers; announcement draft/publish helpers; content sanitization.
4. `/api/admin/content`: include announcement draft/published; actions for announcement save/publish; reorder validation; snapshot/audit; acceptable to `content.view/edit` without `settings.manage`.
5. `ContentClient`: hero editor fields + inline upload, save/publish confirmation modal, visibility confirm, up/down reorder, announcement card, draft preview link; mobile-friendly layout.
6. Authenticated preview support in `src/app/page.tsx` + `/pages/[slug]`; preview banner; `/admin/content/hero` shortcut route.
7. Responsive card styling for products/inventory/customers tables.

## Phase 6 — Security hardening
1. `src/app/api/admin/stock/route.ts`: permission + origin + rate limit + audit via inventory service.
2. `/api/admin/media`: magic bytes + dimensions + safe data URL/external URL; rate limit; audit.
3. Payment proof upload validation + CSRF-free public endpoint rate limits.
4. Review admin mutation routes for origin + explicit permission; correct any omissions.
5. Verify secrets never serialized (playwright/API response scan for VAPID private key/env).

## Phase 7 — Tests, docs, verification
1. Unit tests: push validation, notification catalog, image validation, URL sanitization.
2. `tools/mobile-smoke.ts` + `npm run test:mobile-smoke` covering all 10 acceptance criteria and backend hardening.
3. `tools/admin-test.ts` update stale login selector if needed.
4. Docs: `docs/MOBILE_ADMIN_PWA.md` (install, VAPID env, push events, prefs, security, test commands, manual OS click note); `.env.example` VAPID vars.
5. Verification: `npm test`, `npx tsc --noEmit`, `npm run build`, production server, `npm run test:finance-smoke` (regression), `npm run test:mobile-smoke`; check `git diff`/status; commit locally (do not deploy).

## Acceptance mapping

| # | Acceptance test | Implementation | Automated check |
| --- | --- | --- | --- |
| 1 | Install PWA | Manifest/icons/SW/install prompt/HTTPS | Manifest + SW + CDP installability |
| 2 | Push on real order creation | NEW_ORDER safe push, awaited delivery to FCM | Real Chrome persistent context receives push from public order POST |
| 3 | Notification click opens order | SW URL resolver → `/admin/orders/<id>` | Payload URL + SW resolver + route loads order; manual device click documented |
| 4 | Confirm order from mobile | Quick action → existing updateOrder | Mobile UI click → DB status CONFIRMED |
| 5 | Desktop sees status | same DB/API | Desktop context/API verifies |
| 6 | Customer tracking reflects status | existing customer events/track API | Public `/track-order`/API shows status |
| 7 | Edit homepage from mobile | CMS hero + announcement + upload/draft | Mobile UI edits + draft preview; public unchanged |
| 8 | Published changes on public site | Publish confirm → publishedContent/settings | Fresh public context sees hero/description/mobile source/announcement |
| 9 | Unauthorized blocked | RBAC + origin + auth | 401/403 for anonymous, wrong role, cross-origin |
| 10 | Revoked session blocked | session revocation + push revoke | Old cookie rejected after logout; deactivated user rejected |

## Risk controls
- All migrations additive (none expected for this phase; existing NotificationPreference/PushSubscription tables are reused).
- Desktop admin and storefront unchanged when published content untouched; E2E cleans up all temporary records/content/settings.
- Never claim real push support until the smoke test shows an actual FCM delivery received by the browser service worker; OS toast click is manually verified on a headed/device browser because headless Chrome hides notification objects.
