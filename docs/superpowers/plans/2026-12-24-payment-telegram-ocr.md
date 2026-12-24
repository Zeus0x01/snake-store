# Payment Automation (InstaPay → Telegram → OCR) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** InstaPay customers pay via InstaPay, send the transfer screenshot to the dedicated SNAKE Telegram bot `@SNAKE0x01_BOT`, local OCR verifies amount + recipient + date and auto-confirms matching orders as `PAID` + `CONFIRMED`, otherwise marks them provisionally paid (`UNDER_VERIFICATION`) for one-tap admin confirmation — with the existing web proof upload routed through the same OCR rules and COD behavior unchanged.

**Architecture:** Next.js 15 App Router owns the Telegram webhook (`/api/telegram/webhook`) directly (no n8n). Pure helpers (`payment-telegram.ts`, `payment-ocr.ts`) hold parsing/matching; server adapters (`telegram.ts`, `ocr.ts`) hold Bot API + tesseract.js; `payment-telegram.ts` service implements link creation, bot intake, OCR outcome application, web submission OCR and manual-decision sync using the existing `PaymentSubmission` / `MediaAsset` / `updateOrder` semantics. Customer order page gets a Telegram panel + status poller; admin order detail shows OCR checks.

**Tech Stack:** Next.js 15.5.29, React 19, Prisma 6 + Neon Postgres, `tesseract.js` (ara+eng), existing `zod`/rate-limit/image-validation/notifications/automations services.

**Spec:** `docs/superpowers/specs/2026-12-24-payment-telegram-ocr-design.md`

## Global Constraints

- Feature branch `feat/commerce-os-native`. The working tree contains unrelated uncommitted parallel work (storefront, mobile, Plan B/C). Only stage the files listed in each task; use selective staging for shared files (`prisma/schema.prisma`, `src/app/order/[id]/page.tsx`, `src/app/api/admin/orders/route.ts`, `src/components/admin/OrderDetailClient.tsx`, `src/components/admin/SettingsClient.tsx`, `next.config.ts`).
- Never print, commit, log, or return `TELEGRAM_BOT_TOKEN` or `TELEGRAM_WEBHOOK_SECRET`. Tokens live only in gitignored `.env`/`.env.local` and Vercel env.
- Do not touch Belghamdi n8n workflows, credentials, or chat IDs. No n8n dependency.
- Additive schema only; no duplicate order/payment engine. Use existing `PaymentSubmission`, `MediaAsset`, `ImageValidation`, `rateLimit`, `createNotification`, `notifyPaymentSubmitted`, `notifyPaymentVerificationRequired`, `dispatchAutomationTrigger`, `updateOrder` semantics.
- Auto-verify ONLY when OCR proves amount AND recipient AND date; otherwise `UNDER_VERIFICATION` for manual review.
- Never tell the customer "paid" unless `paymentStatus === 'PAID'`.
- COD behavior unchanged (`PLACED` / `UNPAID` order appears directly on dashboard).
- Tests run on Windows PowerShell: `npx tsx tests/<file>.test.ts`; use `npx tsc --noEmit`; `npm run build`. DB-backed tests must clean up all rows they create. Test files must construct HTML entities via concatenation (e.g. `const AMP = String.fromCharCode(38)`) to avoid tooling entity mangling.
- Next 15 route handlers: `context: { params: Promise<{ id: string }> }`, export `dynamic = 'force-dynamic'`.
- Live Telegram/OCR behavior is NOT "verified" until checked on the deployed app with a real Telegram account and real InstaPay screenshot.

## Review Focus

1. Arabic-Indic digits, thousands/decimals (`١٥٠٠٫٠٠`, `1,500.00`) in receipt amounts — must parse so real Arabic receipts can auto-verify (Task 2 test).
2. Duplicate Telegram update delivery (same chat + message id) — must not create a second submission, re-run OCR, or send a second confirmation (Task 4 test).
3. Delayed OCR finishing after admin action / order cancellation / a newer pending submission — result must be discarded with no customer message (Task 4 tests).
4. Correct amount with wrong recipient, or date-only receipt outside the Africa/Cairo calendar day range — must never auto-verify (Task 2 tests).
5. Webhook with missing/wrong/misconfigured secret — must reject 401 without processing; non-image/oversized Telegram document → `invalid_image` reply and no submission (Task 5 test, Task 4 test).

---

## File Structure

- `prisma/schema.prisma` — add `TelegramOrderLink`, `Order.telegramLinks`, `PaymentSubmission` fields.
- `src/lib/payment-telegram.ts` — pure token/deep-link/update-parsing/secret/HTML/idempotency helpers.
- `src/lib/payment-ocr.ts` — pure OCR normalization + amount/recipient/date evaluation.
- `src/server/telegram.ts` — env config + Telegram Bot API helpers + `notifyAdminTelegram`.
- `src/server/ocr.ts` — tesseract.js adapter (`runOcrImage`, `OcrUnavailableError`).
- `src/server/payment-telegram.ts` — link lifecycle, update handling, OCR outcome application, web OCR, manual sync.
- `src/app/api/telegram/webhook/route.ts` — public Telegram webhook.
- `src/app/api/admin/telegram/webhook/route.ts` — admin status/register endpoints.
- `src/app/api/orders/[id]/payment-status/route.ts` — minimal access-token status endpoint for polling.
- `src/app/order/[id]/page.tsx` — Telegram payment panel + poller integration (shared file, selective staging).
- `src/components/TelegramPaymentPanel.tsx`, `src/components/OrderPaymentPoller.tsx` — customer UI pieces.
- `src/app/api/orders/[id]/payment/route.ts` — web proof OCR hook (`source='WEB'`, supersede, await `verifyWebSubmission`).
- `src/app/api/admin/orders/route.ts` — manual payment decision sync (shared file, selective staging).
- `src/components/admin/OrderDetailClient.tsx` — OCR/source badges (shared file, selective staging).
- `src/components/admin/TelegramWebhookPanel.tsx`, `src/components/admin/SettingsClient.tsx` — settings status/register webhook.
- `tools/telegram-setup.ts` — CLI `status|set|delete` webhook management.
- `tests/payment-telegram.test.ts`, `tests/payment-ocr.test.ts`, `tests/telegram-adapter.test.ts`, `tests/payment-telegram-service.test.ts`, `tests/telegram-webhook-route.test.ts`, `tests/payment-status-route.test.ts`, `tests/cod-regression.test.ts`.
- `docs/PAYMENT_TELEGRAM_OCR.md`, `.env.example`, `package.json`, `next.config.ts`.

---

### Task 1: Additive schema + pure Telegram helpers

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/lib/payment-telegram.ts`
- Test: `tests/payment-telegram.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
```ts
// src/lib/payment-telegram.ts
export const TELEGRAM_LINK_TTL_MS = 72 * 60 * 60 * 1000;
export type TelegramUpdateEvent =
  | { kind: 'start'; chatId: string; messageId: number; token: string | null }
  | { kind: 'photo'; chatId: string; messageId: number; fileId: string }
  | { kind: 'text'; chatId: string; messageId: number; text: string }
  | { kind: 'other'; chatId: string; messageId: number }
  | { kind: 'ignore' };
export function generateTelegramLinkToken(): string;
export function isValidTelegramLinkToken(value: unknown): value is string;
export function telegramDeepLink(username: string, token: string): string | null;
export function parseTelegramUpdate(update: unknown): TelegramUpdateEvent;
export function verifyWebhookSecret(provided: string | null | undefined, expected: string | null | undefined): boolean;
export function escapeTelegramHtml(value: unknown): string;
export function telegramUpdateKey(chatId: string, messageId: number | string): string;
```

- [ ] **Step 1: Write the failing test** in `tests/payment-telegram.test.ts`

```ts
import assert from 'node:assert/strict';
import {
  generateTelegramLinkToken,
  isValidTelegramLinkToken,
  telegramDeepLink,
  parseTelegramUpdate,
  verifyWebhookSecret,
  escapeTelegramHtml,
  telegramUpdateKey,
} from '../src/lib/payment-telegram';

const token = generateTelegramLinkToken();
assert.match(token, /^[A-Za-z0-9_-]{16,64}$/);
assert.equal(isValidTelegramLinkToken(token), true);
assert.equal(isValidTelegramLinkToken('short'), false);
assert.equal(isValidTelegramLinkToken('bad token!'), false);
assert.equal(new Set(Array.from({ length: 20 }, generateTelegramLinkToken)).size, 20);

assert.equal(telegramDeepLink('@SNAKE0x01_BOT', token), `https://t.me/SNAKE0x01_BOT?start=${token}`);
assert.equal(telegramDeepLink('SNAKE0x01_BOT', 'bad token'), null);
assert.equal(telegramDeepLink('', token), null);

const start = parseTelegramUpdate({ update_id: 1, message: { message_id: 11, chat: { id: 12345 }, text: `/start ${token}` } });
assert.deepEqual(start, { kind: 'start', chatId: '12345', messageId: 11, token });
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 12, chat: { id: -100999 }, text: '/start@SNAKE0x01_BOT abc' } }),
  { kind: 'start', chatId: '-100999', messageId: 12, token: null },
);
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 13, chat: { id: 5 }, text: '/start' } }),
  { kind: 'start', chatId: '5', messageId: 13, token: null },
);

// largest photo picked
assert.deepEqual(
  parseTelegramUpdate({
    message: {
      message_id: 21,
      chat: { id: 12345 },
      photo: [
        { file_id: 'small', width: 90, height: 90, file_size: 1000 },
        { file_id: 'large', width: 1280, height: 720, file_size: 90000 },
        { file_id: 'mid', width: 320, height: 320, file_size: 5000 },
      ],
    },
  }),
  { kind: 'photo', chatId: '12345', messageId: 21, fileId: 'large' },
);

// image documents accepted; non-image documents become 'other'
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 22, chat: { id: 1 }, document: { file_id: 'doc1', mime_type: 'image/png' } } }),
  { kind: 'photo', chatId: '1', messageId: 22, fileId: 'doc1' },
);
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 23, chat: { id: 1 }, document: { file_id: 'doc2', mime_type: 'application/pdf' } } }),
  { kind: 'other', chatId: '1', messageId: 23 },
);
assert.equal(parseTelegramUpdate({ callback_query: {} }).kind, 'ignore');
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 24, chat: { id: 7 }, text: 'hello' } }),
  { kind: 'text', chatId: '7', messageId: 24, text: 'hello' },
);

