# SNAKE Admin APK + Mobile Redesign Design

Date: 2026-12-20
Status: Superseded by 2026-12-22-snake-commerce-os-native-mobile-design.md (user selected a native React Native/Expo app instead of a Capacitor wrapper)

## Goal

Replace the weak phone/PWA experience with:

1. A real installable Android APK for SNAKE Admin.
2. A mobile-first redesign of every admin screen, not just the orders screen.
3. Real background push notifications inside the APK using native FCM.
4. The latest backend and UI deployed to `https://snake-store-drab.vercel.app`, which the APK loads.

The public storefront and desktop admin remain intact. The existing PWA remains available in browsers, but the APK is the primary phone experience.

## Chosen Approach

- **Capacitor Android shell** around the existing Next.js admin backend at `https://snake-store-drab.vercel.app/admin`.
- **Full mobile UI redesign** shared by the APK and the browser PWA, scoped below the mobile breakpoint so desktop layouts are unchanged.
- **Native FCM push** for the APK, alongside the existing Web Push for browsers.
- No separate backend, no duplicated database, no reimplementation of order/inventory/CMS/finance logic.

Rejected alternatives:

- Fully native Kotlin rewrite: too large, would duplicate every admin workflow and backend contract.
- TWA / PWA-in-Chrome APK: does not solve the mobile UX complaint and depends on Chrome/PWA behavior.

## 1. Android APK (Capacitor)

### Configuration

- Add Capacitor 7.4.x packages matching the already-cached Android toolchain:
  - `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`
  - `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/splash-screen`
  - `@capacitor/push-notifications`, `@capacitor/local-notifications`
- App identity:
  - App name: `SNAKE Admin`
  - Application ID: `com.snake.admin`
  - Version: `1.0.0` (`versionCode` 1)
  - Server URL: `https://snake-store-drab.vercel.app/admin` (configurable through `CAPACITOR_SERVER_URL` at build time; production default stays the Vercel URL).
- `capacitor.config.ts`:
  - `webDir` points to a small local `capacitor-www` folder containing an offline/error page.
  - `server.url` loads the deployed admin over HTTPS.
  - `server.errorPath` shows the local offline/retry page when the server cannot be reached.
  - `server.cleartext: false`; HTTPS only.
  - `server.allowNavigation` limited to the production host (`snake-store-drab.vercel.app`); external links open in the system browser.
  - Append a `SnakeAdminAndroid` user agent marker so the web app can identify the native shell if needed.
- WebView security:
  - Only the production HTTPS origin loads inside the WebView.
  - No arbitrary navigation, no `file://` access, no cleartext traffic.
  - Existing HttpOnly SameSite=Lax session cookie works as same-origin inside the WebView.
  - Existing server-side auth, RBAC, CSRF/origin checks, rate limits, and upload validation stay in force.
- Native experience:
  - Branded splash screen, adaptive launcher icon, and notification small icon generated from the SNAKE admin artwork.
  - Status bar styled to match `#151714`; safe-area handling for notches and gesture bars.
  - Hardware back button: navigate back inside web history; on root/admin home or login, move app to background instead of closing abruptly.
  - Native file chooser for image uploads.
  - Pull-to-refresh is not added by default; pages keep their own refresh actions and Capacitor reload/back behavior.

### Build and signing

- Generate the Android project with Capacitor and commit project source/configuration.
- Exclude generated build output, `.gradle`, `local.properties`, `google-services.json`, signing keys, and passwords from git.
- Generate a local release keystore under `android/keystore/` (gitignored) with credentials in a gitignored `keystore.properties`.
- Produce a signed release APK at a clear output path such as `dist/SNAKE-Admin-1.0.0.apk`.
- Document that the keystore must be kept for future APK updates and that `google-services.json` is required to build native push.

## 2. Mobile UI Redesign ("All Screens")

### Shared mobile design system

Add a dedicated `admin-mobile.css` imported after the existing admin CSS, scoped to small screens, instead of layering more overrides into the existing file. Keep desktop markup/styles working.

- **Touch-first controls**: minimum 44px tap targets; 16px form inputs to prevent WebView zoom; comfortable spacing; Arabic RTL preserved.
- **Native-like shell**:
  - Compact app bar with safe-area top padding, page title, back button on nested/task screens, notification bell with unread badge.
  - Bottom navigation reduced to five items: Home, Orders, Products, Content, More. Notifications live in the app bar; "More" opens a full-height grouped menu with every admin section, account info, view-store, and logout.
  - Task/detail screens (order detail, customer detail, editors) hide the bottom navigation and show a sticky task action bar instead, so bottom actions never collide with navigation.
  - Drawers, modals, and confirmation dialogs become bottom sheets or full-screen sheets on phones with sticky headers/footers and internal scrolling.
  - Toasts positioned above bottom navigation/safe area.
