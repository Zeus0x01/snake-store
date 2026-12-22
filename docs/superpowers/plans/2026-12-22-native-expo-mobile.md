# SNAKE Admin Native Expo Mobile App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a separate React Native/Expo Android-first admin app that reuses the SNAKE backend APIs, with bearer auth, secure token storage, biometrics, Expo push notifications, deep links, image upload, offline read caching, and APK/AAB build documentation.

**Architecture:** Add a `mobile/` Expo Router TypeScript project with a typed API client, React Query cache persistence, SecureStore session storage, LocalAuthentication gate, Expo Notifications, and ImagePicker/ImageManipulator. Add additive backend mobile session + push device endpoints and Expo Push delivery alongside existing cookie/Web Push flows.

**Tech Stack:** Expo (latest stable SDK compatible with Node 22 and installed Android SDK), Expo Router, TypeScript, `@tanstack/react-query`, `@tanstack/query-async-storage-persister`, `expo-secure-store`, `expo-local-authentication`, `expo-notifications`, `expo-image-picker`, `expo-image-manipulator`, `expo-constants`, `expo-linking`, `expo-status-bar`, `expo-device`, `expo-application`, `react-native-safe-area-context`, `react-native-screens`, `@react-native-async-storage/async-storage`, existing Next.js/Prisma backend.

**Spec:** `docs/superpowers/specs/2026-12-22-snake-commerce-os-native-mobile-design.md`

## Global Constraints

- Do not delete or break the existing PWA, Web Push, web Admin, or desktop storefront.
- Reuse existing admin APIs/business logic/permissions; add only missing endpoints (mobile auth/session, overview, push device, finance JSON reports if needed).
- No API secrets in the app bundle; no service-account JSON in the app; tokens only in SecureStore.
- Push payloads must remain PII-free and use safe same-origin `/admin` URLs; dedupe/revoke/preferences preserved.
- Do not claim live OS push works until real-device testing confirms it; report credential/device-dependent items honestly.
- Native UI follows SNAKE charcoal/bone/grey/muted moss identity; Android phones first, iOS-compatible architecture.
- All mutations must wait for server confirmation; never show offline financial/inventory mutations as successful.
- Use existing root `npm` workspace for backend; keep `mobile/` dependencies separate and gitignore build artifacts/signing keys/google-services.json.

## Review Focus

- Bearer auth must use the same RBAC checks as cookie auth and be revoked on logout/password/role/deactivation.
- Refresh rotation must reject reused/revoked/expired tokens and never store tokens in AsyncStorage.
- Push registration must not fail login when notification permission is denied; token refresh/logout must update/revoke server devices.
- Notification taps must deep-link correctly in foreground/background/terminated states without duplicating navigation.
- Mobile image uploads must respect existing size/type validation and authenticated APIs.

---

### Task 1: Mobile auth, overview endpoint, push device APIs, and Expo push delivery backend

**Files:**
- Create: `src/server/mobile-auth.ts`
- Create: `src/app/api/admin/auth/login/route.ts`
- Create: `src/app/api/admin/auth/refresh/route.ts`
- Create: `src/app/api/admin/auth/logout/route.ts`
- Create: `src/app/api/admin/auth/me/route.ts`
- Create: `src/app/api/admin/overview/route.ts`
- Create: `src/app/api/admin/push/device/route.ts`
- Create: `src/server/expo-push.ts`
- Modify: `src/lib/auth.ts` (`requireAdminApi` accepts Bearer access token in addition to cookie; keep cookie behavior)
- Modify: `src/lib/sessions.ts` / password/role/deactivation revoke mobile sessions where admin sessions are revoked
- Modify: `src/server/notifications.ts` (deliver Expo push alongside Web Push; preferences/dedupe/revocation; test push checks devices; add safe data `screen` mapping maybe derived)
- Modify: `src/app/api/admin/push/route.ts` (status/test/device summary)
- Modify: `src/app/api/admin/finance/reports/route.ts` or add JSON format support for mobile reports
- Test: `tests/mobile-auth.test.ts`, `tests/expo-push.test.ts`