assert.equal(verifyWebhookSecret('s3cret', 's3cret'), true);
assert.equal(verifyWebhookSecret('wrong', 's3cret'), false);
assert.equal(verifyWebhookSecret('', ''), false);
assert.equal(verifyWebhookSecret('s3cret', ''), false);
assert.equal(verifyWebhookSecret(null, 's3cret'), false);

const esc = escapeTelegramHtml('<b>A & B</b>');
assert.equal(esc.includes('<'), false);
assert.equal(esc.includes('>'), false);
const AMP = String.fromCharCode(38);
assert.ok(esc.includes(AMP + 'lt;b' + AMP + 'gt;'));
assert.ok(esc.includes(AMP + 'amp;'));

assert.equal(telegramUpdateKey('-100123', 55), 'tg:-100123:55');
console.log('payment-telegram.test.ts: all assertions passed');
```

- [ ] **Step 2: Run test to verify it fails** — `npx tsx tests/payment-telegram.test.ts`; expect module-not-found failure.

- [ ] **Step 3: Schema + implementation**
  - In `prisma/schema.prisma` add (keeping any parallel uncommitted hunks intact; selectively stage):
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
  - Add `telegramLinks TelegramOrderLink[]` on `Order` and on `PaymentSubmission`: `source String @default("WEB")`, `telegramChatId String?`, `telegramMessageId String?`, `telegramUpdateKey String? @unique`, `ocrSummary Json?`, `autoVerified Boolean @default(false)`.
  - Run `npx prisma db push` and `npx prisma generate`.
  - Implement `src/lib/payment-telegram.ts`: token = `crypto.randomBytes(18).toString('base64url')`; token regex `/^[A-Za-z0-9_-]{16,64}$/`; username regex `/^[A-Za-z0-9_]{4,32}$/` after stripping leading `@`; deep link returns `https://t.me/${username}?start=${token}` or null; parse only `update.message` objects with numeric `chat.id` and `message_id` (chatId stringified); `/start` text regex `^\/start(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?$` with payload validated by `isValidTelegramLinkToken` (else `token: null`); photo picks max by `file_size ?? width*height`; document with `mime_type` in `image/jpeg|image/png|image/webp` → `photo` kind; other message → `other`; no message → `ignore`. `verifyWebhookSecret`: false unless both are non-empty strings and `crypto.timingSafeEqual` over equal-length UTF-8 buffers. `escapeTelegramHtml`: replace `&` → amp entity, `<` → lt entity, `>` → gt entity (build entities via `String.fromCharCode(38)` concatenation). `telegramUpdateKey` → `tg:${chatId}:${messageId}`.

- [ ] **Step 4: Run test to verify it passes** — expect `payment-telegram.test.ts: all assertions passed`.

- [ ] **Step 5: Commit** (selectively stage only these 3 files; `prisma/schema.prisma` needs hunk-selective staging):
```bash
git add tests/payment-telegram.test.ts src/lib/payment-telegram.ts prisma/schema.prisma
git commit -m "feat: add telegram payment schema and helpers"
```

---

### Task 2: Pure OCR receipt evaluation

**Files:**
- Create: `src/lib/payment-ocr.ts`
- Test: `tests/payment-ocr.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
```ts
export type PaymentReceiptReason =
  | 'AMOUNT_MISSING' | 'AMOUNT_MISMATCH' | 'RECIPIENT_UNVERIFIED'
  | 'DATE_MISSING' | 'DATE_OUT_OF_RANGE';
export type PaymentReceiptChecks = { amount: boolean; recipient: boolean; date: boolean };
export type PaymentReceiptExtraction = { amount: number | null; date: string | null; reference: string | null };
export type PaymentReceiptEvaluation = {
  decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW';
  checks: PaymentReceiptChecks;
  extracted: PaymentReceiptExtraction;
  reasons: PaymentReceiptReason[];
};
export function normalizeOcrText(raw: string): string;
export function evaluatePaymentReceipt(input: {
  text: string;
  orderTotal: number;
  orderCreatedAt: Date;
  now?: Date;
  instapayHandle?: string | null;
  recipientName?: string | null;
}): PaymentReceiptEvaluation;
```

- [ ] **Step 1: Write the failing test** in `tests/payment-ocr.test.ts`

```ts
import assert from 'node:assert/strict';
import { normalizeOcrText, evaluatePaymentReceipt } from '../src/lib/payment-ocr';

const ORDER_CREATED = new Date('2026-12-24T15:00:00Z'); // 17:00 Cairo
const NOW = new Date('2026-12-24T16:00:00Z'); // 18:00 Cairo

assert.equal(normalizeOcrText('المبلغ ١٥٠٠٫٥٠'), 'المبلغ 1500.50');
assert.equal(normalizeOcrText('  amount   1,500\tEGP '), 'amount 1,500 EGP');

const arabicSuccess = [
  'إنستاباي',
  'تم التحويل بنجاح',
  'المبلغ: 1,500.00 جنيه',
  'إلى: ahmed@instapay',
  'التاريخ: 24/12/2026 05:30 م',
  'رقم العملية: IPN-884412',
].join('\n');
const base = {
  text: arabicSuccess,
  orderTotal: 1500,
  orderCreatedAt: ORDER_CREATED,
  now: NOW,
  instapayHandle: 'ahmed@instapay',
  recipientName: null,
};
const auto = evaluatePaymentReceipt(base);
assert.equal(auto.decision, 'AUTO_VERIFY');
assert.deepEqual(auto.checks, { amount: true, recipient: true, date: true });
assert.deepEqual(auto.reasons, []);
assert.equal(auto.extracted.amount, 1500);
assert.ok(auto.extracted.date);
assert.equal(auto.extracted.reference, 'IPN-884412');

// Arabic-Indic digits + English labels + ISO date/time
const indic = evaluatePaymentReceipt({
  ...base,
  text: 'Transfer successful\nAmount: ١٥٠٠٫٠٠ EGP\nTo: ahmed@instapay\nDate: 2026-12-24 17:20\nRef: TXN99881',
});
assert.equal(indic.decision, 'AUTO_VERIFY');
assert.equal(indic.extracted.amount, 1500);
assert.equal(indic.extracted.reference, 'TXN99881');

// recipient name only (normalized alef/yaa)
const nameMatch = evaluatePaymentReceipt({
  ...base,
  text: 'المبلغ: 1500\nإلى: احمد حمدى\nالتاريخ: 2026-12-24',
  instapayHandle: null,
  recipientName: 'أحمد حمدي',
});
assert.equal(nameMatch.checks.recipient, true);

// mismatch matrix
const wrongAmount = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('1,500.00', '1,400.00') });
assert.equal(wrongAmount.decision, 'NEEDS_REVIEW');
assert.deepEqual(wrongAmount.checks, { amount: false, recipient: true, date: true });
assert.deepEqual(wrongAmount.reasons, ['AMOUNT_MISMATCH']);

const wrongRecipient = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('ahmed@instapay', 'other@instapay') });
assert.deepEqual(wrongRecipient.checks, { amount: true, recipient: false, date: true });
assert.deepEqual(wrongRecipient.reasons, ['RECIPIENT_UNVERIFIED']);

const noConfig = evaluatePaymentReceipt({ ...base, instapayHandle: null, recipientName: null });
assert.equal(noConfig.checks.recipient, false);
assert.deepEqual(noConfig.reasons, ['RECIPIENT_UNVERIFIED']);

const missingDate = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('التاريخ: 24/12/2026 05:30 م', '') });
assert.equal(missingDate.checks.date, false);
assert.deepEqual(missingDate.reasons, ['DATE_MISSING']);

const outOfWindow = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('05:30 م', '08:00 م') });
assert.equal(outOfWindow.checks.date, false);
assert.deepEqual(outOfWindow.reasons, ['DATE_OUT_OF_RANGE']);

// date-only: Cairo calendar day, not midnight
const dateOnlySameDay = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('24/12/2026 05:30 م', '2026-12-24') });
assert.equal(dateOnlySameDay.checks.date, true);
const dateOnlyPrevDay = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('24/12/2026 05:30 م', '2026-12-23') });
assert.equal(dateOnlyPrevDay.checks.date, false);
assert.deepEqual(dateOnlyPrevDay.reasons, ['DATE_OUT_OF_RANGE']);

// ambiguous dd/mm accepted when the dd/mm reading is in range
const ambiguous = evaluatePaymentReceipt({
  ...base,
  text: arabicSuccess.replace('24/12/2026 05:30 م', '05/12/2026'),
  orderCreatedAt: new Date('2026-12-05T15:00:00Z'),
  now: new Date('2026-12-05T16:00:00Z'),
});
assert.equal(ambiguous.checks.date, true);

// empty text -> all three missing reasons, ordered
const empty = evaluatePaymentReceipt({ ...base, text: '' });
assert.equal(empty.decision, 'NEEDS_REVIEW');
assert.deepEqual(empty.reasons, ['AMOUNT_MISSING', 'RECIPIENT_UNVERIFIED', 'DATE_MISSING']);

