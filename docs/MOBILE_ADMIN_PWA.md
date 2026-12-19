# SNAKE Admin PWA & Mobile Operations

This document covers the installable mobile-first SNAKE Admin PWA that extends the existing
admin dashboard. It reuses the same Next.js app, Prisma/PostgreSQL database, authentication
sessions, RBAC permissions, order/inventory/product/CMS services, and audit logging. The public
storefront and the desktop admin layout are preserved.

## 1. What is included

- **Installable PWA** for `/admin`:
  - `public/admin.webmanifest` with `id`, `start_url`, and `scope` set to `/admin`, standalone
    display, shortcuts, description/categories, and SNAKE Admin icons (192, 512, padded maskable 512).
  - `public/sw.js` (`snake-admin-v2`) registered with root scope. It caches the offline fallback
    and icons only. It does **not** cache admin API responses or authenticated admin pages.
  - `public/admin-offline.html` served as the offline fallback for admin navigations.
  - `InstallPrompt` in the admin shell and iOS/Android install guidance.
  - `viewport-fit=cover`, safe-area padding, theme color `#151714`, and an Apple web app title.
- **Real Web Push** using VAPID + the standard Push API:
  - `PushSubscription` rows are validated (allowed push-service hosts, P-256 key shape) and
    linked to the authenticated admin.
  - `NotificationDelivery` records every attempt and `SENT` deliveries are deduplicated.
  - Push payloads contain only a safe title/body, order/product identifiers where applicable, a
    same-origin `/admin/...` URL, and a sound flag. Customer name, phone, address, email, payment
    reference, proof URL, and other sensitive details are never put in a push payload.
  - Event triggers: `NEW_ORDER`, `PAYMENT_SUBMITTED`, `PAYMENT_VERIFICATION_REQUIRED`,
    `ORDER_CANCELLED`, `LOW_STOCK`, `OUT_OF_STOCK`, `ORDER_REQUIRES_ATTENTION` (plus
    `TEST_NOTIFICATION` for the caller-only test button).
  - Per-admin push preferences are stored in `NotificationPreference` with `channel = 'PUSH'`.
    `_SOUND` controls push sound/vibration. Turning an event off suppresses push for that admin
    while still creating the authenticated in-app notification.
  - A caller-only test push bypasses the caller's preferences/master switch and reports honest
    delivered/failed counts. It never broadcasts to other admins.
  - Invalid/expired subscriptions (`404`/`410`) are automatically revoked.
  - Subscriptions and sessions are revoked on admin logout, deactivation, password change, and
    role change. The last active OWNER cannot be deactivated or demoted.
- **Mobile-first order operations**:
  - Orders list uses a mobile card layout with a payment-review quick filter while keeping the
    desktop table unchanged.
  - Order detail has a sticky quick-action bar: Confirm Order, Cancel Order (requires a reason),
    Update Fulfillment Status, Mark as Shipped, Add Tracking Number / shipping details, Mark as
    Delivered, Add Internal Notes, and payment review/verification actions.
  - Order timeline shows the recorded status, fulfillment, shipping, payment, and internal-note
    events.
- **Mobile CMS**:
  - Homepage hero editor: heading lines, description, desktop image, mobile hero image, CTA
    label/URL, featured product.
  - Homepage announcement draft/publish workflow.
  - Homepage section visibility and up/down reordering with confirmation.
  - Content pages, lookbooks, drops, collections, product prices/availability, and store settings
    remain available through the existing admin modules with mobile-friendly layouts.
  - Draft preview URLs:
    - `/?preview=1`
    - `/pages/{slug}?preview=1`
    Preview is only enabled for an authenticated admin with `content.view`; anonymous requests get
    public content. Preview shows a fixed draft-preview banner and is never public.
  - Section visibility toggles take effect immediately on the storefront after confirmation.
    Draft content, pages, and announcements require an explicit publish confirmation.
