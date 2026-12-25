import crypto from 'node:crypto';

export const TELEGRAM_LINK_TTL_MS = 72 * 60 * 60 * 1000;

export type TelegramUpdateEvent =
  | { kind: 'start'; chatId: string; messageId: number; token: string | null }
  | { kind: 'photo'; chatId: string; messageId: number; fileId: string }
  | { kind: 'text'; chatId: string; messageId: number; text: string }
  | { kind: 'other'; chatId: string; messageId: number }
  | { kind: 'ignore' };

export function generateTelegramLinkToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function isValidTelegramLinkToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

export function telegramDeepLink(username: string, token: string): string | null {
  const u = String(username || '').trim().replace(/^@+/, '');
  if (!/^[A-Za-z0-9_]{4,32}$/.test(u)) return null;
  if (!isValidTelegramLinkToken(token)) return null;
  return `https://t.me/${u}?start=${token}`;
}

export function verifyWebhookSecret(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (provided.length === 0 || expected.length === 0) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function escapeTelegramHtml(value: unknown): string {
  const AMP = String.fromCharCode(38);
  const LT = String.fromCharCode(60);
  const GT = String.fromCharCode(62);
  return String(value ?? '')
    .replace(/&/g, AMP + 'amp;')
    .replace(/</g, AMP + 'lt;')
    .replace(/>/g, AMP + 'gt;');
}

export function telegramUpdateKey(chatId: string, messageId: number | string): string {
  return `tg:${chatId}:${messageId}`;
}

function isImageMime(mime: unknown): boolean {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

export function parseTelegramUpdate(update: unknown): TelegramUpdateEvent {
  const u = (update && typeof update === 'object') ? (update as Record<string, unknown>) : {};
  const message = u.message && typeof u.message === 'object' ? (u.message as Record<string, unknown>) : null;
  if (!message) {
    return { kind: 'ignore' };
  }
  const chat = message.chat && typeof message.chat === 'object' ? (message.chat as Record<string, unknown>) : null;
  const chatIdRaw = chat ? chat.id : undefined;
  if (typeof chatIdRaw !== 'number' || !Number.isFinite(chatIdRaw)) {
    return { kind: 'ignore' };
  }
  const chatId = String(chatIdRaw);
  const messageIdRaw = message.message_id;
  if (typeof messageIdRaw !== 'number' || !Number.isFinite(messageIdRaw)) {
    return { kind: 'ignore' };
  }
  const messageId = messageIdRaw;

  // photo array
  const photo = Array.isArray(message.photo) ? message.photo : null;
  if (photo && photo.length) {
    let best: any = photo[0];
    for (const p of photo) {
      const sizeA = (best && typeof best.file_size === 'number') ? best.file_size : (best?.width ?? 0) * (best?.height ?? 0);
      const sizeB = (p && typeof p.file_size === 'number') ? p.file_size : (p?.width ?? 0) * (p?.height ?? 0);
      if (sizeB >= sizeA) best = p;
    }
    if (best && typeof best.file_id === 'string') {
      return { kind: 'photo', chatId, messageId, fileId: best.file_id };
    }
  }

  // document
  const doc = message.document && typeof message.document === 'object' ? (message.document as Record<string, unknown>) : null;
  if (doc && typeof doc.file_id === 'string') {
    if (isImageMime(doc.mime_type)) {
      return { kind: 'photo', chatId, messageId, fileId: doc.file_id };
    }
    return { kind: 'other', chatId, messageId };
  }

  const text = typeof message.text === 'string' ? message.text : null;
  if (text !== null) {
    const startMatch = text.match(/^\/start(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?$/);
    if (startMatch) {
      const payload = startMatch[1] ?? null;
      const token = payload && isValidTelegramLinkToken(payload) ? payload : null;
      // If payload present but invalid, token null (per test: '/start@... abc' -> token null)
      if (payload && !isValidTelegramLinkToken(payload)) {
        return { kind: 'start', chatId, messageId, token: null };
      }
      return { kind: 'start', chatId, messageId, token };
    }
    return { kind: 'text', chatId, messageId, text };
  }

  return { kind: 'other', chatId, messageId };
}