console.log('payment-ocr.test.ts: all assertions passed');
```

- [ ] **Step 2: Run test to verify it fails** — `npx tsx tests/payment-ocr.test.ts`.

- [ ] **Step 3: Implement `src/lib/payment-ocr.ts`**
  - `normalizeOcrText`: map `٠-٩` and `۰-۹` digits to ASCII; `٫` → `.`; `٬` → `,`; remove tatweel `ـ`; collapse all whitespace to single spaces and trim.
  - **Amount:** label-anchored regex on normalized text, case-insensitive: `(?:المبلغ(?:\s+المحول)?|قيمة\s+التحويل|مبلغ\s+التحويل|المبلغ\s+المحول|Amount|Total|Sent|Transferred)\s*[:：\-]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)`. First labeled match wins; strip commas, parse float. Fallback without a label: collect numeric tokens with ≤ 7 integer digits, parse; if one equals `orderTotal` (±0.5) use it, else if exactly one token use it, else if any exists use the largest, else `null`. `amount` check = `amount !== null && Math.abs(amount - orderTotal) <= 0.5`. Reason `AMOUNT_MISSING` when null, else `AMOUNT_MISMATCH` when false.
  - **Recipient:** normalize both haystack and config to lowercase, remove diacritics `[\u064B-\u065F\u0670]`, tatweel, zero-width chars, whitespace; unify `أإآ→ا`, `ى→ي`, `ة→ه`. Match if configured handle (non-empty) normalized is contained in normalized text, OR configured `recipientName` normalized is contained in normalized text. No config → `false` → `RECIPIENT_UNVERIFIED`.
  - **Date:** detect either ISO `(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})` or DMY `(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})`, optional time immediately after: `(?:\s*(?:T|الساعة)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?)?` (AM/ص: 12→0; PM/م: add 12 when < 12). Convert Cairo wall-clock to UTC with `Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', ... })`-based offset helper (`cairoLocalToUtc` iterating offset twice). Validate calendar components (reject month > 12 / invalid day / hour > 23 / minute > 59). DMY where both ≤ 12 tries both dd/mm and mm/dd; accept if any reading matches. With time: match when within `[orderCreatedAt - 15min, now + 10min]`. Without time: match when the Cairo calendar date string `YYYY-MM-DD` is `>= cairoDay(orderCreatedAt)` and `<= cairoDay(now)`. `extracted.date` = matched token text (or null). Reason `DATE_MISSING` when no valid date parsed, `DATE_OUT_OF_RANGE` when parsed but not matched.
  - **Reference:** first match of `(?:رقم\s+العملية|رقم\s+التحويل|المرجع|Reference|Ref|Transaction\s+ID|Transaction)\s*[:：#\-]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,39})` (case-insensitive); else null.
  - **Reasons order:** amount, recipient, date. `decision = all three checks ? 'AUTO_VERIFY' : 'NEEDS_REVIEW'`.

- [ ] **Step 4: Run test to verify it passes** — expect `payment-ocr.test.ts: all assertions passed`.

- [ ] **Step 5: Commit**
```bash
git add tests/payment-ocr.test.ts src/lib/payment-ocr.ts
git commit -m "feat: add instapay receipt ocr evaluation"
```

---

### Task 3: Telegram + OCR server adapters

**Files:**
- Create: `src/server/telegram.ts`, `src/server/ocr.ts`
- Modify: `package.json`, `next.config.ts`, `.env.example`
- Test: `tests/telegram-adapter.test.ts`

**Interfaces:**
- Consumes: `escapeTelegramHtml` (Task 1).
- Produces:
```ts
// src/server/telegram.ts
export type TelegramRuntimeConfig = { token: string; username: string; webhookSecret: string; siteUrl: string };
export function telegramBotUsername(): string; // env TELEGRAM_BOT_USERNAME || 'SNAKE0x01_BOT', strip leading @
export function getTelegramConfig(): TelegramRuntimeConfig | null; // null when TELEGRAM_BOT_TOKEN empty
export function isTelegramConfigured(): boolean;
export async function sendTelegramMessage(
  chatId: string, text: string,
  options?: { replyMarkup?: Record<string, unknown>; disablePreview?: boolean },
): Promise<boolean>;
export async function getTelegramFile(fileId: string): Promise<{ filePath: string; fileSize: number | null } | null>;
export async function downloadTelegramFile(filePath: string, options?: { maxBytes?: number }): Promise<Buffer | null>;
export async function getTelegramMe(): Promise<{ ok: boolean; username?: string; error?: string }>;
export async function getTelegramWebhookInfo(): Promise<{ ok: boolean; url?: string; pendingUpdateCount?: number; lastError?: string; error?: string }>;
export async function setTelegramWebhook(url: string, secretToken: string): Promise<{ ok: boolean; error?: string }>;
export async function deleteTelegramWebhook(): Promise<{ ok: boolean; error?: string }>;
export async function notifyAdminTelegram(text: string, orderId?: string): Promise<void>;

// src/server/ocr.ts
export class OcrUnavailableError extends Error {}
export type OcrResult = { text: string; confidence: number };
export async function runOcrImage(buffer: Buffer): Promise<OcrResult>;
```

- [ ] **Step 1: Write the failing test** in `tests/telegram-adapter.test.ts`

```ts
import assert from 'node:assert/strict';
import { getTelegramConfig, sendTelegramMessage, telegramBotUsername } from '../src/server/telegram';
import { OcrUnavailableError, runOcrImage } from '../src/server/ocr';

const saved = { token: process.env.TELEGRAM_BOT_TOKEN, user: process.env.TELEGRAM_BOT_USERNAME, secret: process.env.TELEGRAM_WEBHOOK_SECRET, site: process.env.NEXT_PUBLIC_SITE_URL, fetch: globalThis.fetch };

async function main() {
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_BOT_USERNAME;
  assert.equal(getTelegramConfig(), null);
  assert.equal(telegramBotUsername(), 'SNAKE0x01_BOT');

  process.env.TELEGRAM_BOT_TOKEN = 'test-token';
  process.env.TELEGRAM_BOT_USERNAME = '@SNAKE0x01_BOT';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'secret';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://snake-store-drab.vercel.app/';
  const cfg = getTelegramConfig();
  assert.equal(cfg?.username, 'SNAKE0x01_BOT');
  assert.equal(cfg?.siteUrl, 'https://snake-store-drab.vercel.app');

  let captured: { url: string; body: any } | null = null;
  globalThis.fetch = (async (url: any, init: any) => {
    captured = { url: String(url), body: JSON.parse(String(init?.body || '{}')) };
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const sent = await sendTelegramMessage('123', '<b>hi</b>', { replyMarkup: { inline_keyboard: [] } });
  assert.equal(sent, true);
  assert.ok(captured && captured.url.endsWith('/sendMessage'));
  assert.equal(captured!.body.chat_id, '123');
  assert.equal(captured!.body.parse_mode, 'HTML');
  assert.equal(captured!.body.disable_web_page_preview, true);
  assert.equal(captured!.body.reply_markup.inline_keyboard.length, 0);

  globalThis.fetch = (async () => { throw new Error('network down'); }) as typeof fetch;
  assert.equal(await sendTelegramMessage('123', 'x'), false);

  await assert.rejects(() => runOcrImage(Buffer.alloc(0)), (e: unknown) => e instanceof OcrUnavailableError);
  console.log('telegram-adapter.test.ts: all assertions passed');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => {
  if (saved.token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = saved.token;
  if (saved.user === undefined) delete process.env.TELEGRAM_BOT_USERNAME; else process.env.TELEGRAM_BOT_USERNAME = saved.user;
  if (saved.secret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET; else process.env.TELEGRAM_WEBHOOK_SECRET = saved.secret;
  if (saved.site === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = saved.site;
  globalThis.fetch = saved.fetch;
});
```

- [ ] **Step 2: Run test to verify it fails** — `npx tsx tests/telegram-adapter.test.ts`.

- [ ] **Step 3: Implement adapters**
  - `npm install tesseract.js` (adds to `dependencies`); add `serverExternalPackages: ['tesseract.js']` to `nextConfig` in `next.config.ts`.
  - `.env.example` append:
    ```
    # SNAKE Telegram payment bot (server-only; never expose to browser)
    TELEGRAM_BOT_TOKEN=""
    TELEGRAM_WEBHOOK_SECRET=""
    TELEGRAM_BOT_USERNAME="SNAKE0x01_BOT"
    # Optional InstaPay recipient name for OCR recipient matching
    INSTAPAY_RECIPIENT_NAME=""
    ```
  - `src/server/telegram.ts`: base URL `https://api.telegram.org/bot${token}/${method}`; every fetch uses `AbortSignal.timeout(10_000)` (download 20s), JSON bodies, catches errors and returns failure shapes; never include token in thrown/logged error strings. `sendTelegramMessage` body `{ chat_id, text, parse_mode: 'HTML', disable_web_page_preview: options?.disablePreview ?? true, reply_markup }`. `getTelegramFile` → `/getFile` returns `{ filePath: result.file_path, fileSize: result.file_size ?? null }`; `downloadTelegramFile` GETs `https://api.telegram.org/file/bot${token}/${filePath}`, rejects if content-length/bytes exceed `maxBytes ?? 4*1024*1024`. `setTelegramWebhook` body `{ url, secret_token: secretToken, allowed_updates: ['message'], drop_pending_updates: true }`. `getTelegramWebhookInfo` maps `result.url`, `result.pending_update_count`, `result.last_error_message`. `getTelegramMe` maps `result.username`. `notifyAdminTelegram` reads `getSetting<{ telegramEnabled?: boolean; telegramChatId?: string }>('notifications')` from `@/server/settings`; if not enabled or blank chat id return; text = `escapeTelegramHtml(text)` (caller passes plain text; function escapes or document clearly whichever — pin: caller passes plain text and `notifyAdminTelegram` escapes it); when `orderId`, inline keyboard button `{ text: 'فتح الأوردر', url: `${siteUrl}/admin/orders/${orderId}` }`; catches all errors.
  - `src/server/ocr.ts`: empty/zero-length buffer → throw `OcrUnavailableError('empty image')`; dynamically `const { createWorker } = await import('tesseract.js'); const worker = await createWorker(['ara', 'eng']);` then `const { data } = await worker.recognize(buffer);` terminate worker in `finally`; return `{ text: String(data.text || ''), confidence: Number(data.confidence || 0) }`; wrap any error in `OcrUnavailableError` with a sanitized message (never the image bytes).

- [ ] **Step 4: Run test to verify it passes** — expect `telegram-adapter.test.ts: all assertions passed`.

- [ ] **Step 5: Commit** (selective staging for `package.json`/`package-lock.json` if parallel changes exist; `next.config.ts` check diff first)
```bash
git add package.json package-lock.json next.config.ts .env.example tests/telegram-adapter.test.ts src/server/telegram.ts src/server/ocr.ts
git commit -m "feat: add telegram bot api and tesseract adapters"
```

---

### Task 4: Payment Telegram verification service + tests

