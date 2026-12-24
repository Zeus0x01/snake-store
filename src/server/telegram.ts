import { escapeTelegramHtml } from '@/lib/payment-telegram';
import { getSetting } from '@/server/settings';

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const DEFAULT_BOT_USERNAME = 'SNAKE0x01_BOT';
const DEFAULT_SITE_URL = 'https://snake-store-drab.vercel.app';
const REQUEST_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;

export type TelegramRuntimeConfig = {
  token: string;
  username: string;
  webhookSecret: string;
  siteUrl: string;
};

export function telegramBotUsername(): string {
  const raw = (process.env.TELEGRAM_BOT_USERNAME || DEFAULT_BOT_USERNAME).trim();
  const clean = raw.replace(/^@+/, '');
  return clean || DEFAULT_BOT_USERNAME;
}

export function getTelegramConfig(): TelegramRuntimeConfig | null {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return null;
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, '') || DEFAULT_SITE_URL;
  return {
    token,
    username: telegramBotUsername(),
    webhookSecret: (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim(),
    siteUrl,
  };
}

export function isTelegramConfigured(): boolean {
  return getTelegramConfig() !== null;
}

/** Removes the bot token from any error text before it can be returned or logged. */
function sanitizeError(error: unknown, token: string): string {
  const raw = error instanceof Error ? error.message || error.name : String(error ?? 'unknown error');
  const withoutToken = token ? raw.split(token).join('[redacted]') : raw;
  return withoutToken.slice(0, 300) || 'telegram request failed';
}

async function callTelegramApi(
  method: string,
  payload: Record<string, unknown>,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const config = getTelegramConfig();
  if (!config) return { ok: false, error: 'telegram not configured' };
  try {
    const response = await fetch(`${TELEGRAM_API_BASE}/bot${config.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    let data: Record<string, unknown> | null = null;
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    if (!response.ok || !data || data.ok !== true) {
      const description = data && typeof data.description === 'string' ? data.description : `HTTP ${response.status}`;
      return { ok: false, error: sanitizeError(description, config.token) };
    }
    return { ok: true, result: data.result };
  } catch (error) {
    return { ok: false, error: sanitizeError(error, config.token) };
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export async function sendTelegramMessage(
  chatId: string,
  text: string,
  options?: { replyMarkup?: Record<string, unknown>; disablePreview?: boolean },
): Promise<boolean> {
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: options?.disablePreview ?? true,
  };
  if (options?.replyMarkup) body.reply_markup = options.replyMarkup;
  const response = await callTelegramApi('sendMessage', body);
  return response.ok;
}

export async function getTelegramFile(
  fileId: string,
): Promise<{ filePath: string; fileSize: number | null } | null> {
  const response = await callTelegramApi('getFile', { file_id: fileId });
  if (!response.ok) return null;
  const result = asRecord(response.result);
  if (!result || typeof result.file_path !== 'string' || !result.file_path) return null;
  return {
    filePath: result.file_path,
    fileSize: typeof result.file_size === 'number' && Number.isFinite(result.file_size) ? result.file_size : null,
  };
}

export async function downloadTelegramFile(
  filePath: string,
  options?: { maxBytes?: number },
): Promise<Buffer | null> {
  const config = getTelegramConfig();
  if (!config) return null;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES;
  if (!filePath || !Number.isFinite(maxBytes) || maxBytes <= 0) return null;
  try {
    const response = await fetch(`${TELEGRAM_API_BASE}/file/bot${config.token}/${filePath}`, {
      method: 'GET',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
    const arrayBuffer = await response.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > maxBytes) return null;
    return Buffer.from(arrayBuffer);
  } catch {
    return null;
  }
}

export async function getTelegramMe(): Promise<{ ok: boolean; username?: string; error?: string }> {
  const response = await callTelegramApi('getMe', {});
  if (!response.ok) return { ok: false, error: response.error || 'telegram request failed' };
  const result = asRecord(response.result);
  const username = result && typeof result.username === 'string' ? result.username : undefined;
  return { ok: true, username };
}

export async function getTelegramWebhookInfo(): Promise<{
  ok: boolean;
  url?: string;
  pendingUpdateCount?: number;
  lastError?: string;
  error?: string;
}> {
  const response = await callTelegramApi('getWebhookInfo', {});
  if (!response.ok) return { ok: false, error: response.error || 'telegram request failed' };
  const result = asRecord(response.result);
  if (!result) return { ok: false, error: 'invalid telegram response' };
  return {
    ok: true,
    url: typeof result.url === 'string' ? result.url : '',
    pendingUpdateCount:
      typeof result.pending_update_count === 'number' && Number.isFinite(result.pending_update_count)
        ? result.pending_update_count
        : 0,
    lastError: typeof result.last_error_message === 'string' && result.last_error_message
      ? result.last_error_message
      : undefined,
  };
}

export async function setTelegramWebhook(
  url: string,
  secretToken: string,
): Promise<{ ok: boolean; error?: string }> {
  const response = await callTelegramApi('setWebhook', {
    url,
    secret_token: secretToken,
    allowed_updates: ['message'],
    drop_pending_updates: true,
  });
  return response.ok ? { ok: true } : { ok: false, error: response.error || 'telegram request failed' };
}

export async function deleteTelegramWebhook(): Promise<{ ok: boolean; error?: string }> {
  const response = await callTelegramApi('deleteWebhook', {});
  return response.ok ? { ok: true } : { ok: false, error: response.error || 'telegram request failed' };
}

/**
 * Sends an admin notification to the chat configured in notification settings.
 * Callers pass PLAIN text; this function HTML-escapes it before sending.
 * Never throws into business flows.
 */
export async function notifyAdminTelegram(text: string, orderId?: string): Promise<void> {
  try {
    const config = getTelegramConfig();
    if (!config) return;
    const settings = await getSetting<{ telegramEnabled?: boolean; telegramChatId?: string }>('notifications');
    const chatId = String(settings.telegramChatId || '').trim();
    if (!settings.telegramEnabled || !chatId) return;
    const options: { replyMarkup?: Record<string, unknown> } = {};
    if (orderId) {
      options.replyMarkup = {
        inline_keyboard: [
          [
            {
              text: 'فتح الأوردر',
              url: `${config.siteUrl}/admin/orders/${encodeURIComponent(orderId)}`,
            },
          ],
        ],
      };
    }
    await sendTelegramMessage(chatId, escapeTelegramHtml(text), options);
  } catch {
    // Never throw into business flows.
  }
}