**Interfaces:**
- `src/server/mobile-auth.ts`:
  - `export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;` (1h), `REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;`
  - `export async function loginMobile(input: { email: string; password: string; deviceId?: string; deviceName?: string; platform?: string; appVersion?: string }): Promise<{ accessToken: string; refreshToken: string; expiresAt: string; refreshExpiresAt: string; admin: { id: string; email: string; name: string; role: string; permissions: string[] } }>` — same credential verification/lockout/bootstrap behavior as web login; reject inactive; create `MobileSession` with SHA-256 hashes; audit `MOBILE_LOGIN`.
  - `export async function refreshMobile(refreshToken: string): Promise<...same tokens/admin...>` — rotate both tokens atomically, reject expired/revoked, old refresh token invalid; audit `MOBILE_TOKEN_REFRESHED`? (avoid noisy audit or log only failures).
  - `export async function logoutMobile(accessToken: string, opts?: { deviceId?: string; revokeAll?: boolean }): Promise<void>` — revoke current session (and all sessions/devices if revokeAll), unregister matching push devices; audit `MOBILE_LOGOUT`.
  - `export async function getMobileSessionFromBearer(authHeader: string | null): Promise<{ admin: AdminUser; permissions: string[]; sessionId: string } | null>` — hash token, find active non-revoked non-expired `MobileSession`, active admin, update lastSeenAt throttled; used by `requireAdminApi`.
  - `export async function revokeMobileSessionsForAdmin(adminId: string, opts?: { exceptSessionId?: string }): Promise<void>` — used on password/role/deactivation; also revoke push devices.
- `src/lib/auth.ts`: `requireAdminApi(permission)` checks `Authorization: Bearer` first; if valid bearer, skip cookie; else existing cookie session. Returns admin + session metadata same shape (`id/email/name/role`), permissions computed via existing `permissionsForRole`. `requireAdminPage` unchanged. Add `getAdminApiSession()` helper if needed.
- Auth API routes:
  - `POST /api/admin/auth/login` public-ish rate-limited (10/15min/IP + email key): body zod `{email, password, deviceId?, deviceName?, platform?, appVersion?}`; returns `{ok:true, ...tokens, admin}`; 401 generic invalid credentials; 423 locked/rate-limited consistent with web.
  - `POST /api/admin/auth/refresh`: `{refreshToken}`; returns new tokens/admin; 401 on invalid.
  - `POST /api/admin/auth/logout`: requires Bearer or cookie; revokes session/devices; returns `{ok:true}`; origin check allowed for native no-Origin.
  - `GET /api/admin/auth/me`: Bearer/cookie; returns `{ok:true, admin:{id,email,name,role}, permissions, session:{expiresAt?, deviceId?, platform?}}`.