**Files:**
- Create: `src/server/payment-telegram.ts`
- Test: `tests/payment-telegram-service.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3 (`parseTelegramUpdate`, `telegramUpdateKey`, `escapeTelegramHtml`, `generateTelegramLinkToken`, `TELEGRAM_LINK_TTL_MS`, `evaluatePaymentReceipt`, `instapayHandle`, `notifyAdminTelegram`, `runOcrImage`, `sendTelegramMessage`, `getTelegramFile`, `downloadTelegramFile`, `createNotification`, `notifyPaymentSubmitted`, `notifyPaymentVerificationRequired`, `dispatchAutomationTrigger`, `validateImageBuffer`, `sanitizeUploadFilename`, `rateLimit`, `getSetting`, `DEFAULT_FINANCE`, `dec`, `roundMoney`, `canTransition`, `fulfillmentForStatus`).
- Produces:
```ts
export type PaymentTelegramDeps = {
  now?: () => Date;
  runOcr?: (buffer: Buffer) => Promise<{ text: string; confidence: number }>;
  sendMessage?: (chatId: string, text: string, options?: { replyMarkup?: Record<string, unknown> }) => Promise<boolean>;
  getFile?: (fileId: string) => Promise<{ filePath: string; fileSize?: number | null } | null>;
  downloadFile?: (filePath: string) => Promise<Buffer | null>;
  notifyAdmin?: (text: string, orderId?: string) => Promise<void>;
};
export type TelegramOcrSummary = {
  decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW';
  checks: { amount: boolean; recipient: boolean; date: boolean };
  reasons: string[];
  extracted: { amount: number | null; date: string | null; reference: string | null };
  confidence: number;
  forcedReview: boolean;
  ocrFailed: boolean;
};
export type TelegramUpdateAction =
  | 'ignored' | 'linked' | 'chat_mismatch' | 'invalid_token' | 'guided' | 'no_order'
  | 'duplicate' | 'invalid_image' | 'rate_limited' | 'auto_verified' | 'needs_review'
  | 'discarded' | 'error';
