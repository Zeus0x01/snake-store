# SNAKE Admin — Native Mobile App (Expo/React Native)

This document covers the **backend that the native app uses** (implemented) and the **native mobile app**
in `mobile/` (Expo Router client, implemented on the JS/TS side — see "Status" and `mobile/README.md`).

## Status

| Part | State |
|---|---|
| Mobile auth API (bearer tokens, refresh rotation, logout, me) | Implemented + tested (`tests/mobile-auth.test.ts`) |
| Bearer support in `requireAdminApi` (same RBAC as the web admin) | Implemented |
| `/api/admin/overview` JSON (same data as web dashboard) | Implemented |
| Push device registration/revocation `/api/admin/push/device` | Implemented |
| Expo Push delivery alongside Web Push (`src/server/expo-push.ts`) | Implemented + tested (`tests/expo-push.test.ts`) |
| `mobile/` Expo Router app (13+ screens, auth, biometrics, push client, image upload, deep links, cached reads) | Implemented — typecheck clean, bundle export, pure tests (`tests/mobile-app.test.ts`) |
| APK / AAB builds and real-device push tests | **Not verified** (needs Expo/EAS project + `EXPO_PUBLIC_EAS_PROJECT_ID`, Firebase `google-services.json`, complete Android SDK, real device) — steps in `mobile/README.md` |

## Auth flow (native)

1. `POST /api/admin/auth/login` `{ email, password, deviceId?, deviceName?, platform?, appVersion? }`
   → `{ ok, accessToken, refreshToken, expiresAt, refreshExpiresAt, admin: { id, email, name, role, permissions } }`.
2. Send `Authorization: Bearer <accessToken>` on every admin API call. `requireAdminApi` accepts bearer
   first, then falls back to the web cookie; RBAC (`permissionsFor(role)`) is identical.
3. Access tokens live 1 hour. On `401`, `POST /api/admin/auth/refresh` `{ refreshToken }` rotates **both**
   tokens. A reused/revoked refresh token is rejected (401).
4. `POST /api/admin/auth/logout` with the bearer token (optional `{ revokeAll: true }`) revokes the
   session and matching push device(s).
5. Password / role / active changes (`/api/admin/users`) and `revokeMobileSessionsForAdmin` revoke all
   mobile sessions + push devices for that admin.
6. Store tokens only in `expo-secure-store` on the device. Never store secrets in the app bundle.

## Push notifications (Expo Push)

- `POST /api/admin/push/device` `{ token, platform, deviceId?, deviceName?, appVersion? }` — validates
  `ExponentPushToken[...]` / `ExpoPushToken[...]`, encrypts the token, upserts `PushDevice`.
- `DELETE /api/admin/push/device` `{ token }` or `{ all: true }` — revokes device(s).
- `createNotification()` now delivers to active `PushDevice` rows through `https://exp.host/--/api/v2/push/send`
  (chunks of 100) in addition to Web Push. Delivery rows use `channel: 'EXPO'`, `targetKey: device.id`.
  Per-admin push preferences are respected; `force` (test push) bypasses them. Devices that Expo reports
  as `DeviceNotRegistered` are revoked automatically.
- `GET /api/admin/push` now also returns `deviceCount` and `devices` (never tokens). Test push works when
  the caller has a web subscription **or** a registered device.
- Payload data includes `url` (safe same-origin `/admin/...`) and `notificationId` so the app can deep-link.
- Server env: optional `EXPO_ACCESS_TOKEN` (if "Enhanced Security" is enabled in Expo). No Firebase
  service account is needed server-side.

## Mobile app (`mobile/`)

Expo SDK 58 · React Native 0.88 · TypeScript · Expo Router (`src/app`) · Expo Notifications · Expo SecureStore ·
Expo LocalAuthentication · Expo ImagePicker + ImageManipulator · TanStack React Query (persisted GET cache).

- Routes: login, lock (biometrics), tabs (Dashboard, Orders, Products, Inventory, More), and
  order detail, product edit/new, customers list/detail, finance, marketing & Meta Ads, drops,
  store-control, notifications, automations, operations, settings.
- Auth: `SessionProvider` owns tokens in SecureStore, restores `/auth/me` on launch, single-flight refresh on 401,
  clears cache on logout/auth loss, optional biometric gate (`snake_admin_biometric_enabled`).
- Push: `src/push/notifications.ts` (handler + Android channels `snake_orders`, `snake_orders_silent`),
  `src/push/register.ts` (permission → Expo token → `POST /api/admin/push/device`), deep-link router with
  duplicate-response dedupe, cold-start handling via `getLastNotificationResponseAsync`.
- Mutations: every order/product/inventory/store-control action calls the same admin API with bearer auth
  and waits for the server response before updating UI; nothing is persisted offline.
- Design: charcoal / bone / grey / muted moss, editorial kickers, card lists, native controls.

## Required to build and test the app on a real device (not done here)

1. `cd mobile && npx eas-cli init` (or set `EXPO_PUBLIC_EAS_PROJECT_ID`) so `extra.eas.projectId` exists — required for Expo push tokens.
2. Add Firebase `google-services.json` for package `com.snake.admin` (gitignored); upload FCM v1 credentials to Expo/EAS for standalone builds.
3. Set `EXPO_PUBLIC_API_URL` if not using the production URL (default `https://snake-store-drab.vercel.app`).
4. Build: `eas build -p android --profile preview` (APK) and `--profile production` (AAB), or local
   `npx expo prebuild --platform android` + `gradlew assembleRelease` / `bundleRelease` (see `mobile/README.md` for signing).
   The local machine's Android SDK only has platform 35 / build-tools 34 and points at another project, so a local
   release build was not completed here.
5. Real-device checklist: login/logout, session persistence, biometrics, foreground/background/terminated
   push, tap-to-open order, order status update, product edit + image upload, inventory update, finance
   read, network failure, unauthorized access, and verifying changes appear in the web admin/storefront.