- `/api/admin/overview`: GET requires `overview.view`; reuse existing dashboard data function used by `/admin` page (`src/server/analytics.ts` or page data loader) and return JSON `{ok:true, ...}` with revenue/orders/status counts/notifications/low stock/recent orders; do not duplicate calculations.
- Push devices:
  - `src/server/expo-push.ts`: `export function isExpoPushToken(token: string): boolean` (regex `^(ExponentPushToken|ExpoPushToken)\\[[A-Za-z0-9_-]+\\]$`); `export function buildExpoPushMessage(input: { token: string; title: string; body: string; data?: Record<string, unknown>; sound?: boolean; channelId?: string }): ExpoPushMessage` with `to,title,body,data,sound: sound ? 'default' : undefined, channelId: sound ? 'snake_orders' : 'snake_orders_silent', priority:'high'`; `export async function sendExpoPushMessages(messages: ExpoPushMessage[]): Promise<Array<{ ok: boolean; id?: string; error?: string; deviceNotRegistered?: boolean }>>` chunk 100 POST `https://exp.host/--/api/v2/push/send` with headers `Accept: application/json`, `Content-Type: application/json`, optional `Authorization: Bearer ${EXPO_ACCESS_TOKEN}` when env set; parse `data[].status/id/message/details.error`; never log tokens.
  - `/api/admin/push/device`: POST requires auth (any admin) + origin + rate limit 30/10min: body `{token, platform?: 'ANDROID'|'IOS', deviceId?, deviceName?, appVersion?}`; validate token; encrypt with `encryptSecret`; upsert `PushDevice` by tokenHash (SHA-256), link to admin, clear revokedAt, update lastSeenAt; audit `PUSH_DEVICE_REGISTERED`; return `{ok:true, id}` (never token). DELETE `{token?}` or `{all?:true}` revoke matching/all devices for admin; audit `PUSH_DEVICE_REVOKED`.
  - `src/server/notifications.ts`: in push delivery step, load active `PushDevice` rows for recipient admins (existing recipient model: notification preferences apply per admin; if notifications are global, deliver to all active admins with preference enabled for category/event; follow existing web push logic exactly), build safe messages from existing safe payload title/body/data/url (PII-free), send via `sendExpoPushMessages`, create `NotificationDelivery` with `channel: 'EXPO'`, `status: 'SENT'|'FAILED'`, dedupe unique per notification/admin/device? Use unique key including device id in metadata or per notification/channel/dedupe; on `deviceNotRegistered` revoke device (`revokedAt`) and log `PUSH_DEVICE_AUTO_REVOKED`; failures must not fail core notification creation. Existing `NotificationDelivery` schema may need `deviceId`? Add `recipientDeviceId String?` in schema if needed (additive; if added, update plan Task 1 schema check? We can add field in this task with `npx prisma db push`).
  - Existing `/api/admin/push` GET returns `{ok:true, webPushConfigured, deviceCount, devices:[{id,platform,deviceName,lastSeenAt,enabled}]}` (never tokens); test action sends to caller's web subs and active devices; requires caller only.
  - Finance reports: allow `format=json` (or `Accept: application/json`) on existing reports route returning report arrays/columns/totals already computed by finance server functions; keep CSV/XLS behavior unchanged.
- [ ] **Step 1: Write tests** `tests/mobile-auth.test.ts` (token hash/session helpers, bearer parse, refresh rotation/revocation using DB test records + cleanup, permission parity owner/manager/staff), `tests/expo-push.test.ts` (token regex, message shape/sound/channel/data, chunking, mock fetch ticket success/error/DeviceNotRegistered, safe payload no PII). Run fail.
- [ ] **Step 2: Implement mobile auth/session + bearer support + routes + overview + device API + Expo push integration + finance JSON.** Run tests.
- [ ] **Step 3: Run `npm test`, `npx tsc --noEmit`; commit** (`feat: add mobile bearer auth and expo push backend`).

### Task 2: Expo app scaffold, design system, auth/session client, biometric gate, navigation shell

**Files:**
- Create: `mobile/` Expo project (`package.json`, `app.json`, `tsconfig.json`, `babel.config.js`, `metro.config.js` if needed, `.gitignore`, `README.md`, `app/_layout.tsx`, `app/(auth)/login.tsx`, `app/(app)/_layout.tsx`, route files)
- Create: `mobile/src/theme.ts`, `mobile/src/api/client.ts`, `mobile/src/auth/storage.ts`, `mobile/src/auth/AuthProvider.tsx`, `mobile/src/auth/biometrics.ts`, `mobile/src/components/*` (Button, Input, Card, Screen, EmptyState, ErrorState, Skeleton, Badge, Header)
- Create: `mobile/src/query/client.ts`
- Modify: root `.gitignore` (ignore `mobile/node_modules`, `.expo`, `android/`, `ios/`, `*.apk`, `*.aab`, `google-services.json`, keystores if not already covered)
- Test: `mobile/tests/*.test.ts` (or root `tests/mobile-app.test.ts` with tsx testing pure client/token helpers)
- Note: choose Expo SDK version compatible with Node 22 and available Android SDK (check `npm view expo version` and `npx expo install --check`); do not downgrade root Next.js dependencies.