export async function getOrCreateOrderTelegramLink(
  orderId: string, options?: { now?: () => Date },
): Promise<{ token: string; expiresAt: Date; state: string; chatId: string | null }>;
export async function handleTelegramUpdate(
  update: unknown, deps?: PaymentTelegramDeps,
): Promise<{ handled: boolean; action: TelegramUpdateAction }>;
export async function verifyWebSubmission(
  submissionId: string, deps?: PaymentTelegramDeps,
): Promise<{ decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW' | 'SKIPPED'; paymentStatus: string }>;
export async function syncManualPaymentDecision(
  orderId: string,
  paymentStatus: 'PAID' | 'REJECTED',
  options?: { adminId?: string | null; reason?: string | null; previousPaymentStatus?: string | null; deps?: PaymentTelegramDeps },
): Promise<void>;
```

**Pinned behavioral rules:**
- Default deps: `now: () => new Date()`, `runOcr: runOcrImage`, `sendMessage: sendTelegramMessage`, `getFile: getTelegramFile`, `downloadFile: (p) => downloadTelegramFile(p, { maxBytes: 4 * 1024 * 1024 })`, `notifyAdmin: notifyAdminTelegram`. All customer/admin Telegram messages via `escapeTelegramHtml` on dynamic values (order number, reason). Arabic copy below is exact.
- `getOrCreateOrderTelegramLink`: return latest link for order with `expiresAt > now`; else create `{ token: generateTelegramLinkToken(), orderId, expiresAt: new Date(now + TELEGRAM_LINK_TTL_MS), state: 'PENDING' }`.
- `/start <token>`: link must exist, `expiresAt > now`, order not `PAID`/`REFUNDED`/`CANCELLED` and `paymentMethod === 'INSTAPAY'`; otherwise send `❌ الرابط ده مش صالح أو الأوردر خلاص اتقفل. ارجع لصفحة الأوردر وهات رابط جديد.` and return `action: 'invalid_token'`. If link has a different non-null `chatId`, send `⚠️ الرابط ده مستخدم من حساب تاني. افتح صفحة الأوردر وهات رابط جديد.` and return `chat_mismatch`. Otherwise update link `chatId`, `state: link.state === 'PENDING' ? 'LINKED' : link.state`, `linkedAt: link.linkedAt ?? now`; send welcome: `أهلاً 👋\nأوردر <b>${escape(order.number)}</b> بمبلغ <b>${total} EGP</b>.\nحوّل المبلغ على إنستاباي وبعدين ابعت سكرين التحويل هنا ✅`; action `linked`.
- `text`/`other`: if chat has any linked order (same lookup as photo) send `📸 ابعت صورة سكرين التحويل من إنستاباي هنا (JPG / PNG وبحد أقصى 4MB).` action `guided`; else send `افتح صفحة الأوردر واضغط على زر تيليجرام الأول عشان نربط الأوردر بالمحادثة.` action `guided`.
- `photo`:
  1. Rate limit `rateLimit(\`telegram-proof:${chatId}\`, 10, 600)`; when not allowed send `⏳ بعت صور كتير، استنى شوية وجرب تاني.` action `rate_limited` (no submission).
  2. Find latest link for `chatId` with `expiresAt > now` ordered `updatedAt desc`, include order; require order `paymentMethod === 'INSTAPAY'`, status not `CANCELLED`/`REFUNDED`, paymentStatus not `PAID`/`REFUNDED`. If none send `مفيش أوردر مفتوح مرتبط بالمحادثة دي. افتح صفحة الأوردر من الموقع واضغط زر تيليجرام.` action `no_order`.
  3. `const key = telegramUpdateKey(chatId, messageId)`; if a `PaymentSubmission` with `telegramUpdateKey: key` exists → return `duplicate` with no sends.
  4. `getFile(fileId)`; null → send `❌ مش قادر أوصل للصورة، ابعت السكرين تاني.` action `invalid_image`. `downloadFile(filePath)`; `validateImageBuffer(buffer, null, { maxBytes: 4 * 1024 * 1024 })`; if invalid → send `❌ مش قادر أقرأ الصورة. ابعت سكرين التحويل كصورة واضحة JPG أو PNG (بحد أقصى 4MB).` action `invalid_image`.
  5. Capture `priorPaymentStatus = order.paymentStatus` and `hadPriorRejection = order.paymentStatus === 'REJECTED' || (await prisma.paymentSubmission.count({ where: { orderId: order.id, status: 'REJECTED' } })) > 0`.
  6. Transaction: create `MediaAsset { url: data:${mime};base64,..., filename: sanitizeUploadFilename(\`telegram-proof-${messageId}.${ext}\`, 'telegram-proof'), mimeType, sizeBytes, folder: 'payment-proofs', alt: \`إثبات دفع ${order.number}\` }`; mark older pending submissions of order (`status in ['PAYMENT_SUBMITTED','UNDER_VERIFICATION']`) `SUPERSEDED`; create `PaymentSubmission { orderId, method: 'INSTAPAY', proofMediaId, amount: order.total, status: 'PAYMENT_SUBMITTED', note: 'مستلم عبر تليجرام', source: 'TELEGRAM', telegramChatId: chatId, telegramMessageId: String(messageId), telegramUpdateKey: key }`; if `order.paymentStatus in ['UNPAID','REJECTED','FAILED']` update order `paymentStatus: 'PAYMENT_SUBMITTED'`; create order event `PAYMENT_PROOF_SUBMITTED` `previousValue: order.paymentStatus`, `newValue: 'PAYMENT_SUBMITTED'`, note `تم استلام إثبات الدفع عبر تيليجرام`, visibility `CUSTOMER`, actorType `CUSTOMER`; update link `state: 'RECEIVED'`. On unique conflict (P2002 on `telegramUpdateKey`) return `duplicate`.
  7. `await notifyPaymentSubmitted({ id: order.id, number: order.number, total: order.total }, { inAppBody: \`استلمنا دفع ${order.customerName} عبر InstaPay بمبلغ ${order.total} EGP — إثبات: تيليجرام\`, dedupeKey: \`payment-submitted:${submission.id}\` })`.
  8. Send `تم استلام الصورة ✅ جاري التحقق من التحويل...`.
  9. `deps.runOcr(buffer)` (catch → `ocrFailed = true`, text `''`, confidence 0). Evaluate with `evaluatePaymentReceipt({ text, orderTotal: order.total, orderCreatedAt: order.createdAt, now: now(), instapayHandle: instapayHandle(), recipientName: process.env.INSTAPAY_RECIPIENT_NAME || null })`.
  10. `forcedReview = hadPriorRejection` (if forced or ocrFailed → outcome `NEEDS_REVIEW`, never auto). Call shared `applyOcrOutcome(...)` (below). Return action `auto_verified` | `needs_review` | `discarded`; after `discarded` send no customer message.
- Shared `applyOcrOutcome` used by photo path and `verifyWebSubmission(submissionId)`:
  - Build `ocrSummary: TelegramOcrSummary` (decision after forced/ocr-failed downgrade, checks, reasons, extracted, confidence, forcedReview, ocrFailed).
  - Inside one `prisma.$transaction`:
    1. Re-read submission; require `status === 'PAYMENT_SUBMITTED'`; else return `{ applied: false }`.
    2. Latest pending check: `tx.paymentSubmission.findFirst({ where: { orderId: sub.orderId, status: { in: ['PAYMENT_SUBMITTED','UNDER_VERIFICATION'] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })`; must equal `sub.id`, else `{ applied: false }`.
    3. Re-read order with `items`; require `order.paymentStatus in ['UNPAID','PAYMENT_SUBMITTED','UNDER_VERIFICATION']` and `order.status not in ['CANCELLED','REFUNDED']`; else `{ applied: false }`.
    4. For `AUTO_VERIFY` also require no `paymentSubmission` with `status: 'REJECTED'` for order and `order.paymentStatus !== 'REJECTED'`; if violated downgrade decision to `NEEDS_REVIEW` (summary `forcedReview: true`) and continue as needs-review.
    5. `AUTO_VERIFY` writes: submission `{ status: 'VERIFIED', verifiedAt: now, autoVerified: true, ocrSummary, reference: extracted.reference || sub.reference, note: 'تم التحقق تلقائيًا عبر OCR' }`; order `{ paymentStatus: 'PAID', paymentVerifiedAt: now, paymentRef: order.paymentRef || extracted.reference || null, collectedAt: order.collectedAt ?? now }`; if `order.paymentFee === null`, compute fee exactly like `updateOrder` (`getSetting<typeof DEFAULT_FINANCE>('finance')`, `paymentFeePercent`, `paymentFeeFixed`, `roundMoney`, clamp negative to 0) and set `paymentFee`; if `['AWAITING_PAYMENT','PLACED'].includes(order.status) && canTransition(order.status, 'CONFIRMED')` → set `status: 'CONFIRMED'` and mapped `fulfillmentStatus = fulfillmentForStatus('CONFIRMED')` when mapped; create `OrderEvent`s actorType `SYSTEM`, adminId null, visibility `CUSTOMER`: `PAYMENT_STATUS_CHANGED` (previousValue old, newValue `PAID`), `STATUS_CHANGED` (fromStatus old, toStatus `CONFIRMED`) when changed, `PAYMENT_VERIFIED` note `تم التحقق تلقائيًا من التحويل عبر OCR` when old status was `AWAITING_PAYMENT`; if `linkId` given update link `state: 'AUTO_VERIFIED'`. Return `{ applied: true, decision, order, previousPaymentStatus, linkId, chatId }`.
    6. `NEEDS_REVIEW` writes: submission `{ status: 'UNDER_VERIFICATION', ocrSummary, reference: extracted.reference || sub.reference, note: ocrFailed ? 'تعذر قراءة إثبات الدفع — يحتاج مراجعة' : 'التحقق الآلي لم يطابق كل الشروط — يحتاج مراجعة' }`; if `order.paymentStatus in ['PAYMENT_SUBMITTED','UNPAID']` update order `paymentStatus: 'UNDER_VERIFICATION'`; create `OrderEvent` `PAYMENT_STATUS_CHANGED` previous old newValue `UNDER_VERIFICATION`, note same, visibility `CUSTOMER`, actorType `SYSTEM`; if `linkId` update link `state: 'NEEDS_REVIEW'`. Return applied info.
  - Post-commit when applied:
    - `AUTO_VERIFY` (only if order transitioned to PAID, i.e. previousPaymentStatus !== 'PAID'):
      - `createNotification` `type: 'PAYMENT_VERIFIED'`, `category: 'payments'`, title/body/push copied verbatim from `updateOrder` in `src/server/orders.ts` (lines with `PAYMENT_VERIFIED` notification; `dedupeKey: \`payment-verified:${order.id}\``, `relatedOrderId`, push url `/admin/orders/${order.id}`).
      - `dispatchAutomationTrigger('PAYMENT_VERIFIED', \`order.payment.verified:${order.id}\`, payload)` with the same payload shape as `updateOrder`: `{ orderId, orderNumber, total, paymentMethod, paymentStatus: 'PAID', orderStatus: nextStatus, customerId, items: items.map({productId,size,qty}) }`.
      - If `chatId`: send `✅ تم تأكيد الدفع بنجاح — أوردر <b>${escape(order.number)}</b> بقى مؤكد وهنبدأ تجهيزه.`
      - `deps.notifyAdmin(\`✅ تحقق تلقائي — أوردر ${order.number} — ${order.total} EGP\`, order.id)`.
    - `NEEDS_REVIEW`:
      - `notifyPaymentVerificationRequired({ id: order.id, number: order.number, status: 'UNDER_VERIFICATION' })`.
      - `deps.notifyAdmin(\`⚠️ محتاج تأكيد يدوي — أوردر ${order.number} — ${order.total} EGP\n${ocrFailed ? 'تعذر قراءة الصورة' : (reasons.join(', ') || 'مراجعة مطلوبة')}\`, order.id)`.
      - If customer message enabled (Telegram photo path, or web path when chat linked) and `chatId`: send `📸 استلمنا سكرين التحويل. التحقق الآلي مش مطابق 100%، فريق SNAKE هيراجع التحويل ويأكد الدفع قريبًا.` (Never claims paid.)
  - If `{ applied: false }`: log sanitized `console.warn('discarded stale OCR result', submissionId)` and return `discarded` (no messages, no notifications).
- `verifyWebSubmission(submissionId, deps)`: load submission + order; if missing or status !== `PAYMENT_SUBMITTED` → `{ decision: 'SKIPPED', paymentStatus: order?.paymentStatus || 'PAYMENT_SUBMITTED' }`. If `proofMediaId` null or proof media URL is not a `data:image/` data URL → return `{ decision: 'SKIPPED', paymentStatus: order.paymentStatus }` (leaves `PAYMENT_SUBMITTED`). Decode base64 buffer; run OCR (catch → ocrFailed); determine prior rejection (any `REJECTED` submission for order excluding this id, or order `paymentStatus === 'REJECTED'`); latest link with `chatId not null` (orderBy `updatedAt desc`) for `linkId`/`chatId`; call shared outcome with `sendCustomerOnNeedsReview: false` (auto-verify still sends confirmation if chat linked). Return `{ decision, paymentStatus: decision === 'AUTO_VERIFY' ? 'PAID' : 'UNDER_VERIFICATION' }` or `{ decision: 'NEEDS_REVIEW', paymentStatus: 'UNDER_VERIFICATION' }`.
- `syncManualPaymentDecision(orderId, paymentStatus, options)`: wrapped in try/catch (never throws). Find order + latest link with `chatId not null` (orderBy updatedAt desc). Update open submissions (`PAYMENT_SUBMITTED`, `UNDER_VERIFICATION`) with `status: paymentStatus === 'PAID' ? 'VERIFIED' : 'REJECTED'`, `verifiedAt: now`, `verifiedById: options.adminId ?? null`, `rejectionReason: paymentStatus === 'REJECTED' ? (options.reason?.trim() || 'مرفوض') : null`. If `REJECTED`, update that linked link `state: 'NEEDS_REVIEW'`. Customer Telegram message only when a linked chat exists AND `options.previousPaymentStatus !== paymentStatus`: PAID → `✅ تم تأكيد الدفع بنجاح — أوردر <b>${escape(order.number)}</b> بقى مؤكد وهنبدأ تجهيزه.`; REJECTED → `❌ تم رفض إثبات الدفع — أوردر <b>${escape(order.number)}</b>${reason ? \`\nالسبب: ${escape(reason)}\` : ''}\nتقدر تبعت سكرين تحويل جديد هنا أو من صفحة الأوردر.`

- [ ] **Step 1: Write the failing DB-backed test** `tests/payment-telegram-service.test.ts`

Helper skeleton (cleanup in `finally`):
```ts
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prisma } from '../src/lib/db';
import {
  getOrCreateOrderTelegramLink, handleTelegramUpdate, verifyWebSubmission, syncManualPaymentDecision,
  type PaymentTelegramDeps,
} from '../src/server/payment-telegram';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ORDER_CREATED = new Date('2026-12-24T15:00:00Z');
const NOW = new Date('2026-12-24T16:00:00Z');
const GOOD_TEXT = ['إنستاباي', 'المبلغ: 1,500.00 جنيه', 'إلى: ahmed@instapay', 'التاريخ: 24/12/2026 05:30 م', 'رقم العملية: IPN-884412'].join('\n');
const BAD_TEXT = GOOD_TEXT.replace('1,500.00', '1,400.00');

const createdOrderIds: string[] = [];
const createdMediaIds: string[] = [];
const rateChatIds: string[] = [];
const savedEnv = { instapay: process.env.INSTAPAY_URL, name: process.env.INSTAPAY_RECIPIENT_NAME };

async function makeOrder(opts: { total?: number; paymentStatus?: string; status?: string } = {}) {
  const total = opts.total ?? 1500;
  const order = await prisma.order.create({
    data: {
      number: `TST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: opts.status ?? 'AWAITING_PAYMENT',
      paymentMethod: 'INSTAPAY',
      paymentStatus: opts.paymentStatus ?? 'UNPAID',
      subtotal: total, shipping: 0, total,
      customerName: 'Test Customer', phone: `010${Math.floor(10000000 + Math.random() * 89999999)}`,
      city: 'Cairo', address: '123 Test Street, Cairo',
      accessToken: crypto.randomBytes(24).toString('hex'),
      createdAt: ORDER_CREATED,
    },
  });
  createdOrderIds.push(order.id);
  return order;
}

function fakeDeps(overrides: Partial<PaymentTelegramDeps> = {}) {
  const sent: { chatId: string; text: string }[] = [];
  const admin: string[] = [];
  const deps: PaymentTelegramDeps = {
    now: () => NOW,
    sendMessage: async (chatId, text) => { sent.push({ chatId, text }); return true; },
    notifyAdmin: async (text) => { admin.push(text); },
    getFile: async () => ({ filePath: 'photos/p.jpg', fileSize: PNG.length }),
    downloadFile: async () => PNG,
    runOcr: async () => ({ text: GOOD_TEXT, confidence: 92 }),
    ...overrides,
  };
  return { deps, sent, admin };
}

