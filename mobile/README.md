# SNAKE Admin — Native Mobile App (Expo)

Native Android-first admin app for SNAKE. It is a **separate client** that talks to the existing
SNAKE backend (Next.js + Prisma). It does not contain a second backend, database, or business logic.

- Stack: React Native 0.88, Expo SDK 58, TypeScript, Expo Router, Expo Notifications, Expo SecureStore,
  Expo LocalAuthentication, Expo ImagePicker/ImageManipulator, TanStack React Query (persisted read cache).
- Design: SNAKE charcoal / bone / grey / muted moss editorial identity.
- Package: `com.snake.admin` — app version `1.0.0`.

## 1. Backend endpoints used

| Area | Endpoint |
| --- | --- |
| Login | `POST /api/admin/auth/login` → `{ tokens, admin }` |
| Refresh | `POST /api/admin/auth/refresh` → rotates access + refresh tokens |
| Logout | `POST /api/admin/auth/logout` (revokes the mobile session) |
| Session | `GET /api/admin/auth/me` → admin + permissions |
| Push device | `POST /api/admin/push/device`, `DELETE /api/admin/push/device` |
| Dashboard | `GET /api/admin/overview` |
| Orders | `GET /api/admin/orders`, `GET /api/admin/orders/:id`, `PATCH /api/admin/orders` |
| Products | `GET/POST/PATCH /api/admin/products`, `POST /api/admin/media` (multipart `file`) |
| Inventory | `GET/PATCH /api/admin/inventory` |
| Customers | `GET /api/admin/customers`, `GET/PATCH /api/admin/customers/:id` |
| Finance | `GET /api/admin/finance?period=30d` (read-only on mobile) |
| Meta Ads | `GET /api/admin/meta?period=30d` (read-only; connect/disconnect stays in web Admin) |
| Drops | `GET/PATCH /api/admin/drops` |
| Store Control | `GET/PATCH /api/admin/store-control` |
| Notifications | `GET /api/admin/notifications`, `PATCH /api/admin/notifications`, `GET/PATCH /api/admin/notifications/preferences`, `GET/POST /api/admin/push` |
| Automations | `GET/PATCH /api/admin/automations`, `GET /api/admin/automations/runs`, `POST /api/admin/automations/runs/:id/retry` |
| Operations | `GET /api/admin/returns`, `GET /api/admin/exchanges`, `GET /api/admin/shipping-providers` (read-only on mobile; full actions in web Admin) |

All mutations reuse the existing server-side authorization (`requireAdminApi` accepts `Authorization: Bearer`),
same-origin check (native requests send no `Origin`, which is allowed), rate limits, audit logs, and
transactions/idempotency from the web Admin.

## 2. Security model

- Tokens are stored **only** in `expo-secure-store` (Android Keystore / iOS Keychain). Never AsyncStorage.
- Access token lifetime 1 hour; refresh token 30 days, rotated on each refresh. Concurrent 401s share one refresh (single-flight).
- Refresh/expired/revoked → tokens cleared, cached queries cleared, user returned to Login.
- Optional biometric lock (fingerprint / face) gates app open after restore; enabling it requires a successful biometric check.
- Logout revokes the device's push registration and the mobile session on the server, and clears biometry + cache.
- No API secrets in the app bundle. Only `EXPO_PUBLIC_*` public values.
- Offline reads: only successful GET query caches persist (24h, AsyncStorage). Mutations are **never** persisted or shown as successful offline; every mutation waits for the server response.

## 3. Environment configuration

Create `mobile/.env` (gitignored):

```env
EXPO_PUBLIC_API_URL=https://snake-store-drab.vercel.app
EXPO_PUBLIC_EAS_PROJECT_ID=<your Expo project UUID>
```

- `EXPO_PUBLIC_API_URL` defaults to `https://snake-store-drab.vercel.app` when omitted.
- `EXPO_PUBLIC_EAS_PROJECT_ID` is required for real Expo push tokens (or run `npx eas-cli init` which writes `extra.eas.projectId`).
- Backend (Vercel) optional env: `EXPO_ACCESS_TOKEN` for Expo Push API enhanced security. No Firebase service account is needed server-side: the server calls the Expo Push API.

## 4. Push notification setup (Android / FCM)