**Interfaces:**
- Expo config: name `SNAKE Admin`, slug `snake-admin`, scheme `snakeadmin`, android package `com.snake.admin`, version `1.0.0`, orientation portrait, userInterfaceStyle light/dark? Decision: light editorial bone/charcoal with status bar dark; adaptive icon/splash from existing `public/icons/admin-512.png` copied/generated into `mobile/assets/`; `plugins`: `expo-router`, `expo-secure-store`, `expo-notifications` (android icon/color `#1f1f1d`, channels created at runtime), `expo-local-authentication`, `expo-image-picker` (camera/gallery permission strings), `expo-build-properties` if needed; `extra.apiUrl` default `https://snake-store-drab.vercel.app` (override via `EXPO_PUBLIC_API_URL`).
- `mobile/src/theme.ts`: colors `charcoal '#1f1f1d'`, `bone '#f4f1ea'`, `grey '#8a877f'`, `moss '#6b7a5a'`, `danger '#a33a2b'`, `white '#ffffff'`, spacing/radius/type scale matching admin editorial identity.
- `mobile/src/api/client.ts`:
  - `export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://snake-store-drab.vercel.app';`
  - `export class ApiError extends Error { status: number; code?: string; }`
  - `export function createApiClient(deps: { getTokens: () => Promise<Tokens | null>; setTokens: (tokens: Tokens | null) => Promise<void>; onAuthLost: () => void }): { get<T>(path: string): Promise<T>; post<T>(path: string, body?: unknown): Promise<T>; patch<T>(path: string, body?: unknown): Promise<T>; delete<T>(path: string, body?: unknown): Promise<T>; upload<T>(path: string, formData: FormData): Promise<T>; }`
  - On 401: single refresh attempt via `/api/admin/auth/refresh` using refresh token; serialize concurrent refresh with shared promise; if refresh fails clear tokens and call `onAuthLost`; retry original request once. Do not send cookies; set `Authorization: Bearer`.
  - `mobile/src/auth/storage.ts`: `Tokens = { accessToken: string; refreshToken: string; expiresAt: string; refreshExpiresAt: string }`; `saveTokens`, `loadTokens`, `clearTokens` via `expo-secure-store` keys `snake_admin_tokens`, `snake_admin_biometric_enabled`; never AsyncStorage.
  - `mobile/src/auth/AuthProvider.tsx`: React context `{ status: 'loading'|'unauthenticated'|'locked'|'authenticated', admin, permissions, login(email,password), logout(), unlockWithBiometrics(), enableBiometrics(), disableBiometrics(), hasPermission(perm) }`; on launch load tokens -> call `/api/admin/auth/me` -> if biometric enabled + supported + enrolled show locked until LocalAuthentication success; if unsupported keep unlocked/allow disable; on 401 clear tokens; logout calls `/api/admin/auth/logout` best-effort + unregister push device + clear tokens; session expiry handled by API client.
  - Biometric helper: `isBiometricAvailable()` checks `hasHardwareAsync` + `isEnrolledAsync`; `authenticateBiometric()` calls `authenticateAsync({promptMessage:'Unlock SNAKE Admin', disableDeviceFallback:false})`.
