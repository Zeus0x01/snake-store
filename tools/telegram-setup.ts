import {
  deleteTelegramWebhook,
  getTelegramConfig,
  getTelegramMe,
  getTelegramWebhookInfo,
  isTelegramConfigured,
  setTelegramWebhook,
  telegramBotUsername,
} from '../src/server/telegram';

function loadEnv() {
  try {
    process.loadEnvFile('.env');
  } catch {
    // .env may not exist (e.g. CI); rely on the process environment.
  }
}

async function status() {
  const configured = isTelegramConfigured();
  console.log(`configured: ${configured ? 'yes' : 'no'}`);
  if (!configured) {
    console.log(`botUsername (env): ${telegramBotUsername()}`);
    console.log('TELEGRAM_BOT_TOKEN is not set — skipping getMe/getWebhookInfo.');
    return true;
  }
  const config = getTelegramConfig();
  console.log(`botUsername: ${config?.username || telegramBotUsername()}`);
  const me = await getTelegramMe();
  if (me.ok) {
    console.log(`getMe: ok — @${me.username || config?.username || telegramBotUsername()}`);
  } else {
    console.log(`getMe: failed — ${me.error || 'unknown error'}`);
  }
  const webhook = await getTelegramWebhookInfo();
  if (webhook.ok) {
    console.log(`webhook.url: ${webhook.url || '(none)'}`);
    console.log(`webhook.pendingUpdateCount: ${webhook.pendingUpdateCount ?? 0}`);
    console.log(`webhook.lastError: ${webhook.lastError || '(none)'}`);
    const expected = `${config?.siteUrl || ''}/api/telegram/webhook`;
    console.log(`expectedUrl: ${expected}`);
  } else {
    console.log(`getWebhookInfo: failed — ${webhook.error || 'unknown error'}`);
  }
  return true;
}

async function set() {
  if (!isTelegramConfigured()) {
    console.error('Telegram bot is not configured (TELEGRAM_BOT_TOKEN missing).');
    return false;
  }
  const config = getTelegramConfig();
  if (!config || !config.webhookSecret) {
    console.error('TELEGRAM_WEBHOOK_SECRET is not set.');
    return false;
  }
  const url = `${config.siteUrl}/api/telegram/webhook`;
  const result = await setTelegramWebhook(url, config.webhookSecret);
  if (!result.ok) {
    console.error(`Failed to set webhook: ${result.error || 'unknown error'}`);
    return false;
  }
  console.log(`Webhook registered: ${url}`);
  return true;
}

async function remove() {
  if (!isTelegramConfigured()) {
    console.error('Telegram bot is not configured (TELEGRAM_BOT_TOKEN missing).');
    return false;
  }
  const result = await deleteTelegramWebhook();
  if (!result.ok) {
    console.error(`Failed to delete webhook: ${result.error || 'unknown error'}`);
    return false;
  }
  console.log('Webhook deleted.');
  return true;
}

async function main() {
  loadEnv();
  const command = (process.argv[2] || 'status').toLowerCase();
  let ok = false;
  if (command === 'status') ok = await status();
  else if (command === 'set') ok = await set();
  else if (command === 'delete') ok = await remove();
  else {
    console.error('Usage: tsx tools/telegram-setup.ts [status|set|delete]');
    ok = false;
  }
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error('telegram-setup failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