- **Security hardening**:
  - Server-side permission checks on all admin APIs; ORDER_STAFF/CONTENT_EDITOR cannot access
    finance, Meta, content, or user-management endpoints unless their role grants them.
  - Same-origin mutation checks including `Sec-Fetch-Site: cross-site` rejection.
  - HttpOnly, SameSite=Lax admin session cookie; session revocation on logout/deactivation/
    password/role changes.
  - Server-side rate limits on login, push, preferences, content, order creation, and uploads.
  - Upload validation by magic bytes, real dimensions, declared MIME, and size; SVG rejected.
  - VAPID private keys and Meta tokens are never returned by admin APIs or serialized into the
    browser bundle.

## 2. Environment setup

Required for production HTTPS deployment (PWA install and Web Push require a secure context;
`localhost` is allowed by browsers for local testing):

- `NEXT_PUBLIC_SITE_URL` — public HTTPS origin.
- `DATABASE_URL` — existing PostgreSQL/Neon connection.
- Push VAPID keys (recommended in production):
  - `VAPID_PUBLIC_KEY`
  - `VAPID_PRIVATE_KEY`
  - `VAPID_SUBJECT` (for example `mailto:admin@your-domain.example`)

Generate a key pair once:

```bash
npx web-push generate-vapid-keys
```

Put the values in the deployment environment (never in `NEXT_PUBLIC_*` variables). If the
environment variables are omitted, the server generates a VAPID key pair on first use and stores
it in the `StoreSetting` row `secrets:vapid`. Keeping explicit production keys is recommended so
keys survive database resets and can be rotated deliberately. Rotating VAPID keys invalidates
existing browser subscriptions; admins must re-enable push on their devices.

Additional existing integrations (optional): see `docs/FINANCE_META_SETUP.md` for Meta/Facebook
credentials. `CRON_SECRET` protects the Meta sync cron endpoint.

## 3. Install the PWA

1. Deploy over HTTPS with the environment above.
2. Open `/admin` and log in with an admin account.
3. Use the in-app install prompt/banner or the browser menu:
   - Android Chrome: **Install app** / **Add to Home screen**.
   - Desktop Chrome/Edge: install icon in the address bar.
   - iOS Safari: Share -> **Add to Home Screen**.
4. Launch from the home-screen icon. It opens in standalone mode at `/admin`.

The manifest uses `scope: /admin`, so the installed app stays in the admin area. If login is
required, the app routes to `/admin/login` and returns to `/admin` after authentication.

## 4. Enable push on a device

1. On the mobile device open **الإشعارات** (`/admin/notifications`).
2. Tap **تفعيل إشعارات المتصفح** and accept the browser permission prompt.
3. Tap **إرسال إشعار تجريبي**. The result is reported truthfully; the server returns the actual
   delivered/failed count.
4. Adjust per-event switches. Turning an event off suppresses push for that admin only; the
   in-app notification center still records it.
