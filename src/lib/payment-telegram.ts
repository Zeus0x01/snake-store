import crypto from 'crypto';

/**
 * Pure helpers for the Telegram payment intake flow. No I/O: safe to import
 * from route handlers, server modules and unit tests alike.
 */

export const TELEGRAM_LINK_TTL_MS = 72 * 60 * 60 * 1000;

export type TelegramUpdateEvent =
  | { kind: 'start'; chatId: string; messageId: number; token: string | null }
  | { kind: 'photo'; chatId: string; messageId: number; fileId: string }
  | { kind: 'text'; chatId: string; messageId: number; text: string }
  | { kind: 'other'; chatId: string; messageId: number }
  | { kind: 'ignore' };

const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;
const START_RE = /^\/start(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?$/;
const IMAGE_DOCUMENT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const AMP = String.fromCharCode(38);

export function generateTelegramLinkToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function isValidTelegramLinkToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

export function telegramDeepLink(username: string, token: string): string | null {
  if (typeof username !== 'string' || typeof token !== 'string') return null;
  const clean = username.trim().replace(/^@+/, '');
  if (!USERNAME_RE.test(clean)) return null;
  if (!isValidTelegramLinkToken(token)) return null;
  return `https://t.me/${clean}?start=${token}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function validNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function pickLargestPhoto(photos: unknown): string | null {
  if (!Array.isArray(photos)) return null;
  let bestId: string | null = null;
  let bestScore = -1;
  for (const raw of photos) {
    const photo = asRecord(raw);
    if (!photo || typeof photo.file_id !== 'string' || !photo.file_id) continue;
    const width = validNumber(photo.width) ? photo.width : 0;
    const height = validNumber(photo.height) ? photo.height : 0;
    const score = validNumber(photo.file_size) ? photo.file_size : width * height;
    if (bestId === null || score > bestScore) {
      bestId = photo.file_id;
      bestScore = score;
    }
  }
  return bestId;
}

export function parseTelegramUpdate(update: unknown): TelegramUpdateEvent {
  const updateRecord = asRecord(update);
  if (!updateRecord) return { kind: 'ignore' };
  const message = asRecord(updateRecord.message);
  if (!message) return { kind: 'ignore' };
  const chat = asRecord(message.chat);
  if (!chat || !validNumber(chat.id)) return { kind: 'ignore' };
  if (!validNumber(message.message_id)) return { kind: 'ignore' };

  const chatId = String(chat.id);
  const messageId = message.message_id;

  if (typeof message.text === 'string') {
    const text = message.text.trim();
    const match = START_RE.exec(text);
    if (match) {
      const payload = match[1];
      return {
        kind: 'start',
        chatId,
        messageId,
        token: isValidTelegramLinkToken(payload) ? payload : null,
      };
    }
    return { kind: 'text', chatId, messageId, text: message.text };
  }

  const largestPhotoId = pickLargestPhoto(message.photo);
  if (largestPhotoId) {
    return { kind: 'photo', chatId, messageId, fileId: largestPhotoId };
  }

  const document = asRecord(message.document);
  if (document && typeof document.file_id === 'string' && document.file_id) {
    const mime = typeof document.mime_type === 'string' ? document.mime_type.toLowerCase() : '';
    if (IMAGE_DOCUMENT_MIMES.has(mime)) {
      return { kind: 'photo', chatId, messageId, fileId: document.file_id };
    }
  }

  return { kind: 'other', chatId, messageId };
}

export function verifyWebhookSecret(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const providedBuffer = Buffer.from(provided, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

export function escapeTelegramHtml(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return text
    .replaceAll(AMP, `${AMP}amp;`)
    .replaceAll('<', `${AMP}lt;`)
    .replaceAll('>', `${AMP}gt;`);
}

export function telegramUpdateKey(chatId: string, messageId: number | string): string {
  return `tg:${chatId}:${messageId}`;
}
