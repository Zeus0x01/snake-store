# Payment Automation: InstaPay → Telegram Screenshot → OCR Verification

Date: 2026-12-24
Status: Approved (2026-12-24)
Branch: `feat/commerce-os-native` (working tree also has unrelated parallel storefront work; this feature must be committed separately)

## Intent

Turn the InstaPay payment step into an automated, verifiable workflow without touching the
Belghamdi n8n instance:

1. Customer chooses InstaPay at checkout → order is created as today (`AWAITING_PAYMENT`,
   `UNPAID`) → order page guides them to pay via InstaPay and open the dedicated SNAKE
   Telegram bot `@SNAKE0x01_BOT` via a per-order deep link.
2. The bot receives the customer's transfer screenshot, downloads it, stores it as the
   payment proof, and runs local OCR.
3. OCR checks three things against the order: **amount**, **recipient**, **date**.
   - All three match → payment auto-verified → order becomes a real confirmed order on the
     dashboard (`paymentStatus = PAID`, `status = CONFIRMED`) and the customer is told so.
   - Anything missing/mismatched/uncertain → payment is marked "paid provisionally"
     (`paymentStatus = UNDER_VERIFICATION`) and the admin approves with one tap in the
     existing order detail screen (Telegram also notifies the admin chat).
4. Cash on Delivery already creates a `PLACED`/`UNPAID` order that appears directly on the
   dashboard Orders page. No behavior change; add a regression check so it stays that way.

Why now: the user wants InstaPay orders to stop depending on manual screenshot review while
keeping a human confirmation path for anything OCR cannot prove.

## Goals

- Real Telegram bot intake using the new dedicated bot `@SNAKE0x01_BOT` (token supplied by
  the user; stored only in local `.env` and Vercel env, never committed or logged).
- Deep link `https://t.me/SNAKE0x01_BOT?start=<token>` created per InstaPay order.
- Bot conversation: `/start <token>` links chat to order; customer sends screenshot
  (photo or image document); bot replies at each step.
- Local OCR in the SNAKE app (tesseract.js, Arabic + English), no external OCR/API key.
- Strict auto-verify rule: amount AND recipient AND date must all match; otherwise
  `UNDER_VERIFICATION` + one-tap admin confirmation in order detail.
- Honest customer messaging: never tell the customer "paid" unless verified.
- Keep existing web proof upload working (routed through the same verification rules).
- Keep COD direct dashboard listing unchanged.
- Keep everything additive: no duplicate order/payment engine, no changes to Belghamdi n8n
  workflows, PWA/Web Push/storefront untouched.

## Non-goals

- No InstaPay API/IPN integration (not publicly available for personal handles).
- No true InstaPay deep-link with prefilled amount. Current `INSTAPAY_URL` is an InstaPay
  handle (`name@instapay`), so the order page shows the handle + copy button. If
  `INSTAPAY_URL` is later changed to an `https://` payment link, the order page shows an
  "Open InstaPay" button that opens it. Both paths are handled by the same config helper.
- No n8n workflows or credentials modified; the Belghamdi bot/instance stays untouched.
- No admin Telegram inline callback buttons in v1; admin gets a Telegram notification with
  an "Open order" URL button and confirms in the existing order detail screen (already a
  single tap).
- No native mobile app work in this feature (separate Plan C).

## Constraints

- Next.js 15.5 App Router, Prisma + Neon Postgres, existing auth/RBAC, existing
  `PaymentSubmission` + `MediaAsset` + `validateImageBuffer` (`src/lib/image-validation.ts`,
  4MB max), existing rate limiter (`rateLimit`), existing `updateOrder` transitions
  (`AWAITING_PAYMENT|PLACED` → `CONFIRMED` when payment becomes `PAID`).
- Telegram Bot API requires a single webhook per bot; the new bot is dedicated to SNAKE so
  there is no conflict. Webhook must be registered after production deploy via
  `setWebhook` with `secret_token`.
- Vercel serverless execution limits: OCR runs inline in the webhook handler
  (`maxDuration = 60`). The bot first sends "جاري التحقق..." so the customer sees progress
  even if OCR is slow; OCR failure/timeout never loses the proof — it falls back to
  `UNDER_VERIFICATION` for manual review. Handler is idempotent per Telegram message.