- Query client `mobile/src/query/client.ts`: `QueryClient` default `staleTime 30s`, retry 1; persisted read-only cache using AsyncStorage persister; never persist mutation cache (persist only queries with `meta.persist !== false`; clear on logout).
- Navigation:
  - Root `app/_layout.tsx` wraps SafeAreaProvider + QueryClientProvider + AuthProvider + StatusBar; redirects based on auth status; `Stack` routes.
  - `app/(auth)/login.tsx`: editorial charcoal/bone login screen, email/password native inputs, keyboard avoiding, loading/error, server URL hint (no editable secret), biometric unlock if locked state.
  - `app/(app)/_layout.tsx`: Tabs (Dashboard, Orders, Products, More) or Stack with bottom tabs; role/permission-aware visible tabs; More screen lists all modules (Inventory, Customers, Finance, Marketing & Meta, Drops & Releases, Store Control, Notifications, Automations, Operations, Settings, Logout); nested Stack for detail routes; deep-link friendly paths `/orders/[id]`, `/products/[id]`, etc.
- Pure helper tests: token parse/expiry/refresh single-flight logic, permission gating, route visibility map, theme values; run with root `npx tsx tests/mobile-app.test.ts` or `mobile` test script.
- [ ] **Step 1: Scaffold `mobile/` with `npx create-expo-app@latest mobile --template blank-typescript` or manual package/config; install compatible dependencies via `npx expo install`; copy assets.**
- [ ] **Step 2: Implement theme/components/api/auth/biometric/navigation shell; write and run tests + `npx tsc --noEmit` in `mobile/`.**
- [ ] **Step 3: Commit** (`feat: scaffold native expo admin app`).

### Task 3: Native screens — Dashboard, Orders, Order Details, Notifications, Settings

**Files:**
- Create: `mobile/app/(app)/index.tsx` (Dashboard), `orders/index.tsx`, `orders/[id].tsx`, `notifications.tsx`, `settings.tsx`, `more.tsx`
- Create: `mobile/src/features/dashboard/*`, `orders/*`, `notifications/*`, `settings/*` hooks/components
- Create: `mobile/src/features/orders/OrderCard.tsx`, `OrderStatusSheet.tsx`, `OrderActions.tsx`
- Modify: `mobile/src/api/types.ts`
- Test: `mobile/tests/orders.test.ts` or root `tests/mobile-orders.test.ts` (pure filters/transition helpers/formatting)

**Interfaces:**
- Dashboard: GET `/api/admin/overview` via React Query; pull-to-refresh; KPI cards (revenue, orders, pending payment, low stock), recent orders, notifications unread summary; permission `overview.view`; loading skeleton/error/empty.
- Orders list: GET `/api/admin/orders?search=&status=&paymentStatus=&page=&pageSize=20` (reuse existing response shape; adapt if needed); search input debounced; filter chips; FlatList with RefreshControl + infinite scroll; card shows order number, customer, total, status/payment badges, risk badge if present; tap -> `/orders/[id]`.
- Order Details: GET `/api/admin/orders/[id]`; sections customer/shipping/items/totals/payment/timeline/notes/risk; actions respecting role/permissions and existing server rules:
  - status/fulfillment update via PATCH `/api/admin/orders/[id]` (existing body shape; inspect route); payment verify/reject via existing payment endpoints; add note; cancel with reason; refund via existing refund endpoint where permitted; print/share label via `/api/admin/orders/[id]/label` (open in browser/Linking or WebView? Use `expo-web-browser` optional; simpler open URL with token? Label route requires auth cookie/bearer; fetch HTML with bearer and show in `react-native-webview`? Add `react-native-webview` or copy HTML? Decision: use `expo-print`? Simpler add endpoint support `?token=` not safe. Use `expo-web-browser` cannot set bearer; instead fetch label HTML with bearer and render via `react-native-webview` if installed; or share/download? Plan: add `react-native-webview` to show fetched HTML and `expo-print`/Sharing not required; or display label preview in WebView with source={{html}}. Choose `react-native-webview` via `npx expo install react-native-webview`.)
  - Actions use React Query mutations; wait for server response, then invalidate queries and show success/error; no optimistic inventory/financial state.
