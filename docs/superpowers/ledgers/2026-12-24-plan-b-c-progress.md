# Progress — Plan B (Operations/Automation/Integrations) + Plan C backend

Date: 2026-12-24. Branch: `feat/commerce-os-native` (uncommitted work in shared tree).

## Completed in this pass

### Plan B — Task 1: Operations
- `src/server/operations.ts`: shipping providers (encrypted secrets, safe views), label data, order risk,
  returns (create + guarded transitions, idempotent restock, refund on complete, order → RETURNED when all
  qty returned), exchanges (guarded transitions, idempotent stock deduction on complete), lists.
- APIs: `/api/admin/shipping-providers`, `/api/admin/orders/[id]/label`, `/api/admin/returns`,
  `/api/admin/exchanges`; `/api/admin/orders/[id]` GET now returns `risk`, `returns`, `exchanges`.
- UI: `/admin/operations` (+ `OperationsClient`), OrderDetail risk card + returns/exchanges cards +
  "تسجيل مرتجع" modal + "بوليصة الشحن" link; nav item "التشغيل والشحن" under COMMERCE.
- `tests/operations.test.ts` type error fixed (`exchangeStockKey('exc1','7')`).
- `duplicateProduct` now copies `ProductRecommendation` rows (plan Task E leftover).

### Plan B — Tasks 2/3: Automation engine + UI + tasks
- `src/lib/automations.ts`: triggers, actions, `validateAutomationRule`, `matchesAutomationConditions`,
  `automationDedupeKey`, `deriveEventKey`.
- `src/server/automations.ts`: rule CRUD (delete blocked when runs exist), `dispatchAutomationTrigger`
  (flexible 2/3-arg call, unique `(ruleId,eventKey)` dedupe, never throws), `executeAutomationRun`
  (claim + per-action logs, skip SUCCESS actions, retry policy), `retryAutomationRun`,
  `retryDueAutomationRuns`, internal tasks CRUD.
- Triggers wired: `NEW_ORDER_CREATED` (lib/orders.ts), `PAYMENT_VERIFIED` / `ORDER_DELIVERED` /
  `ORDER_CANCELLED` (server/orders.ts), `STOCK_BELOW_THRESHOLD` (recordInventoryAdjustment),
  `DISCOUNT_EXPIRED` (scheduler), `DROP_LAUNCH_TIME_REACHED` (existing drops.ts hook).
- Cron `/api/cron/scheduler` now calls `retryDueAutomationRuns` and returns `automationRetries`.
- APIs: `/api/admin/automations`, `/api/admin/automations/runs`, `/api/admin/automations/runs/[id]/retry`,
  `/api/admin/tasks`.
- UI: `/admin/automations` (+ `AutomationsClient`: rules builder + runs log + retry), `/admin/tasks`
  (+ `TasksClient`); nav items; ActivityClient labels updated; notification catalog adds `AUTOMATION`.
- `tests/automations.test.ts`: pure + DB integration (dedupe, conditions skip, failing action retry
  without re-running successful actions) — PASS.

### Plan B — Task 4: Integrations Hub
- `src/server/integrations.ts`: real status composition (Meta Ads/Pixel/CAPI from existing Meta module,
  shipping providers, email, WhatsApp, analytics). Config-only providers are never reported CONNECTED.
- API `/api/admin/integrations` (GET/POST `meta:disconnect` only); UI `/admin/integrations` (+ edge
  `IntegrationsClient`); Meta connect/disconnect reuses existing Meta module.
- `tests/integrations.test.ts` — PASS.

### Plan C — Task 1 backend (native mobile)
- `src/server/mobile-auth.ts`: `loginMobile`, `refreshMobile` (rotation), `logoutMobile`,
  `getMobileSessionFromBearer`, `revokeMobileSessionsForAdmin`.
- `src/lib/auth.ts`: `requireAdminApi` accepts `Authorization: Bearer` (dynamic import, cookie fallback).
- APIs: `/api/admin/auth/login|refresh|logout|me`, `/api/admin/overview`, `/api/admin/push/device`.
- `src/server/expo-push.ts` + Expo delivery in `src/server/notifications.ts` (EXPO delivery rows,
  preferences, DeviceNotRegistered revoke); `/api/admin/push` GET returns devices; test push checks devices.
- `/api/admin/users` revokes mobile sessions on password/role/active change.
- `tests/mobile-auth.test.ts`, `tests/expo-push.test.ts` — PASS.
- Docs: `docs/NATIVE_MOBILE_ADMIN.md`.

### Plan C — Tasks 2–6 (mobile app)
- `mobile/` Expo SDK 58 + RN 0.88 + TS + Expo Router (`src/app`) + Expo Notifications/SecureStore/
  LocalAuthentication/ImagePicker/ImageManipulator + TanStack React Query (AsyncStorage persisted GET cache).
- Auth/session: `src/auth/AuthProvider.tsx`, `storage.ts` (SecureStore only), `biometrics.ts`, `api/client.ts`
  (bearer, single-flight refresh on 401, onAuthLost clears tokens + query cache).
- Screens: login, lock (biometrics), tabs Dashboard/Orders/Products/Inventory/More + order detail
  (status/payment/fulfillment/tracking/internal note/timeline), product edit/new (image camera+gallery upload
  via `/api/admin/media`), customers list/detail (notes, tags, VIP), finance, marketing & Meta Ads, drops,
  store-control, notifications (prefs, mark read, test push), automations (toggle, runs, retry), operations
  (returns/exchanges/providers read-only), settings (biometrics, push, logout).
- Push: handler + Android channels (`snake_orders`, `snake_orders_silent`), permission → Expo token →
  `POST /api/admin/push/device`, token refresh listener, logout unregister, deep-link mapping with dedupe
  and cold-start `getLastNotificationResponseAsync`.
- Config: `app.json` (name SNAKE Admin, slug snake-admin, scheme snakeadmin, package `com.snake.admin`,
  plugins incl. notifications/local-auth/image-picker), `eas.json` (development/preview APK, production AAB),
  `mobile/.gitignore`, `.env.example`, `mobile/README.md`, root `.gitignore` updated, root `tsconfig.json`
  excludes `mobile`.
- Tests: `tests/mobile-app.test.ts` (21 pure checks) PASS; `cd mobile && npx tsc --noEmit` clean;
  `npx expo export --platform android` bundled OK; `npx expo prebuild --platform android` OK.

## Not done (why)
- APK/AAB native build: `gradlew assembleRelease` failed to download Gradle 9.4.1 (download timed out;
  ~17KB/s / stalled), the local Android SDK only has platform 35 + build-tools 34 and belongs to another
  project, and NDK/CMake are absent. Cloud path: `eas build` needs an Expo account + `EXPO_PUBLIC_EAS_PROJECT_ID`.
- Real-device tests (live push in foreground/background/terminated, biometrics, tap-to-open, upload) not run:
  needs Firebase `google-services.json`, Expo project id and a physical Android device.
- `tests/finance.test.ts` still fails on pre-existing seeded DB data (unrelated).

## Verification
- `npx tsc --noEmit` clean.
- All `tests/*.test.ts` pass except pre-existing `finance.test.ts`.
- `npm run build` passes.

## Design reference applied
- New admin pages use the editorial numbered-kicker pattern ("CONTROL / 04 — OPERATIONS") and minimal
  cards/stat blocks inspired by the referenced Egyptian streetwear sites (clean product/data grid,
  strong typography, honest status labels, no generic SaaS look).