- Secret handling: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` only from env, never
  echoed in logs/responses/UI, never committed. Token shared in chat should be rotated from
  BotFather after go-live.
- Existing uncommitted parallel work in the repo must not be staged with this feature.

## Approaches considered

1. **n8n owns Telegram intake** using the existing Belghamdi bot credential, temporarily
   deactivating Belghamdi workflows. Rejected: the user chose a dedicated new bot; also
   would pause another production project and split verification logic across systems.
2. **SNAKE app owns Telegram directly (chosen)** — new bot `@SNAKE0x01_BOT`, webhook route
   inside Next.js, Bot API helpers in-app, OCR + order verification in the same transaction
   boundary as existing order code. Single codebase, testable, no n8n dependency.
3. **Keep web upload only, add OCR there, no bot conversation.** Rejected: user explicitly
   wants the customer to be asked on Telegram to send the screenshot there.

Chosen: approach 2, with the existing web upload form kept as an alternative path and run
through the same OCR evaluation.

## Design

### 1. Data model (additive, Prisma)

New model:

```prisma
model TelegramOrderLink {
  id        String    @id @default(cuid())
  token     String    @unique
  orderId   String
  order     Order     @relation(fields: [orderId], references: [id], onDelete: Cascade)
  chatId    String?
  state     String    @default("PENDING") // PENDING | LINKED | RECEIVED | AUTO_VERIFIED | NEEDS_REVIEW
  expiresAt DateTime
  linkedAt  DateTime?
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt

  @@index([orderId])
  @@index([chatId])
}
```

Add `telegramLinks TelegramOrderLink[]` to `Order`.

Extensions to `PaymentSubmission` (existing model):

- `source String @default("WEB")` — `WEB` | `TELEGRAM`
- `telegramChatId String?`
- `telegramMessageId String?`
- `telegramUpdateKey String? @unique` — `tg:<chatId>:<messageId>` (idempotency + non-null
  unique; historical WEB rows stay null)
- `ocrSummary Json?` — parsed fields + checks + decision + reason + confidence (not raw
  OCR text; raw text is not stored)
- `autoVerified Boolean @default(false)`

Token: `crypto.randomBytes(18).toString('base64url')` (24 chars, fits Telegram's 64-char
`start` payload, charset `[A-Za-z0-9_-]`). Link expires after 72 hours. One valid link
reused per order; the order page creates it on demand (`getOrCreateOrderTelegramLink`).
A link binds to the first chat that `/start`s it; a different chat using the same token is
rejected. Re-`/start` from the same chat is allowed. After expiry the order page can issue a
fresh link.

### 2. Pure helpers

`src/lib/payment-telegram.ts` (no I/O):

- Link token generation/validation, `telegramDeepLink(username, token)`.
- `parseTelegramUpdate(update)` → `{ kind: 'start', chatId, token, messageId } |
  { kind: 'photo', chatId, messageId, fileId } | { kind: 'text', ... } | { kind: 'other' }`.
  Handles `/start <payload>` and `/start@BotName <payload>`, picks the largest `photo`
  size, accepts `document` only with allowed image MIME types.
- `verifyWebhookSecret(provided, expected)` timing-safe comparison.
- Telegram HTML escaping for outbound messages and idempotency key builder
  (`tg:<chatId>:<messageId>`).

`src/lib/payment-ocr.ts` (no I/O):

- `normalizeOcrText`: convert Arabic-Indic digits (٠-٩ and ۰-۹) to ASCII, unify
  whitespace/punctuation.
- `evaluatePaymentReceipt({ text, orderTotal, orderCreatedAt, now, instapayHandle,
  recipientName })` returns `{ decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW', checks: { amount,
  recipient, date }, extracted: { amount, date, reference }, reason }`.
  - **amount**: label-anchored extraction (المبلغ / قيمة التحويل / Amount / Total / sent /
    transferred) supporting commas/decimals; matches if equal to `orderTotal` (±0.5 EGP).
  - **recipient**: normalized text contains the configured InstaPay handle (from
    `instapayHandle()` parsing `INSTAPAY_URL`) or the optional configured recipient name
    (`INSTAPAY_RECIPIENT_NAME`). Missing config → not matched (needs review).
  - **date**: numeric date patterns (`dd/mm/yyyy`, `dd-mm-yyyy`, `yyyy-mm-dd`, optional
    time) interpreted in Africa/Cairo. With a time: matches if within
    `[orderCreatedAt - 15min, now + 10min]`. Date-only receipts: match by Africa/Cairo
    calendar day (the day of `orderCreatedAt` through today), never interpreted as
    midnight. Missing/unparseable date → not matched. (Prefer patterns with `yyyy`; an
    ambiguous dd/mm vs mm/dd value is accepted only if one reading falls in range.)
  - **reference**: optional transaction/reference id extracted near reference keywords;
    saved to `PaymentSubmission.reference` and `Order.paymentRef` if empty.
  - `AUTO_VERIFY` only when all three checks are true.

### 3. Telegram + OCR server modules

`src/server/telegram.ts`:

- Env config (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` default `SNAKE0x01_BOT`,
  `TELEGRAM_WEBHOOK_SECRET`, `NEXT_PUBLIC_SITE_URL` for links). `isTelegramConfigured()`.