function photoUpdate(chatId: string, messageId: number) {
  return { update_id: messageId, message: { message_id: messageId, chat: { id: Number(chatId) }, photo: [{ file_id: 'file-1', width: 1280, height: 720, file_size: PNG.length }] } };
}
function startUpdate(chatId: string, messageId: number, token: string) {
  return { update_id: messageId, message: { message_id: messageId, chat: { id: Number(chatId) }, text: `/start ${token}` } };
}
async function linkChat(orderId: string, chatId: string) {
  const link = await getOrCreateOrderTelegramLink(orderId, { now: () => NOW });
  await handleTelegramUpdate(startUpdate(chatId, 100, link.token), fakeDeps().deps);
  rateChatIds.push(chatId);
  return link;
}
async function cleanup() {
  if (createdOrderIds.length) {
    await prisma.notification.deleteMany({ where: { relatedOrderId: { in: createdOrderIds } } });
    for (const id of createdOrderIds) {
      const media = await prisma.paymentSubmission.findMany({ where: { orderId: id }, select: { proofMediaId: true } });
      for (const m of media) if (m.proofMediaId) createdMediaIds.push(m.proofMediaId);
    }
    await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
  }
  if (createdMediaIds.length) await prisma.mediaAsset.deleteMany({ where: { id: { in: createdMediaIds } } });
  if (rateChatIds.length) await prisma.rateLimitBucket.deleteMany({ where: { key: { in: rateChatIds.map((c) => `telegram-proof:${c}`) } } });
  if (savedEnv.instapay === undefined) delete process.env.INSTAPAY_URL; else process.env.INSTAPAY_URL = savedEnv.instapay;
  if (savedEnv.name === undefined) delete process.env.INSTAPAY_RECIPIENT_NAME; else process.env.INSTAPAY_RECIPIENT_NAME = savedEnv.name;
}
```

Test cases (each its own `async function`, run sequentially in `main()` and `finally { await cleanup(); await prisma.$disconnect(); }`):
1. **link lifecycle**: `getOrCreateOrderTelegramLink(order.id, { now: () => NOW })` twice → same token; `expiresAt.getTime() === NOW.getTime() + 72*3600*1000`; set `expiresAt` to past via prisma → next call returns a different token.
2. **/start binding**: link + `startUpdate(chatA, 100, token)` → `{ handled: true, action: 'linked' }`; link row `chatId === chatA`, `state === 'LINKED'`, `linkedAt` set; fake send contains `order.number` and `1500 EGP`. Second `startUpdate(chatB, 101, token)` → action `chat_mismatch`, link still chatA. Unknown valid token → `invalid_token`.
3. **photo auto-verify**: set `process.env.INSTAPAY_URL = 'ahmed@instapay'`; link chatA; `photoUpdate(chatA, 201)` → action `auto_verified`. Assert DB: order `paymentStatus 'PAID'`, `status 'CONFIRMED'`, `paymentVerifiedAt` non-null, `paymentRef 'IPN-884412'`, `paymentFee` not null; submission `status 'VERIFIED'`, `autoVerified true`, `source 'TELEGRAM'`, `telegramUpdateKey \`tg:${chatA}:201\``, `reference 'IPN-884412'`, `proofMediaId` non-null, `ocrSummary.decision === 'AUTO_VERIFY'`, `ocrSummary.checks` all true; link `state 'AUTO_VERIFIED'`; notification exists `type 'PAYMENT_VERIFIED'` with `dedupeKey \`payment-verified:${order.id}\``; events include `PAYMENT_STATUS_CHANGED`, `STATUS_CHANGED`, `PAYMENT_VERIFIED` with `actorType 'SYSTEM'`; `sent` includes a confirmation containing `تم تأكيد الدفع`; `admin` last contains `تحقق تلقائي`.
4. **mismatch needs review**: link chatA; `runOcr` returns `BAD_TEXT` → action `needs_review`; order `paymentStatus 'UNDER_VERIFICATION'`, status still `AWAITING_PAYMENT`; submission `UNDER_VERIFICATION`, `autoVerified false`, `ocrSummary.checks` `{ amount: false, recipient: true, date: true }`, `ocrSummary.reasons ['AMOUNT_MISMATCH']`; link `NEEDS_REVIEW`; notification `PAYMENT_VERIFICATION_REQUIRED` with `dedupeKey \`payment-verification:${order.id}:UNDER_VERIFICATION\``; `admin` contains `محتاج تأكيد يدوي`; customer messages do NOT contain `تم تأكيد الدفع` and include `مراجعته وتأكيده` (or the review copy).
5. **duplicate update idempotency**: mismatch flow with `runOcr` BAD; call same `photoUpdate(chatA, 301)` twice → second returns `{ action: 'duplicate' }`; submission count for order === 1; `sent.length` unchanged after second call; `notifyAdmin` called once.
6. **OCR failure fallback**: `runOcr` throws `new Error('engine boom')` → action `needs_review`; submission `UNDER_VERIFICATION`, `ocrSummary.ocrFailed true`, `ocrSummary.decision 'NEEDS_REVIEW'`; order `UNDER_VERIFICATION`.
7. **resubmission after NEEDS_REVIEW may auto-verify**: first BAD photo msg 401 → `needs_review`; second GOOD photo msg 402 → action `auto_verified`; oldest submission `status 'SUPERSEDED'`; newest `VERIFIED` + `autoVerified`; order `PAID` + `CONFIRMED`.
8. **prior manual rejection blocks auto-verify**: create order `paymentStatus: 'REJECTED'`; create a `paymentSubmission` `{ orderId, status: 'REJECTED', method: 'INSTAPAY', amount: 1500, rejectionReason: 'قديم' }`; link chat; GOOD photo → action `needs_review`; newest submission `UNDER_VERIFICATION`, `autoVerified false`, `ocrSummary.checks` all true, `ocrSummary.forcedReview true`; order not `PAID` (`UNDER_VERIFICATION`).
9. **delayed OCR discarded after cancellation**: `runOcr: async () => { await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } }); return { text: GOOD_TEXT, confidence: 90 }; }`; photo → action `discarded`; order stays `CANCELLED` (not PAID), submission stays `PAYMENT_SUBMITTED`, no `PAYMENT_VERIFIED` notification, no `sent` confirmation message.
10. **delayed OCR discarded when superseded**: `runOcr` hook creates a newer pending `PaymentSubmission` for the order before resolving GOOD; photo → `discarded`, order stays unpaid; older submission not verified.
11. **invalid image**: `downloadFile: async () => Buffer.from('not-an-image')` → action `invalid_image`; zero submissions; order stays `UNPAID`; `sent` includes `مش قادر أقرأ الصورة`.
12. **manual sync PAID / REJECTED**: set up linked order + pending submission `UNDER_VERIFICATION` via prisma; `syncManualPaymentDecision(order.id, 'PAID', { adminId: admin.id, previousPaymentStatus: 'UNDER_VERIFICATION', deps })` (use an existing AdminUser id from `prisma.adminUser.findFirst()`; assert `sent` contains `تم تأكيد الدفع`; submission `VERIFIED`, `verifiedById === admin.id`). Then second order pending submission; call REJECTED with `{ reason: 'الصورة مش واضحة', previousPaymentStatus: 'UNDER_VERIFICATION', adminId }` → submission `REJECTED` with `rejectionReason 'الصورة مش واضحة'`; link `NEEDS_REVIEW`; `sent` contains `تم رفض` and the reason. No linked chat order → call resolves without send/throw.
13. **verifyWebSubmission**: create order + `PaymentSubmission` with `source 'WEB'` and `proofMedia` data URL PNG; link a chat (via link row update chatId); `runOcr` returns GOOD → `{ decision: 'AUTO_VERIFY', paymentStatus: 'PAID' }`; order `PAID` + `CONFIRMED`; `sent` confirmation sent to that chat. Second order reference-only submission (`proofMediaId: null`, `reference: 'REF-123'`) → `runOcr` must not be called (flag), result `{ decision: 'SKIPPED', paymentStatus: 'PAYMENT_SUBMITTED' }`, order unchanged.

- [ ] **Step 2: Run test to verify it fails** — `npx tsx tests/payment-telegram-service.test.ts`.

- [ ] **Step 3: Implement `src/server/payment-telegram.ts`** per pinned rules above. Reuse `dec`/`roundMoney` from `@/lib/decimal`; copy the exact `PAYMENT_VERIFIED` notification strings from `src/server/orders.ts`. Import `instapayHandle` from `@/lib/instapay`; `validateImageBuffer`, `sanitizeUploadFilename` from `@/lib/image-validation`; `getSetting`, `DEFAULT_FINANCE` from `@/server/settings`. Do not store raw OCR text in `ocrSummary`.

- [ ] **Step 4: Run test to verify it passes** — expect `payment-telegram-service.test.ts: all assertions passed`.

- [ ] **Step 5: Commit**
```bash
git add src/server/payment-telegram.ts tests/payment-telegram-service.test.ts
git commit -m "feat: add telegram payment verification service"
```

---

### Task 5: Webhook/admin routes, web proof OCR wiring, setup CLI, COD regression

**Files:**
- Create: `src/app/api/telegram/webhook/route.ts`, `src/app/api/admin/telegram/webhook/route.ts`, `tools/telegram-setup.ts`
- Modify: `src/app/api/orders/[id]/payment/route.ts`, `src/app/api/admin/orders/route.ts` (shared file, selective staging)
- Test: `tests/telegram-webhook-route.test.ts`, `tests/cod-regression.test.ts`

**Interfaces:**
- Consumes: `verifyWebhookSecret` (Task 1), Telegram adapter (Task 3), `handleTelegramUpdate`, `verifyWebSubmission`, `syncManualPaymentDecision` (Task 4).
- Produces admin webhook `GET` response shape:
```ts
{ ok: true; configured: boolean; botUsername: string; expectedUrl: string;
  me: { ok: boolean; username?: string; error?: string };
  webhook: { ok: boolean; url?: string; pendingUpdateCount?: number; lastError?: string; error?: string } }
```
Admin webhook `POST` response: `{ ok: boolean; url?: string; error?: string }`.

- [ ] **Step 1: Write failing tests**

`tests/telegram-webhook-route.test.ts`:
```ts
import assert from 'node:assert/strict';
import { POST, GET } from '../src/app/api/telegram/webhook/route';

async function main() {
  const saved = process.env.TELEGRAM_WEBHOOK_SECRET;
  process.env.TELEGRAM_WEBHOOK_SECRET = 'route-secret';
  const url = 'http://localhost/api/telegram/webhook';
  const call = (headers: Record<string, string>, body = '{}') =>
    POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body }));

  assert.equal((await call({ 'x-telegram-bot-api-secret-token': 'wrong' })).status, 401);
  assert.equal((await call({})).status, 401);
  assert.equal((await call({ 'x-telegram-bot-api-secret-token': 'route-secret' }, '{bad json')).status, 200);
  const ok = await call({ 'x-telegram-bot-api-secret-token': 'route-secret' }, JSON.stringify({ update_id: 1 }));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).ok, true);
  assert.equal((await GET()).status, 405);

  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  assert.equal((await call({ 'x-telegram-bot-api-secret-token': '' })).status, 401);
  if (saved === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET; else process.env.TELEGRAM_WEBHOOK_SECRET = saved;
  console.log('telegram-webhook-route.test.ts: all assertions passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
```

