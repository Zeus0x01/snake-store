# Payment Automation — InstaPay → Telegram → OCR

## What it does

InstaPay customers pay via InstaPay, then send the transfer screenshot to the dedicated SNAKE Telegram bot `@SNAKE0x01_BOT`. The app runs local OCR on the screenshot and either auto-confirms the order as PAID + CONFIRMED, or marks it provisionally paid (UNDER_VERIFICATION) for one-tap admin confirmation. The existing web proof upload uses the same OCR rules. COD behavior is unchanged.

## Environment variables

Server-only (never commit, never expose to browser):

- `TELEGRAM_BOT_TOKEN` — token for `@SNAKE0x01_BOT`
- `TELEGRAM_WEBHOOK_SECRET` — random 32+ chars
- `TELEGRAM_BOT_USERNAME` — default `SNAKE0x01_BOT`
- `INSTAPAY_RECIPIENT_NAME` — optional InstaPay recipient name for OCR matching

Also required:

- `NEXT_PUBLIC_SITE_URL` — production URL (e.g. https://snake-store-drab.vercel.app)
- `INSTAPAY_URL` — existing InstaPay handle or link

## Local setup

1. `npx prisma db push`
2. `npx prisma generate`
3. Set values in gitignored `.env` / `.env.local`.
4. Run tests: `npx tsx tests/payment-telegram.test.ts` etc.

## Vercel setup

1. `vercel env add TELEGRAM_BOT_TOKEN production`
2. `vercel env add TELEGRAM_WEBHOOK_SECRET production`
3. `vercel env add TELEGRAM_BOT_USERNAME production` (value `SNAKE0x01_BOT`)
4. Redeploy.
5. Register webhook: `npx tsx tools/telegram-setup.ts set` or Admin Settings → Notifications → "تسجيل Webhook".

## Test checklist (real device)

- `/start` deep link from an order page opens the bot.
- Real matching InstaPay screenshot → order becomes PAID + CONFIRMED on dashboard.
- Mismatched screenshot → UNDER_VERIFICATION + admin notification + one-tap confirm.
- Reject → Telegram rejection message; a subsequent good screenshot does not auto-verify.
- Web image upload auto/manual paths.
- Reference-only web upload stays PAYMENT_SUBMITTED.
- COD order still appears directly as PLACED.

## Auto-verify rules

Auto-verify only when OCR proves amount AND recipient AND date. Otherwise UNDER_VERIFICATION. A prior manual rejection blocks auto-verify for that order (always manual review).

## OCR failure / fallback

If OCR fails or times out, the proof is still stored and the order becomes UNDER_VERIFICATION for manual review. No customer "paid" message is sent unless paymentStatus === PAID.

## Privacy

Raw OCR text is not stored. Only checks + extracted summary (amount, date, reference) are stored in `ocrSummary`.

## Token rotation

Rotate the bot token via BotFather after live verification; update `TELEGRAM_BOT_TOKEN` in `.env` and Vercel env only.

## Troubleshooting

- 401 secret mismatch → re-register webhook with the same secret.
- No Telegram panel on order page → env missing.
- OCR mismatch → UNDER_VERIFICATION manual path.

## Belghamdi n8n

Belghamdi n8n workflows, credentials, and chat IDs were not modified. This bot is separate.