- Notifications: GET `/api/admin/push` + existing notifications API (`/api/admin/notifications` inspect route; reuse) list, mark read, preferences toggles via existing preferences endpoint, test push button (caller only) with status; permission gate; push permission/token registration shown in Settings/Notifications.
- Settings: admin profile/role/permissions display, API URL display, biometric toggle (calls AuthProvider), notification permission status, register/unregister push device, logout with confirm, app version; about/build info.
- All screens use shared components, safe areas, KeyboardAvoidingView for forms, pull-to-refresh, loading/error/empty states.
- [ ] **Step 1: Write pure tests for order list formatting/filter params, status transition/action availability by permission, notification preference mapping. Run fail.**
- [ ] **Step 2: Implement screens/hooks/mutations; run tests and `npx tsc --noEmit` in `mobile/`.**
- [ ] **Step 3: Commit** (`feat: add native dashboard orders notifications settings`).

### Task 4: Native screens — Products, Inventory, Customers, Finance, Marketing, Drops, Store Control, Automations/Operations

**Files:**
- Create routes under `mobile/app/(app)/`: `products/index.tsx`, `products/[id].tsx`, `products/new.tsx` (or edit screen), `inventory.tsx`, `customers/index.tsx`, `customers/[id].tsx`, `finance.tsx`, `marketing.tsx`, `drops.tsx`, `store-control.tsx`, `automations.tsx`, `operations.tsx`
- Create feature hooks/components under `mobile/src/features/*`
- Create `mobile/src/features/media/upload.ts` using ImagePicker/ImageManipulator
- Test: pure tests for product form validation, effective price/size selection, finance summary formatting, image upload form builder.

**Interfaces:**
- Products list: GET `/api/admin/products`; search; cards with image, name, price, status, stock total; create/edit screen with fields name/slug/description/price/compareAt/cost/category/status/drop assignment/active/lowStockLimit, sizes grid (size, quantity, priceOverride, costOverride), image picker (camera/gallery), upload via existing `/api/admin/media` multipart with bearer; create/PATCH via existing `/api/admin/products`; preserve existing product IDs/SKUs on edit; duplicate/bulk actions optional if mobile-friendly (at least duplicate button using `/api/admin/products/bulk`).
- Inventory: GET `/api/admin/inventory`; low-stock filter; per-size adjust set/adjust with reason via existing `/api/admin/inventory` PATCH; wait for server; refresh; show valuation/low stock count.
- Customers: GET `/api/admin/customers`; search/segment filter; cards with LTV/risk/tags; detail GET `/api/admin/customers/[id]`; add/edit/delete note, edit tags/vipOverride via PATCH; show risk factors advisory.
- Finance: GET `/api/admin/finance` dashboard summary (existing JSON shape) + reports via `?format=json` if available; period selector; cards/rows; read-only on mobile for financial mutations? Requirement "Viewing Finance data" — read-only is acceptable; show expenses/report summary; no destructive financial writes.
- Marketing & Meta Ads: GET `/api/admin/marketing` existing shape; show connection status, pixel/CAPI status, last sync/errors, sync action if existing endpoint supports (POST same as web) and link/note for OAuth connect (open external browser via `expo-web-browser` to web admin marketing page); no duplicate OAuth.
- Drops & Releases: GET `/api/admin/drops`; cards with lifecycle status/release dates; PATCH status/launch/close/archive using existing admin drops API (from Plan A) with permission `drops.manage`; access code creation if API available; show scheduled task info.
- Store Control: GET/PATCH `/api/admin/store-control` (from Plan A); mode cards/buttons, checkout toggle, password set/clear, custom page text fields, schedule transition form; confirmation for emergency/offline; permission `store.control`.
- Automations/Operations: read/list/retry/enable where APIs exist from Plan B (Automations rules/runs + Operations returns/exchanges/shipping providers); create simple automation rule if manageable; otherwise list/detail/actions with permission gates. Keep scope operational and reuse APIs.
- Image upload helper: `pickImage({source:'camera'|'library'})`, compress/resize via ImageManipulator (max width 1600, JPEG quality 0.8, ensure <=4MB), build FormData `file` field matching existing media upload route; return media asset; handle permission denied errors.
- [ ] **Step 1: Write pure tests for form validation/upload builder/format helpers. Run fail.**
- [ ] **Step 2: Implement screens/hooks; run tests and `npx tsc --noEmit` in `mobile/`.**
- [ ] **Step 3: Commit** (`feat: add native commerce management screens`).