- **Data presentation**:
  - Every table has a mobile presentation: high-traffic lists use dedicated cards; remaining tables use labeled card rows. No page-level horizontal scrolling.
  - Dense finance/marketing tables show each record as a labeled card/section; charts scroll internally only when unavoidable.
  - Empty, loading, and error states remain readable on a 360px-wide phone.
- **Navigation and feedback**:
  - Subtle touch press states, clear primary/secondary buttons, disabled/busy states, and accessible labels.
  - Respect `prefers-reduced-motion`.
- **Native vs browser**:
  - Hide the PWA install prompt inside the APK.
  - Show native notification controls inside the APK; keep browser push controls in the browser PWA.
  - Login screen also gets the mobile styling and safe-area treatment.

### Screen coverage

- **Login**: full-screen branded mobile login, large inputs, show/hide password, clear error state.
- **Dashboard**: actionable mobile home: greeting/status, quick-action shortcuts (payment review, orders needing attention, low stock, edit homepage), 2x2 key KPI cards, recent order cards, low-stock list; secondary charts/tables simplified.
- **Orders**: search and filter sheet, status chips, payment-review shortcut, compact order cards with amount/payment/fulfillment indicators, large tap targets.
- **Order detail**: mobile summary header, customer/items/shipping/payment sections, timeline cards, sticky task action bar; fulfillment, tracking, cancel-with-reason, notes, and payment review/verification open as bottom/full-screen sheets.
- **Products**: product cards with thumbnail, price, availability, categories; full-screen edit sheet; variant/size editor uses stacked mobile rows instead of a 760px-wide grid.
- **Inventory**: mobile stock cards, low/out-of-stock filters, quick adjustment sheet with numeric keypad.
- **Customers + customer detail**: customer cards with orders/spend; detail page sections and order history cards.
- **CMS / Content**: card-based section editor, hero heading/description/images/CTA, sticky save/draft/preview/publish bar, inline media pickers, confirmation dialogs for publish/visibility/reorder.
- **Collections, Drops, Lookbooks, Discounts, Newsletter**: mobile card lists and bottom-sheet forms.
- **Finance**: summary tiles first; report sections as collapsible cards; expense/capital forms as mobile sheets; export actions reachable without tight rows.
- **Marketing / Meta**: connection status cards, sync controls, campaign/ad-set/ad cards with labeled metrics instead of 12 dense tables.
- **Analytics, Notifications, Activity, Settings**: card lists, mobile notification preferences, stacked settings forms, safe scrollable code/metric blocks.

## 3. Native FCM Push for the APK

### Server model and configuration

- Additive Prisma model `PushDevice`:
  - `id`, `adminId` relation with cascade delete, `platform` (default `ANDROID`), `tokenHash` unique, `tokenEnc`, `deviceId?`, `appVersion?`, `enabled`, `revokedAt?`, `lastSeenAt`, timestamps.
  - FCM token stored encrypted at rest with the existing `encryptSecret` helper; lookup uses SHA-256 `tokenHash`. Tokens are never returned by APIs or written to logs.
- Server env (Vercel, server-only):
  - `FIREBASE_SERVICE_ACCOUNT_JSON` containing the Firebase service account JSON (also accept base64-encoded JSON for easier env entry).
  - `google-services.json` placed at `android/app/google-services.json` for the Android build (gitignored; not a server secret, but project-specific).
- FCM sender module (`src/server/fcm.ts`):
  - Uses Node crypto to sign a Google OAuth JWT assertion and exchange it for an access token; caches the token until shortly before expiry.
  - Sends FCM HTTP v1 messages to `https://fcm.googleapis.com/v1/projects/{projectId}/messages:send`.
  - No `firebase-admin` dependency required; no external worker.
- Message shape:
  - Reuses the existing safe push title/body/URL builder, so customer name, phone, address, email, payment reference, and proof URL never enter FCM payloads.
  - `notification.title`, `notification.body`, safe `data.url` restricted to same-origin `/admin...`, notification/type/order identifiers.
  - Android channel chosen from the admin's sound preference: `snake_orders` (sound/vibration) or `snake_orders_silent`.
  - High priority for order/payment events; test notifications caller-only.

### Delivery, preferences, dedupe, revocation