- Bot API helpers via `fetch` with `AbortSignal.timeout`: `sendTelegramMessage` (HTML,
  no web page preview), `getTelegramFile`, `downloadTelegramFile` (size-capped),
  `getTelegramMe`, `setTelegramWebhook`, `getTelegramWebhookInfo`, `deleteTelegramWebhook`.
- `notifyAdminTelegram(text, orderId?)` — only when notification settings
  `telegramEnabled && telegramChatId` are set; message may include an inline URL button to
  the admin order page. Never throws into business flows.

`src/server/ocr.ts`:

- `runOcrImage(buffer): Promise<{ text: string; confidence: number }>` using tesseract.js
  (`ara+eng`) loaded dynamically; worker cached warm per process when possible; errors
  bubble as typed `OcrUnavailableError`. `tesseract.js` added to dependencies and, if
  required by Next build, `serverExternalPackages`.

`src/server/payment-telegram.ts`:

- `getOrCreateOrderTelegramLink(orderId)` — returns active link or creates one (72h).
- `handleTelegramUpdate(update, deps?)` — deps allow tests to inject OCR + Telegram
  sender:
  1. `/start <token>`: validate token/link/expiry/order state (paid/cancelled), bind chat,
     reply with order number, amount, instruction to send the InstaPay screenshot.
  2. photo/image document: rate limit per chat (`10` per `10 min`); find the chat's most
     recent active link for an unpaid order; download + `validateImageBuffer` (4MB);
     idempotency check on `telegramUpdateKey`; create `MediaAsset` (`payment-proofs`) and
     `PaymentSubmission` (`source=TELEGRAM`, status `PAYMENT_SUBMITTED`), set order
     `paymentStatus=PAYMENT_SUBMITTED` if it was `UNPAID|REJECTED|FAILED`, add
     `PAYMENT_PROOF_SUBMITTED` order event, existing `notifyPaymentSubmitted`.
     Reply "تم استلام الصورة، جاري التحقق...".
  3. Run OCR → `evaluatePaymentReceipt`:
     - `AUTO_VERIFY`: transaction sets submission `VERIFIED` + `autoVerified=true`,
       `verifiedAt`, `ocrSummary`, reference; order `paymentStatus=PAID`,
       `paymentVerifiedAt`, `paymentRef`, `collectedAt`, payment fee computed like
       `updateOrder`, `status=CONFIRMED` (only from `AWAITING_PAYMENT|PLACED`), events
       `PAYMENT_STATUS_CHANGED` / `STATUS_CHANGED` / `PAYMENT_VERIFIED` (notes say
       automated OCR verification), link `AUTO_VERIFIED`; customer Telegram message
       "تم تأكيد الدفع ✅"; admin notification + admin Telegram message.
     - `NEEDS_REVIEW` (including OCR failure): transaction sets submission
       `UNDER_VERIFICATION` with `ocrSummary` (checks + reason), order
       `paymentStatus=UNDER_VERIFICATION` if still `PAYMENT_SUBMITTED`, customer-visible
       event note, link `NEEDS_REVIEW`; existing `notifyPaymentVerificationRequired` +
       admin Telegram message with order link; customer Telegram message "استلمنا
       السكرين وهيتم مراجعته وتأكيده قريبًا" (no paid claim).
- `verifyWebSubmission(submissionId)` — same OCR/evaluation pipeline for the existing web
  upload form, awaited synchronously inside the existing payment POST route (route gets
  `maxDuration = 60`; `PaymentProofForm` already shows a busy state). A reference-only
  submission without an image skips OCR and stays `PAYMENT_SUBMITTED` exactly as today
  (manual review); only submissions with an image are OCR-evaluated. If a web submission
  auto-verifies and the order has a linked Telegram chat, the same Telegram confirmation
  message is sent. The admin manual-verify path stays untouched and still wins.
- `syncManualPaymentDecision(orderId, decision)` — when admin sets `PAID` or `REJECTED` in
  order detail, update open submissions (`VERIFIED` / `REJECTED`), update link state, and
  send the linked customer a Telegram message (verified / rejected with reason), only if a
  chat is linked.

**Eligibility, resubmission and race rules (builder-check resolutions):**