5. Use **تعطيل الإشعارات** to remove the browser subscription, or log out (logout revokes the
   admin's push subscriptions server-side).

Order notification clicks open the same-origin admin order page. The service worker resolves
only `/admin` URLs and rejects external or non-admin URLs, falling back to
`/admin/notifications`.

## 5. Mobile workflows

### Orders

- `/admin/orders` shows mobile order cards (with status/fulfillment attributes), search/filter
  controls, CSV export, and a payment-review filter (`?paymentReview=1`).
- The same data is still available in the desktop table at wider viewports.
- `/admin/orders/{id}` provides the mobile sticky quick action bar:
  - Confirm Order (`PLACED`/`AWAITING_PAYMENT` -> `CONFIRMED` when valid)
  - Cancel Order (reason required; restores stock and records cancellation events)
  - Update Fulfillment Status via the fulfillment editor
  - Mark as Shipped
  - Add Tracking Number (provider + tracking number)
  - Mark as Delivered
  - Add Internal Notes (customer-invisible)
  - Payment review/verification (start review, confirm payment, reject with reason)

All actions go through the existing authenticated admin API and are permission checked and
audit logged. Customer tracking (`/track-order` and `GET /api/orders/track`) immediately reflects
status, fulfillment, tracking number, and allowed events.

### CMS

- `/admin/content?section=hero` (or `/admin/content/hero`) opens the hero editor directly.
- Hero heading lines, description, desktop image, mobile hero image, CTA text/URL, and featured
  product are edited as a draft.
- Saving a draft updates only draft data. Authenticated admins with `content.view` can preview
  with `/?preview=1` or `/pages/{slug}?preview=1`; the preview shows a banner.
- Publishing requires a confirmation dialog. Publishing hero draft updates the published content;
  publishing the announcement copies draft announcement keys into the published announcement keys.
- Section visibility toggles immediately after confirmation; section reordering updates
  positions with audit logging.
- Public home renders the hero description and a `<picture>` with a mobile source
  (`media="(max-width: 760px)"`) instead of the desktop hero image on small screens.
- Existing hero content without `description`/`mobileHeroImage` remains backward compatible.

## 6. Verification

### Unit tests

```bash
npm test
```

Runs mobile library tests (notification catalog, push validation, image validation, CMS
validation), finance tests, and Meta tests.

### Type check and production build

```bash
npx tsc --noEmit
npm run build
```

### Mobile/PWA production smoke

Start the production server after building:

```bash
npm run start
```

Then in another terminal:

```bash
npm run test:mobile-smoke
```

`tools/mobile-smoke.ts` uses a persistent mobile Chrome context with push messaging enabled and
temporary Prisma-owned test users/product/order fixtures. It restores baseline CMS/notification
settings and deletes all temporary records in a `finally` cleanup. It verifies:

1. PWA manifest, icons (192/512/maskable), service worker scope/headers, Chrome installability
   criteria (`Page.getInstallabilityErrors` = 0), mobile navigation/off-canvas sidebar, and offline
   fallback.
2. Real push delivery from a public order creation through the push service to the browser service
   worker, plus `NotificationDelivery PUSH SENT`.
3. Push payload safety (no customer PII) and click URL resolution to the exact order.
4. Mobile Confirm Order, payment review/verification, fulfillment update, tracking/shipping,
   delivery, internal note, timeline, and cancellation with required reason.
5. Desktop admin context sees the updated status; customer tracking API and `/track-order` page
   reflect the new status/tracking.
6. Push preference suppression for a disabled event and cancellation push event.
7. Mobile CMS hero/announcement draft, gated preview, confirmation publish, public site update,
   mobile hero source, section visibility toggles, content revisions, and audit logs.
8. Security: anonymous 401, ORDER_STAFF 403 on forbidden APIs, cross-origin 403, no private
   VAPID/secret exposure, logout revocation, deactivation push/session revocation, role-change
   session revocation, and last/self-deactivation guard.

Expected result on a passing run: `126 passed, 0 failed`.

### Finance/Meta regression smoke

```bash
npm run test:finance-smoke
```

Requires the same production server and clean temporary fixtures; it restores what it changes.

### Manual OS-level check still required

Headless Chrome can prove server -> push service -> service worker receipt and the
`NotificationDelivery PUSH SENT` row, but it cannot show a real operating-system toast or
simulate a user tapping the OS notification (`ServiceWorkerRegistration.getNotifications()` is
empty in headless mode). Before claiming device push works for your team, perform one manual check
on a real phone/headed browser:

1. Enable push on the device and confirm the test push toast appears.
2. Create a real/test order from the storefront.
3. Tap the received notification and confirm it opens `/admin/orders/{id}` for that order.
4. Confirm the order from the mobile quick bar and verify the desktop dashboard and customer
   tracking show the update.

## 7. Notes and limits

- Do not claim push works end-to-end on real devices based only on headless automation. Use the
  automated smoke as server/browser integration evidence and the manual check above for OS toast
  and tap behavior on target devices/browsers (Android Chrome, iOS Safari 16.4+ for installed PWA
  push, desktop Chrome/Edge/Firefox).
- Push subscriptions are tied to a browser profile and VAPID public key. Clearing site data,
  reinstalling the PWA, or rotating VAPID keys requires re-enabling push.
- Push delivery is best effort and subject to browser/OS power-saving behavior; the in-app
  notification center remains the authoritative history.
- The admin PWA intentionally does not cache admin API data offline; offline mode only shows a
  safe fallback page.