- Extend notification delivery to send to both channels in parallel: existing Web Push and new native FCM.
- Reuse existing `NotificationPreference` rows (`channel = 'PUSH'`, event type + `_SOUND`), `force` test behavior, master toggle rules for each channel, and safe payload catalog.
- Log native attempts in `NotificationDelivery` with `channel = 'FCM'`, `targetKey = device.id`; `SENT` rows are deduplicated.
- On FCM `UNREGISTERED`/invalid device errors, mark the device revoked and record failure. Decryption failure also revokes the device so the app re-registers cleanly.
- Extend existing revocation paths (logout, admin deactivation, password change, role change) to revoke native devices as well as Web Push subscriptions.
- Extend push APIs:
  - `GET /api/admin/push` reports whether web push and native push are available/configured.
  - `POST /api/admin/push/device` registers/updates the authenticated admin's device token (encrypted + hashed, rate-limited, audit-logged without token).
  - `DELETE /api/admin/push/device` revokes the caller's device(s); existing `action: "test"` and full unsubscribe also handle native devices.
  - Registering a token already linked to another admin moves it to the current admin and clears revocation for the new owner.

### Android client integration

- On admin shell mount in the native app:
  - Check notification permission; if granted, register with FCM and POST the token to `/api/admin/push/device`.
  - Listen for registration refresh/errors and re-send the latest token.
- In the Notifications screen (native mode):
  - Show a clear "Enable app notifications" action that requests Android 13+ permission, registers FCM, and reports the result.
  - Keep event preferences and sound toggles; keep caller-only test push with honest delivered/failed counts.
  - Show a clear error if the server reports FCM is not configured, rather than claiming success.
- Create both Android notification channels at startup (`snake_orders`, `snake_orders_silent`).
- Foreground notifications show a local system notification (and in-app toast) so they are not silently missed.
- Notification tap:
  - Validate the URL is a same-origin `/admin` path.
  - Navigate the WebView to that route; a cold-start pending route is applied after the web app loads.
  - Order notifications open `/admin/orders/{id}`.
- On logout, call the server logout/revocation path; next successful login on the same device re-registers only for the current admin.
- Tapping the Android back button uses WebView history and exits to background from root/login.

## 4. Deployment, Security, and Verification

### Deployment

- Run the full local test/build suite.
- Deploy latest app to Vercel production (`https://snake-store-drab.vercel.app`) and confirm the new mobile admin is live.
- Apply the additive Prisma `PushDevice` change to the existing database.
- Add `FIREBASE_SERVICE_ACCOUNT_JSON` to Vercel production environment.
- Build signed release APK pointed at the production URL.
- APK web UI updates automatically when the Vercel site updates; only shell/plugin changes require a new APK version/signature.

### Required credentials from user

- Firebase Android app registration for package `com.snake.admin`, with `google-services.json` placed locally.
- Firebase service account JSON with FCM send permission, stored in Vercel env (never pasted into chat/logs).
- No signing key is needed from user for v1; a new keystore is generated locally and documented for safekeeping.

### Security checklist

- Server authorization on device registration, test push, and revocation.
- Cross-origin mutation checks still pass inside the Capacitor WebView (verify with real APK).
- Device tokens encrypted at rest, never logged or returned, rate-limited, revocable on logout/deactivation/password/role changes.
- Push payloads contain no sensitive customer data; URLs restricted to same-origin admin routes.
- WebView restricted to production HTTPS host; cleartext disabled; external links in system browser.
- FCM service account and signing keys never exposed in source or client bundle.
- Last active OWNER protection and all existing RBAC/audit behavior preserved.

### Automated and manual verification

- Unit tests:
  - FCM message payload/channel/sound/URL safety.
  - Device token hashing/encryption/validation, ownership transfer, revocation.
  - Mocked FCM OAuth + send success, dedupe, `UNREGISTERED` revoke, unconfigured error.
- Production web smoke:
  - Existing order/payment/CMS/security acceptance flows still pass.
  - Mobile viewport (360px and 390px) audit across every admin route for no horizontal overflow, visible mobile navigation, readable cards, adequate tap targets, and working forms/modals.
- APK build checks:
  - `gradlew assembleRelease` succeeds.
  - `apksigner verify` confirms signed APK.
  - `aapt dump badging` confirms package `com.snake.admin`, version, label, permissions, and no cleartext flag.
  - If a device/emulator is available, install and run basic login/navigation/upload checks.
- Live push verification after credentials:
  - Enable notifications in APK, confirm device row registered.
  - Send caller-only test push.
  - Create/trigger a real order event and confirm background OS notification, safe text, tap opens the correct order, and delivery row is `SENT`.
  - Logout/deactivation revokes device and stops delivery.
- Honest reporting: if no physical device or Firebase credentials are available at build time, report the APK as built/signed and FCM as mocked/configured-pending-live-test; do not claim OS push works until a real device test confirms it.

## Out of Scope

- iOS build.
- Google Play Store publishing.
- Native rewrite of backend/business logic.
- Offline editing of admin data.
- Replacing desktop admin or public storefront.