### Task 5: Push notifications client, deep linking, offline read cache, and device flow verification

**Files:**
- Create: `mobile/src/push/register.ts`, `mobile/src/push/notifications.ts`, `mobile/src/push/linking.ts`
- Modify: `mobile/app/_layout.tsx`, `mobile/app/(app)/_layout.tsx`, `mobile/src/auth/AuthProvider.tsx`, `mobile/app/(app)/settings.tsx`, `mobile/app/(app)/notifications.tsx`
- Create: `mobile/tests/push-linking.test.ts` or root `tests/mobile-push-client.test.ts`
- Modify: `mobile/README.md`

**Interfaces:**
- `mobile/src/push/notifications.ts`:
  - `export function configureNotificationHandler(): void` — foreground `setNotificationHandler` shows banner/list/sound; creates Android channels `snake_orders` (importance MAX, sound default) and `snake_orders_silent` (importance DEFAULT, no sound) via `setNotificationChannelAsync`.
  - `export async function ensureAndroidChannels(): Promise<void>`
- `mobile/src/push/register.ts`:
  - `export async function requestAndGetExpoPushToken(): Promise<{ token: string | null; error?: string }>` — check `Device.isDevice`, permissions (`getPermissionsAsync`/`requestPermissionsAsync`), projectId from `Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId`; if missing return error `'missing-project-id'` (do not crash login); call `Notifications.getExpoPushTokenAsync({ projectId })`; Android channel set; return token.
  - `export async function registerPushDevice(api, opts): Promise<{ ok: boolean; error?: string }>` — POST `/api/admin/push/device` with token/platform/deviceId/deviceName/appVersion; best-effort on login/app start when authenticated; never block login.
  - `export async function unregisterPushDevice(api): Promise<void>` — DELETE `/api/admin/push/device` with token/all; called on logout.
  - Token refresh: `Notifications.addPushTokenListener` -> re-register new token; if old token changed, register new (server upserts); unregister old if possible.
- `mobile/src/push/linking.ts`:
  - `export function notificationToRoute(data: unknown): string | null` — map safe server data `{url:'/admin/orders/<id>', screen?, id?}` to app route: `/admin/orders/:id` -> `/orders/:id`; `/admin/products/:id` -> `/products/:id`; `/admin/customers/:id` -> `/customers/:id`; `/admin/notifications` -> `/notifications`; `/admin/drops` -> `/drops`; `/admin/store-control` -> `/store-control`; fallback `/notifications`; reject external URLs/unknown paths.
  - `export function extractNotificationResponseData(response): unknown` safe extraction.
- Wiring:
  - Root layout calls `configureNotificationHandler`/`ensureAndroidChannels`; when authenticated, `Notifications.addNotificationResponseReceivedListener` + `Notifications.getLastNotificationResponseAsync()` (cold start, clear after handling) route via `router.push`; avoid duplicate handling same response id; foreground local behavior.
  - AuthProvider after login/session restore (if notifications permission already granted or user enables in Settings) calls `registerPushDevice`; on logout calls `unregisterPushDevice`; token refresh listener active while authenticated.
  - Settings shows push permission status, token registration status (not token), enable/register button, unregister button, and honest `missing-project-id`/permission error.
  - Offline read cache: persist only GET query cache with AsyncStorage; mutations not persisted; on app start show cached read data with stale indicator; pull-to-refresh revalidates; never mark offline mutation successful.
