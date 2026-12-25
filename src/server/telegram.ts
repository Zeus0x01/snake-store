import { escapeTelegramHtml } from '@/lib/payment-telegram';

const API_BASE = 'https://api.telegram.org';

function token(): string | null {
  const t = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  return t || null;
}

export type TelegramRuntimeConfig = { token: string; username: string; webhookSecret: string; siteUrl: string };

export function telegramBotUsername(): string {
  const raw = (process.env.TELEGRAM_BOT_USERNAME || 'SNAKE0x01_BOT').trim();
  return raw.replace(/^@+/, '') || 'SNAKE0x01_BOT';
}

export function getTelegramConfig(): TelegramRuntimeConfig | null {
  const t = token();
  if (!t) return null;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  return {
    token: t,
    username: telegramBotUsername(),
    webhookSecret: (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim(),
    siteUrl: site,
  };
}

export function isTelegramConfigured(): boolean {
  return getTelegramConfig() !== null;
}

async function callApi(method: string, body?: Record<string, unknown>, timeoutMs = 10_000): Promise<any> {
  const t = token();
  if (!t) return { ok: false, description: 'not configured' };
  try {
    const res = await fetch(`${API_BASE}/bot${t}/${method}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await res.json().catch(() => ({}));
    return json;
  } catch (e) {
    return { ok: false, description: e instanceof Error ? e.message : 'network error' };
  }
}

export async function sendTelegramMessage(
  chatId: string,
  text: string,
  options?: { replyMarkup?: Record<string, unknown>; disablePreview?: boolean },
): Promise<boolean> {
  const json = await callApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: options?.disablePreview ?? true,
    reply_markup: options?.replyMarkup,
  });
  return Boolean(json?.ok);
}

export async function getTelegramFile(fileId: string): Promise<{ filePath: string; fileSize: number | null } | null> {
  const json = await callApi('getFile', { file_id: fileId });
  if (!json?.ok) return null;
  const fp = json.result?.file_path;
  if (typeof fp !== 'string') return null;
  return { filePath: fp, fileSize: typeof json.result?.file_size === 'number' ? json.result.file_size : null };
}

export async function downloadTelegramFile(filePath: string, options?: { maxBytes?: number }): Promise<Buffer | null> {
  const t = token();
  if (!t) return null;
  const max = options?.maxBytes ?? 4 * 1024 * 1024;
  try {
    const res = await fetch(`${API_BASE}/file/bot${t}/${filePath}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const cl = res.headers.get('content-length');
    if (cl && Number(cl) > max) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > max) return null;
    return buf;
  } catch {
    return null;
  }
}

export async function getTelegramMe(): Promise<{ ok: boolean; username?: string; error?: string }> {
  const json = await callApi('getMe');
  if (!json?.ok) return { ok: false, error: json?.description };
  return { ok: true, username: json.result?.username };
}

export async function getTelegramWebhookInfo(): Promise<{ ok: boolean; url?: string; pendingUpdateCount?: number; lastError?: string; error?: string }> {
  const json = await callApi('getWebhookInfo');
  if (!json?.ok) return { ok: false, error: json?.description };
  return {
    ok: true,
    url: json.result?.url,
    pendingUpdateCount: json.result?.pending_update_count,
    lastError: json.result?.last_error_message,
  };
}

export async function setTelegramWebhook(url: string, secretToken: string): Promise<{ ok: boolean; error?: string }> {
  const json = await callApi('setWebhook', {
    url,
    secret_token: secretToken,
    allowed_updates: ['message'],
    drop_pending_updates: true,
  });
  if (!json?.ok) return { ok: false, error: json?.description };
  return { ok: true };
}

export async function deleteTelegramWebhook(): Promise<{ ok: boolean; error?: string }> {
  const json = await callApi('deleteWebhook', { drop_pending_updates: true });
  if (!json?.ok) return { ok: false, error: json?.description };
  return { ok: true };
}

export async function notifyAdminTelegram(text: string, orderId?: string): Promise<void> {
  try {
    const { getSetting } = await import('@/server/settings');
    const settings = await getSetting<{ telegramEnabled?: boolean; telegramChatId?: string }>('notifications');
    if (!settings?.telegramEnabled) return;
    const chatId = (settings.telegramChatId || '').trim();
    if (!chatId) return;
    const cfg = getTelegramConfig();
    const siteUrl = cfg?.siteUrl || '';
    const replyMarkup = orderId && siteUrl
      ? { inline_keyboard: [[{ text: 'فتح الأوردر', url: `${siteUrl}/admin/orders/${orderId}` }]] }
      : undefined;
    await sendTelegramMessage(chatId, escapeTelegramHtml(text), { replyMarkup, disablePreview: true });
  } catch {
    // never throw
  }
}