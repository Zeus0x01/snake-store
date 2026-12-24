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

  const captured: { url: string | null; body: any } = { url: null, body: null };
  globalThis.fetch = (async (url: any, init: any) => {
    captured.url = String(url);
    captured.body = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const sent = await sendTelegramMessage('123', '<b>hi</b>', { replyMarkup: { inline_keyboard: [] } });
  assert.equal(sent, true);
  assert.ok(captured.url && captured.url.endsWith('/sendMessage'));
  assert.equal(captured.body.chat_id, '123');
  assert.equal(captured.body.parse_mode, 'HTML');
  assert.equal(captured.body.disable_web_page_preview, true);
  assert.equal(captured.body.reply_markup.inline_keyboard.length, 0);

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