`tests/cod-regression.test.ts`: create a temporary active product with one size stock 2 (unique id/slug, price 500, name, active true, status `'ACTIVE'`), call `createOrder({ customerName: 'Test COD', phone: '01012345678', city: 'Cairo', address: '123 Test Street, Cairo', paymentMethod: 'COD', items: [{ productId, size, qty: 1 }] })` from `src/lib/orders.ts`; assert `order.status === 'PLACED'`, `order.paymentStatus === 'UNPAID'`, `order.paymentMethod === 'COD'`; cleanup order, notifications (`relatedOrderId`), customer by phone, product, any inventory movements, and restore size stock deleted with product in `finally`. If checkout settings disable COD in DB, fail with a clear message (do not silently skip).

- [ ] **Step 2: Run tests to verify they fail** — modules/routes missing.

- [ ] **Step 3: Implement**
  - `src/app/api/telegram/webhook/route.ts`: export `dynamic = 'force-dynamic'`, `maxDuration = 60`. `POST`: compare header `x-telegram-bot-api-secret-token` with `process.env.TELEGRAM_WEBHOOK_SECRET || ''` via `verifyWebhookSecret`; 401 JSON `{ ok: false }` on mismatch. Read body text; if length > 1_000_000 return 413; parse JSON (invalid JSON → 200 `{ ok: true }`); `await handleTelegramUpdate(update)` inside try/catch logging only sanitized message; always return 200 `{ ok: true }`. `GET` → 405.
  - `src/app/api/admin/telegram/webhook/route.ts`: `GET` guarded by `requireAdminApi('settings.manage')`; returns shape above using `getTelegramConfig()`, `telegramBotUsername()`, `getTelegramMe()`, `getTelegramWebhookInfo()`, `expectedUrl = \`${config?.siteUrl || ''}/api/telegram/webhook\``. `POST` guarded by `requireMutationOrigin(request)` then `requireAdminApi('settings.manage')`; if `!isTelegramConfigured()` → 400 `{ ok: false, error: 'بوت تيليجرام غير مهيأ على السيرفر' }`; if no `webhookSecret` → 400 `{ ok: false, error: 'TELEGRAM_WEBHOOK_SECRET غير مهيأ' }`; call `setTelegramWebhook(\`${config.siteUrl}/api/telegram/webhook\`, config.webhookSecret)`; `logActivity({ adminId: admin.id, action: 'TELEGRAM_WEBHOOK_REGISTERED', resourceType: 'Integration', summary: 'تسجيل Webhook بوت تيليجرام' })`; return `{ ok, url, error }`. Never return or log the token/secret.
  - `tools/telegram-setup.ts`: try `process.loadEnvFile('.env')` (catch ignore); argv command `status` (default) prints configured flag, bot username from `getTelegramMe()`, webhook URL/pending/lastError from `getTelegramWebhookInfo()` — never prints token; `set` requires `getTelegramConfig()` + non-empty `webhookSecret`, calls `setTelegramWebhook(\`${siteUrl}/api/telegram/webhook\`, secret)`; `delete` calls `deleteTelegramWebhook()`; non-zero exit on failure.
  - Modify `src/app/api/orders/[id]/payment/route.ts`: add `export const maxDuration = 60`; import `verifyWebSubmission`; in submission creation include `source: 'WEB'` and before `tx.paymentSubmission.create` supersede older pending submissions (`status in ['PAYMENT_SUBMITTED','UNDER_VERIFICATION']` → `SUPERSEDED`); after `notifyPaymentSubmitted`, let `paymentStatus = 'PAYMENT_SUBMITTED'`; if `proofMediaId`, call `verifyWebSubmission(result.id)` in try/catch (catch logs sanitized) and set `paymentStatus = outcome.paymentStatus`; return `{ ok: true, submissionId: result.id, paymentStatus }`.
  - Modify `src/app/api/admin/orders/route.ts`: import `syncManualPaymentDecision` from `@/server/payment-telegram`; replace the existing inline `if (body.paymentStatus) { ... latest submission update ... }` block with after `updateOrder`:
    ```ts
    const requestedPayment = body.paymentStatus === undefined ? null : String(body.paymentStatus).toUpperCase();
    if (requestedPayment === 'PAID' || requestedPayment === 'REJECTED') {
      try {
        await syncManualPaymentDecision(id, requestedPayment, {
          adminId: admin.id,
          reason: String(body.overrideReason || body.internalNote || ''),
          previousPaymentStatus: before?.paymentStatus || null,
        });
      } catch (e) {
        console.error('manual payment sync failed', e instanceof Error ? e.message : 'unknown');
      }
    }
    ```
    (Keep `logActivity` and response unchanged.)

- [ ] **Step 4: Run tests** — `npx tsx tests/telegram-webhook-route.test.ts` and `npx tsx tests/cod-regression.test.ts` pass; `npx tsx tests/payment-telegram-service.test.ts` still passes (service now is the single submission updater).

- [ ] **Step 5: Commit** (selective staging for `src/app/api/admin/orders/route.ts` and `src/app/api/orders/[id]/payment/route.ts` if parallel hunks exist)
```bash
git add src/app/api/telegram/webhook/route.ts src/app/api/admin/telegram/webhook/route.ts tools/telegram-setup.ts tests/telegram-webhook-route.test.ts tests/cod-regression.test.ts src/app/api/orders/[id]/payment/route.ts src/app/api/admin/orders/route.ts
git commit -m "feat: wire telegram webhook and web proof ocr"
```

---

### Task 6: Customer order page Telegram panel + status polling

**Files:**
- Create: `src/app/api/orders/[id]/payment-status/route.ts`, `src/components/TelegramPaymentPanel.tsx`, `src/components/OrderPaymentPoller.tsx`
- Modify: `src/app/order/[id]/page.tsx` (shared file, selective staging)
- Test: `tests/payment-status-route.test.ts`

**Interfaces:**
- Consumes: `getOrCreateOrderTelegramLink` (Task 4), `getTelegramConfig` (Task 3), `telegramDeepLink` (Task 1), `instapayConfig` from `@/lib/instapay`, existing `CopyButton`.
- Produces:
  - `GET /api/orders/[id]/payment-status?t=<token>` → `{ ok: true, paymentStatus: string, orderStatus: string, linkState: string | null }` or 404.
  - `<TelegramPaymentPanel orderNumber={string} total={number} instapay={InstapayConfig | null} deepLink={string | null} linkState={string | null} botUsername={string} />` (server component).
  - `<OrderPaymentPoller orderId={string} token={string} active={boolean} initialPaymentStatus={string} initialLinkState={string | null} />` (client component).

- [ ] **Step 1: Write failing test** `tests/payment-status-route.test.ts`: create an order with `accessToken = 'a'.repeat(48)` and a `TelegramOrderLink` `state: 'NEEDS_REVIEW'`, `expiresAt` future; call `GET(new Request(\`http://localhost/api/orders/${id}/payment-status?t=wrong\`), { params: Promise.resolve({ id }) })` → 404; correct token → 200 body `{ ok: true, paymentStatus: 'UNPAID', orderStatus: 'AWAITING_PAYMENT', linkState: 'NEEDS_REVIEW' }`; cleanup order. (No `next/headers` used, safe under tsx.)

- [ ] **Step 2: Run test to verify it fails**.

- [ ] **Step 3: Implement**
  - `payment-status/route.ts`: `dynamic = 'force-dynamic'`; `GET(request, ctx)` find order select `{ accessToken, paymentStatus, status, telegramLinks: { orderBy: { updatedAt: 'desc' }, take: 1, select: { state: true } } }`; timing-safe token compare identical to payment route (`if (order.accessToken && order.accessToken !== token) 404`; empty provided with accessToken → 404); return `{ ok: true, paymentStatus, orderStatus: status, linkState: telegramLinks[0]?.state ?? null }` with `Cache-Control: no-store`.
  - `TelegramPaymentPanel.tsx`: server component using existing `st-pay-instapay` / `st-btn` / `st-pay-steps` classes and `CopyButton`. Section kicker `PAYMENT / INSTAPAY + TELEGRAM` + amount `{total} EGP`. Step 1: `instapay?.kind === 'link'` → `<a className="st-btn st-btn--block" href={instapay.url} target="_blank" rel="noreferrer">افتح إنستاباي</a>`; `kind === 'handle'` → address block with `<code dir="ltr">{instapay.handle}</code>` + `<CopyButton value={instapay.handle} label="نسخ العنوان" />` + note to transfer the exact total. No anchor/redirect when handle. Step 2 when `deepLink`: title `ابعت سكرين التحويل على تيليجرام`; anchor `href={deepLink}` target `_blank` rel `noreferrer` label `افتح تيليجرام (@${botUsername}) وابعت سكرين التحويل`; note: linked states (`linkState && linkState !== 'PENDING'`) → `تم ربط المحادثة ✅ ابعت سكرين التحويل هناك وهيتم التحقق تلقائيًا.` else `اضغط الزر، ابعت /start، وبعدها ابعت صورة سكرين التحويل.`; if `!deepLink` render nothing for step 2.
  - `OrderPaymentPoller.tsx`: `'use client'`; uses `useRouter` from `next/navigation`; `useEffect` interval 5000ms while `active`; skip when `document.hidden`; fetch status endpoint; on success compare `paymentStatus`, `orderStatus`, `linkState` to refs; if changed call `router.refresh()` and update refs; stop interval on terminal (`paymentStatus === 'PAID'` or `'REFUNDED'` or `orderStatus === 'CANCELLED'`); cleanup interval on unmount; render null.
  - `src/app/order/[id]/page.tsx`: imports `getTelegramConfig`, `getOrCreateOrderTelegramLink`, `telegramDeepLink`, `TelegramPaymentPanel`, `OrderPaymentPoller`. After `showInstapay` compute when `showInstapay`: `const tgConfig = getTelegramConfig(); const tgLink = tgConfig ? await getOrCreateOrderTelegramLink(order.id) : null; const tgDeepLink = tgConfig && tgLink ? telegramDeepLink(tgConfig.username, tgLink.token) : null;`. Inside `showInstapay` block:
    - Render `<OrderPaymentPoller orderId={order.id} token={token} active initialPaymentStatus={order.paymentStatus} initialLinkState={tgLink?.state ?? null} />` once.
    - In `underReview` branch: after existing alert/submission note, when `tgConfig && tgDeepLink` render `<TelegramPaymentPanel orderNumber={order.number} total={order.total} instapay={instapayConfig()} deepLink={tgDeepLink} linkState={tgLink?.state ?? null} botUsername={tgConfig.username} />`.
    - In non-underReview branch: when `tgConfig && tgDeepLink` render the panel before the existing rejection notice/proof form and do NOT render the old `payConfig?.kind === 'handle' | 'link'` blocks (panel already shows step 1); when Telegram is not configured, keep old markup unchanged. Keep `<PaymentProofForm ... />` always under the non-underReview branch (it acts as the alternative "أو ارفع التحويل من هنا"; consider passing a heading/note if component supports it, otherwise leave as-is).