- [ ] **Step 1: Write pure tests** for `notificationToRoute` mapping/rejection, payload extraction, duplicate response handling helper, permission/registration state helpers. Run fail.
- [ ] **Step 2: Implement push registration/listeners/deep linking/settings/offline persistence; run tests and `npx tsc --noEmit` in `mobile/`.**
- [ ] **Step 3: Document required Expo/Firebase setup; commit** (`feat: wire native push and deep links`).

### Task 6: Android build configuration, APK/AAB builds, docs, and verification

**Files:**
- Create: `mobile/README.md` (setup, env, Expo project/Firebase config, build commands, troubleshooting, testing checklist)
- Create: `mobile/eas.json` (development/preview/production profiles; Android buildType apk for preview, app-bundle for production)
- Create: `docs/NATIVE_MOBILE_ADMIN.md` (backend endpoints, auth flow, push setup, build/release, security notes, known limitations)
- Modify: root `.gitignore` for mobile artifacts/keystores/google-services.json if not covered
- Generate (if credentials/SDK available): `mobile/android/` via `npx expo prebuild --platform android`; signed release APK/AAB artifacts under `dist/` or `mobile/dist/` (gitignored? deliverable path documented; do not commit secrets/keystores)
- Test: build/verification scripts and manual checklist in docs

**Interfaces:**
- `mobile/eas.json`: `cli.appVersionSource: "local"` or remote consistent; preview profile `android.buildType: "apk"`, production `android.buildType: "app-bundle"`.
- Build process:
  1. `cd mobile && npm install && npx expo-doctor` / `npx expo install --check`.
  2. Configure `EXPO_PUBLIC_API_URL` (default production URL), `EXPO_PUBLIC_EAS_PROJECT_ID` / app.json `extra.eas.projectId`, and `android/app/google-services.json` for FCM push (gitignored). If credentials absent, build non-push APK still works but report push pending.
  3. Local prebuild `npx expo prebuild --platform android --clean`; set `ANDROID_HOME` to available SDK; ensure `android/local.properties` sdk.dir; Gradle wrapper from prebuild.
  4. Debug/dev build: `cd android && ./gradlew assembleDebug` (Windows `gradlew.bat`). Release APK: generate local keystore via `keytool` (gitignored under `mobile/credentials/`), configure `android/gradle.properties`/`key.properties` (gitignored), `gradlew assembleRelease`; AAB `gradlew bundleRelease`. Copy outputs to `dist/SNAKE-Admin-1.0.0.apk` / `.aab`; verify with `apksigner verify --verbose` and `aapt dump badging` (package `com.snake.admin`, version 1.0.0, min/target SDK). If local build fails due missing SDK platform/build-tools, install via `sdkmanager` or use `npx eas-cli build` when authenticated; report exact blocker honestly.
- `docs/NATIVE_MOBILE_ADMIN.md` includes:
  - Backend env: `EXPO_ACCESS_TOKEN` optional, `CRON_SECRET`, existing auth/DB env; no Firebase service account needed on server because Expo Push API handles delivery.
  - Mobile env: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_EAS_PROJECT_ID`; Firebase `google-services.json` from Firebase project for Android FCM; EAS credentials/FCM v1 service account uploaded to Expo if using Expo push in standalone builds; Android package `com.snake.admin`; signing keystore steps; never commit secrets.
  - Test checklist covering all user-required items: login/logout, session persistence, foreground/background/terminated push, tap-to-order, order status edit, product edit, inventory update, finance view, biometrics, network failure, unauthorized access, web/storefront reflection; mark which were executed and which remain pending due credentials/device.
- [ ] **Step 1: Add README/eas/docs/.gitignore updates.**
- [ ] **Step 2: Run `npx expo-doctor`, `npx tsc --noEmit` in mobile, and attempt prebuild + debug/release builds with available SDK; capture exact outputs.**
- [ ] **Step 3: Verify APK/AAB if produced (signature/package/version); run final root tests/typecheck/build; commit** (`docs: add native mobile build and setup guide` / `build: configure android release`).