1. Create an Expo project (`npx eas-cli init` in `mobile/`) and set `EXPO_PUBLIC_EAS_PROJECT_ID`.
2. Firebase: create an Android app with package `com.snake.admin`, download `google-services.json`, place it in `mobile/google-services.json` (gitignored) or upload FCM v1 credentials to Expo (`eas credentials`).
3. `npx eas-cli build --profile development --platform android` for a dev build, or build locally (section 5).
4. Notification channels are created at runtime: `snake_orders` (MAX, sound) and `snake_orders_silent` (silent). Requires Android 13+ `POST_NOTIFICATIONS` permission.
5. In the app: Settings → «تفعيل الإشعارات على هذا الجهاز» (or automatic best-effort at login). Device registration is non-blocking; if permission is denied or the project id is missing, the app shows an honest error and keeps working.
6. Tests: Notifications → «إرسال إشعار تجريبي» sends a real Expo push to the caller's devices (server records `NotificationDelivery` with channel `EXPO`).
7. Deep links: tap payloads carry safe `/admin/...` URLs; the app maps them to `/orders/:id`, `/products/:id`, `/customers/:id`, `/notifications`, `/drops`, etc. Duplicate taps are ignored. Foreground, background and terminated states are handled (terminated via `getLastNotificationResponseAsync`).

## 5. Local Android build (APK / AAB)

Requirements: Node 22, JDK 17/21, Android SDK (platform tools, build-tools, platform matching Expo SDK 58, NDK/CMake if prompted).

```bash
cd mobile
npm install
npx expo prebuild --platform android --clean   # generates android/ (gitignored)
```

Point Gradle to the SDK (or export `ANDROID_HOME`): create `mobile/android/local.properties` with `sdk.dir=C\:\\path\\to\\Android\\Sdk`.

```bash
cd mobile/android
./gradlew assembleDebug     # development build
./gradlew assembleRelease   # release APK  -> app/build/outputs/apk/release/app-release.apk
./gradlew bundleRelease     # release AAB  -> app/build/outputs/bundle/release/app-release.aab
```

Windows: use `gradlew.bat`.

### Signing (never commit keystores)

```bash
keytool -genkeypair -v -keystore mobile/credentials/snake-admin.jks -alias snake-admin -keyalg RSA -keysize 2048 -validity 10000
```

Create `mobile/credentials/keystore.properties` (gitignored) and reference it from `android/app/build.gradle`, or use EAS credentials. Keep `mobile/credentials/` and `google-services.json` out of git.

### Cloud builds (recommended when local SDK is incomplete)

```bash
cd mobile
npx eas-cli build --platform android --profile preview     # APK for direct install/testing
npx eas-cli build --platform android --profile production  # AAB for Google Play
```

## 6. Checks

```bash
cd mobile && npx tsc --noEmit            # typecheck
npx tsx tests/mobile-app.test.ts         # pure helper tests (from repo root)
cd mobile && npx expo export --platform android   # verifies the JS bundle resolves
```

## 7. Real-device test checklist (must pass before calling the app production-ready)

These require a real Android device, backend credentials, and a Firebase/Expo project. **None of the live OS push or device flows below were executed in this environment.**

- [ ] Login and logout; session persists after killing the app.
- [ ] Biometric lock on launch; biometric enable/disable in Settings.
- [ ] Push arrives in foreground, background, and with the app terminated.
- [ ] Tapping a push opens the related order (or screen) once.
- [ ] Token refresh after 1hour; logout revokes device and session.
- [ ] Update order status (and payment confirm/reject) → reflected in web Admin.
- [ ] Edit a product, upload a camera/gallery image → reflected in web Admin + storefront.
- [ ] Update inventory → reflected in web Admin stock and order availability.
- [ ] View Finance and Marketing data (matches web Admin).
- [ ] Network failure: read-only cache still visible, mutations show error (never fake success).
- [ ] Unauthorized: revoked session / missing permission → 401/403 handling and Login redirect.

## 8. Known limitations / pending

- Live push delivery was verified only at the unit/type level here. Real FCM delivery needs `google-services.json` + Expo project id + real device.
- Operations (returns/exchanges/shipping providers) and Automations are read/limited on mobile; full creation flows stay in the web Admin.
- Store Control scheduling (future transitions) stays in the web Admin.
- Product edit screen loads the product from the admin list endpoint (page size 100); catalogs larger than 100 products need a dedicated GET-by-id endpoint (not added to avoid changing the existing API).
- Image uploads are resized to ≤1600px JPEG; the server's media endpoint enforces 4MB and the product image field allows up to 3M chars (data URL).