- [ ] **Step 4: Run test + typecheck** — `npx tsx tests/payment-status-route.test.ts` passes; `npx tsc --noEmit` clean.

- [ ] **Step 5: Commit** (selective staging for `src/app/order/[id]/page.tsx`)
```bash
git add src/app/api/orders/[id]/payment-status/route.ts src/components/TelegramPaymentPanel.tsx src/components/OrderPaymentPoller.tsx src/app/order/[id]/page.tsx tests/payment-status-route.test.ts
git commit -m "feat: add telegram payment panel and status polling"
```

---

### Task 7: Admin order OCR badges + settings Telegram status

**Files:**
- Modify: `src/components/admin/OrderDetailClient.tsx` (shared file, selective staging)
- Create: `src/components/admin/TelegramWebhookPanel.tsx`
- Modify: `src/components/admin/SettingsClient.tsx` (shared file, selective staging)

**Interfaces:**
- Consumes: admin webhook `GET`/`POST` (Task 5), `adminFetch`, `useAdminToast` from `@/components/admin/AdminUI`.
- Produces: `TelegramWebhookPanel` client component (no props) calling `/api/admin/telegram/webhook`.

- [ ] **Step 1: Update `OrderDetailClient.tsx`**
  - Extend `Submission` type with `source?: string | null`, `autoVerified?: boolean`, `ocrSummary?: { decision?: string; checks?: { amount?: boolean; recipient?: boolean; date?: boolean }; reasons?: string[]; extracted?: { amount?: number | null; date?: string | null; reference?: string | null }; confidence?: number; ocrFailed?: boolean; forcedReview?: boolean } | null`.
  - In each submission row render: source badge (`TELEGRAM` → `تيليجرام`, otherwise `الموقع`), `autoVerified` → `تحقق تلقائي ✅`, and when `ocrSummary` exists a line with `المبلغ {check ? '✓' : '✗'} · المستلم {check ? '✓' : '✗'} · التاريخ {check ? '✓' : '✗'}` plus extracted amount/date/reference when present and mapped reasons: `AMOUNT_MISSING` → `المبلغ غير مقروء`, `AMOUNT_MISMATCH` → `المبلغ غير مطابق`, `RECIPIENT_UNVERIFIED` → `المستلم غير مطابق`, `DATE_MISSING` → `التاريخ غير مقروء`, `DATE_OUT_OF_RANGE` → `التاريخ خارج النطاق`; `ocrFailed` → `تعذر قراءة الصورة`; `forcedReview` → `مراجعة إلزامية (رفض سابق)`. Keep existing proof link/reference/verify/reject controls unchanged; no new approval flow.

- [ ] **Step 2: Create `TelegramWebhookPanel.tsx` + wire into `SettingsClient.tsx`**
  - `TelegramWebhookPanel`: `'use client'`; state loading/status/busy; `load()` calls `adminFetch<...>('/api/admin/telegram/webhook')`; renders `ad-card` titled `بوت تيليجرام للدفع` with rows: configured yes/no, bot username, expected webhook URL, registered webhook url or `غير مسجل`, pending updates, last error; button `تسجيل Webhook` disabled while busy → `adminFetch('/api/admin/telegram/webhook', { method: 'POST', json: {} })`, toast result, reload; if not configured show honest hint that `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` / `NEXT_PUBLIC_SITE_URL` must be set on the server, never print secret values.
  - `SettingsClient.tsx`: in `GROUPS` notifications fields, update `telegramEnabled`/`telegramChatId` labels/help to remove placeholder/later-integration wording (e.g., telegramEnabled help: `إشعارات الأدمن عبر بوت SNAKE المخصص (@SNAKE0x01_BOT).`; telegramChatId help: `Chat ID المحادثة اللي هتستقبل إشعارات الأدمن.`); in the group form render, after the fields map for `activeGroup.key === 'notifications'`, insert `<TelegramWebhookPanel />`. Keep all other settings fields/logic intact.

- [ ] **Step 3: Verify** — `npx tsc --noEmit` clean (and `npm run build` in Task 8).

- [ ] **Step 4: Commit** (selective staging for the two shared files)
```bash
git add src/components/admin/OrderDetailClient.tsx src/components/admin/SettingsClient.tsx src/components/admin/TelegramWebhookPanel.tsx
git commit -m "feat: show ocr payment checks and telegram bot status in admin"
```

---

### Task 8: Setup docs, env, deployment and final verification

**Files:**
- Modify: `.env.example`
- Create: `docs/PAYMENT_TELEGRAM_OCR.md`
- Untracked local ops: `.env` values (never committed)

- [ ] **Step 1: Write `docs/PAYMENT_TELEGRAM_OCR.md`** covering: what the flow does (InstaPay → Telegram `@SNAKE0x01_BOT` → OCR → auto-verify or `UNDER_VERIFICATION` → one-tap admin confirm; web upload same rules; COD unchanged); env vars (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME=SNAKE0x01_BOT`, optional `INSTAPAY_RECIPIENT_NAME`); local setup (`npx prisma db push`, `npx prisma generate`, `.env` values); Vercel setup (`vercel env add ... production`, redeploy, `npx tsx tools/telegram-setup.ts set` or admin Settings → notifications → تسجيل Webhook); test checklist for real device; auto-verify rules and manual rejection rule; OCR failed/fallback behavior; privacy (raw OCR text not stored, only checks/extracted summary); token rotation via BotFather after live verification; troubleshooting (401 secret mismatch → re-register webhook with same secret; no Telegram panel → env missing; OCR mismatch → `UNDER_VERIFICATION` manual path); explicit note that Belghamdi n8n was not modified and this bot is separate.

- [ ] **Step 2: Local env ops (do not echo secrets)** — in gitignored `.env`: set `TELEGRAM_BOT_USERNAME="SNAKE0x01_BOT"`; ensure a strong `TELEGRAM_WEBHOOK_SECRET` exists (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`); set `TELEGRAM_BOT_TOKEN` to the user-supplied `@SNAKE0x01_BOT` token. If the token is not available in the executing session, ask the user to paste it directly into `.env` rather than chat. Verify `.env` is gitignored and not staged.

- [ ] **Step 3: Run full verification**
  - `npx tsx tests/payment-telegram.test.ts`
  - `npx tsx tests/payment-ocr.test.ts`
  - `npx tsx tests/telegram-adapter.test.ts`
  - `npx tsx tests/payment-telegram-service.test.ts`
  - `npx tsx tests/telegram-webhook-route.test.ts`
  - `npx tsx tests/cod-regression.test.ts`
  - `npx tsx tests/payment-status-route.test.ts`
  - `npx tsx tests/operations.test.ts` and `npx tsx tests/navigation.test.ts` (existing new tests stay green)
  - `npx tsc --noEmit`
  - `npm run build`
  - Expected: all pass; note pre-existing `tests/finance.test.ts` inventoryQty failure unrelated to this feature if `npm test` is run.

- [ ] **Step 4: Commit docs**
```bash
git add .env.example docs/PAYMENT_TELEGRAM_OCR.md
git commit -m "docs: add telegram payment ocr setup guide"
```

- [ ] **Step 5: Deploy + register webhook (operational; track honestly)**
  - Deploy production (`vercel --prod` after env vars are set in Vercel; never print env values).
  - Register webhook: `npx tsx tools/telegram-setup.ts set`, then `npx tsx tools/telegram-setup.ts status` confirms URL + pending count.
  - Run the real-device checklist from the doc: `/start` deep link from an order page; real matching InstaPay screenshot → order becomes `PAID` + `CONFIRMED` on dashboard; mismatched screenshot → `UNDER_VERIFICATION` + admin notification + one-tap confirm; reject → Telegram rejection message and a subsequent good screenshot does not auto-verify; web image upload auto/manual; reference-only web upload stays `PAYMENT_SUBMITTED`; COD order still appears directly as `PLACED`.
  - Do NOT report live Telegram/OCR as working until these real checks pass; then recommend rotating the bot token via BotFather and updating `TELEGRAM_BOT_TOKEN` in `.env`/Vercel.

---

## Self-Review Notes

- **Spec coverage:** data model + helpers (T1), OCR rules incl. Cairo date-only/ambiguous (T2), Telegram/OCR adapters + env (T3), bot intake/link/OCR outcomes/race guards/parity/web OCR/manual sync (T4), webhook + admin webhook + setup CLI + web route + admin PATCH + COD regression (T5), customer panel/poller/status route (T6), admin badges + settings panel (T7), docs/env/deploy/real-device checklist (T8).
- **Review Focus mapping:** (1) T2 indic digits/decimals test; (2) T4 duplicate test; (3) T4 cancelled + superseded delayed-OCR tests; (4) T2 wrong recipient + Cairo day tests; (5) T5 secret 401 tests + T4 invalid image test.
- **Decisions pinned:** OCR evaluation returns `reasons: PaymentReceiptReason[]`; `verifyWebSubmission` returns `{ decision, paymentStatus }`; manual sync owns open-submission updates (admin route's old inline block removed); web needs-review does not send the customer Telegram "under review" message (only auto-verify confirmation if chat linked); photo Telegram path sends both received + outcome messages; `notifyAdminTelegram` escapes plain text; `INSTAPAY_RECIPIENT_NAME` is optional and env-only.