- **Which orders accept a screenshot**: any non-expired link whose order is not `PAID`,
  not `REFUNDED`, and not `CANCELLED`. States `LINKED`, `RECEIVED`, `NEEDS_REVIEW` are
  eligible (a customer may resend a clearer screenshot after `NEEDS_REVIEW`). Link state
  on manual rejection becomes `NEEDS_REVIEW` (still resend-eligible).
- **Human rejection blocks auto-verify**: once an admin has manually rejected the payment
  (`paymentStatus = REJECTED`), a new screenshot still runs OCR for admin context but always
  lands in `UNDER_VERIFICATION` (`NEEDS_REVIEW`) — it may never auto-verify that order back
  to `PAID`. Auto-verify is allowed only when the order has no prior manual rejection
  (tracked via latest submission / order payment history) and a human has not acted on the
  current submission.
- **Multiple open submissions**: when a new proof arrives for an order, any older
  still-pending submission (`PAYMENT_SUBMITTED` / `UNDER_VERIFICATION`) is marked
  `SUPERSEDED` (no OCR result applied to it afterwards). An OCR result is written only if
  its submission is still the latest pending submission for the order.
- **Race guards inside the write transaction**: both `AUTO_VERIFY` and `NEEDS_REVIEW`
  outcomes re-read the submission and order inside the transaction and apply only if the
  submission is still pending (`PAYMENT_SUBMITTED` for the OCR step) AND the order is still
  unpaid (`UNPAID` / `PAYMENT_SUBMITTED` / `UNDER_VERIFICATION`), non-cancelled, non-refunded,
  and has not been manually acted on. Otherwise the OCR result is discarded (logged
  sanitized) and no customer message is sent. This prevents a delayed OCR result from
  reviving a cancelled order or overwriting a manual decision.
- **Downstream parity**: an auto-verified order runs the same post-payment side effects as
  a manual `PAID` confirmation — existing `PAYMENT_VERIFIED` automation trigger dispatch,
  `PAYMENT_VERIFIED` order event, business notifications (department/stock/analytics), and
  finance/collectedAt/paymentFee updates — using the same helper/transaction pattern as
  `updateOrder`, with existing dedupe keys so notifications are not duplicated. Auto-verify
  is not a reduced side-effect path.

`src/app/api/telegram/webhook/route.ts`: `POST` only, `force-dynamic`,
`maxDuration = 60`; verify `X-Telegram-Bot-Api-Secret-Token` (401 on mismatch); parse update
with size guard; call `handleTelegramUpdate`; always return 200 for accepted updates so
Telegram doesn't retry-storm (errors logged sanitized). `GET` returns 405.

`src/app/api/admin/telegram/webhook/route.ts`: admin-only (`settings.manage` permission or
equivalent existing permission): `GET` returns bot `getMe` + webhook info + configured chat
id; `POST` registers webhook to `${NEXT_PUBLIC_SITE_URL}/api/telegram/webhook` with
`secret_token` and `allowed_updates: ['message']`.

### 4. Customer order page + checkout

- InstaPay order still redirects to `/order/<id>?t=<accessToken>` exactly as today.
- New server panel on that page while `paymentMethod=INSTAPAY`, unpaid, not cancelled:
  - **Step 1 — Pay via InstaPay**: if `INSTAPAY_URL` is an `https://` link → button
    "افتح إنستاباي" (new tab); if handle → handle in `<code>` + existing `CopyButton` +
    amount note. No fake redirect when it's only a handle.
  - **Step 2 — Send screenshot on Telegram** (only when bot configured): button linking to
    `https://t.me/SNAKE0x01_BOT?start=<token>` + "ابعت سكرين التحويل هنا" instructions.
  - Existing `PaymentProofForm` stays below as "أو ارفع التحويل من هنا".
  - Small client piece polls a minimal status endpoint
    `GET /api/orders/[id]/payment-status?t=<token>` every ~5s while unpaid and calls
    `router.refresh()` when `paymentStatus`/link state changes (the endpoint validates the
    existing order `accessToken` via timing-safe compare and returns only status fields).
- Order page already renders statuses/events; add labels for new/auto event notes as needed.

### 5. Admin UI

- `OrderDetailClient`: payment submission rows show source badge (Telegram/Web), OCR checks
  (المبلغ / المستلم / التاريخ ✓/✗), extracted amount/date/reference, "تحقق تلقائي" badge
  when `autoVerified`, and the review reason when `NEEDS_REVIEW`. Existing "تأكيد الدفع"
  button remains the one-tap approval; clicking it (and reject) triggers
  `syncManualPaymentDecision` after the order PATCH succeeds.
- Admin order PATCH route calls `syncManualPaymentDecision` fire-and-await after
  `updateOrder` succeeds when payment status changed to `PAID` or `REJECTED` (failures
  logged, never fail the admin mutation).
- Settings/Notifications screen: replace the placeholder hint on Telegram fields with
  honest status text (bot configured? webhook info + "Register webhook" button / bot
  username). If an admin API route is added, guard with existing admin permission.

### 6. Config, secrets, deployment

- Local `.env` (gitignored) and Vercel production env:
  - `TELEGRAM_BOT_TOKEN` (the token for `@SNAKE0x01_BOT`)
  - `TELEGRAM_WEBHOOK_SECRET` (random 32+ chars)
  - `TELEGRAM_BOT_USERNAME` = `SNAKE0x01_BOT`
  - optional `INSTAPAY_RECIPIENT_NAME` (e.g. the name shown as InstaPay recipient) to
    strengthen recipient matching alongside the handle.
- `INSTAPAY_URL` remains as-is (handle today).
- After production deploy: push additive schema (`prisma db push`), regenerate Prisma
  client, register Telegram webhook (`setWebhook` with secret, allowed_updates `message`,
  drop_pending_updates true) via admin endpoint or a `tools/telegram-setup.ts` script, then
  test on a real device/Telegram account.
- Do not claim live Telegram/OCR production behavior until verified against the deployed
  app with a real screenshot; local unit tests + simulated webhook updates are required
  before that.
- Token was shared in chat: recommend rotating via BotFather after live verification; only
  updating env is needed afterwards.

### 7. Tests

- `tests/payment-telegram.test.ts` (pure, no DB):
  - link token format/validation, deep link, `/start` payload parsing (plain and
    `/start@Bot`), update parsing (largest photo, image document, non-image ignored),
    webhook secret compare, HTML escaping, idempotency key.
  - OCR receipt samples: Arabic labels, English labels, Arabic-Indic digits, thousands
    separators/decimals, dates, handle match, name match, reference; decision matrix
    (all match → `AUTO_VERIFY`; wrong amount / missing recipient / missing or out-of-window
    date / missing config → `NEEDS_REVIEW`).
- `tests/payment-telegram-service.test.ts` (DB-backed with injected fake Telegram + fake
  OCR, cleaned up after): link creation/reuse/expiry, `/start` binding + wrong-chat reject,
  photo auto-verify path → order `PAID`+`CONFIRMED` and submission `VERIFIED`+`autoVerified`,
  mismatch path → `UNDER_VERIFICATION` + submission `UNDER_VERIFICATION`, duplicate update
  idempotency, OCR-failure fallback, manual PAID/REJECTED sync updates submission/link and
  sends Telegram message when chat linked.
- Regression: existing `tests/drops.test.ts` / orders-related checks for COD creation remain
  `PLACED` (verify with an existing or small scripted check), `tsc --noEmit`,
  `npm run build`, and existing new tests (`operations.test.ts`, `navigation.test.ts`, etc.)
  stay green.

## Builder notes / open implementation calls (mine unless flagged)

- tesseract.js version and Next bundling config (`serverExternalPackages`) to be settled at
  implementation time; OCR adapter is isolated so it can be swapped.
- Exact OCR regex set will be tuned against sanitized real InstaPay receipt layouts; any
  unmatched layout safely falls back to `NEEDS_REVIEW`.
- Admin permission for the webhook route: reuse the closest existing permission key
  (`settings.manage` or integrations equivalent) rather than adding a new key unless needed.
- Order page "Open InstaPay" anchor only when `INSTAPAY_URL` is an `http(s)` link; handle
  shows copy/QR-less text (no fabricated deep link scheme).
- Any parallel uncommitted storefront/ProductsClient/etc. changes stay untouched and
  unstaged.

## Calls made after builder check (check these while reading)

1. Resubmission after `NEEDS_REVIEW` is allowed and may auto-verify; resubmission after a
   manual rejection is allowed but always goes to manual review again.
2. Delayed OCR results are discarded unless the submission is still the latest pending one
   and the order is still unpaid/non-cancelled; check happens inside the write transaction.
3. Date-only receipts match by Africa/Cairo calendar day, not midnight of that day.
4. Web proof upload runs OCR synchronously (60s route limit); reference-only uploads
   without an image keep today's `PAYMENT_SUBMITTED` manual flow.
5. Auto-verify fires the same downstream hooks as manual `PAID` (automation trigger,
   notifications, finance fields), deduped as today.
