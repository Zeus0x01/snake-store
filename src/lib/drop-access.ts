import crypto from 'node:crypto';

/**
 * Pure drop lifecycle and access-code helpers. No DB / Next imports so the
 * matrix can be unit-tested with tsx.
 */

export type DropStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'SOLD_OUT' | 'CLOSED' | 'ARCHIVED';

export const DROP_STATUSES: DropStatus[] = ['DRAFT', 'SCHEDULED', 'LIVE', 'SOLD_OUT', 'CLOSED', 'ARCHIVED'];

export function normalizeDropStatus(status: string | null | undefined): DropStatus {
  const raw = String(status || '').trim().toUpperCase();
  // Legacy status used before the lifecycle expansion.
  if (raw === 'PUBLISHED') return 'LIVE';
  return (DROP_STATUSES as string[]).includes(raw) ? (raw as DropStatus) : 'DRAFT';
}

export type DropVisibilityInput = {
  status: string;
  releaseDate: Date | null;
  earlyAccessAt: Date | null;
  closeAt: Date | null;
  requireAccessCode: boolean;
};

export type DropVisibility = {
  visible: boolean;
  purchasable: boolean;
  earlyAccess: boolean;
};

const HIDDEN: DropVisibility = { visible: false, purchasable: false, earlyAccess: false };

export function isDropPubliclyVisible(
  drop: DropVisibilityInput,
  now: Date,
  hasAccessGrant: boolean,
): DropVisibility {
  const status = normalizeDropStatus(drop.status);
  if (status === 'DRAFT' || status === 'ARCHIVED' || status === 'CLOSED') return { ...HIDDEN };

  const nowMs = now.getTime();
  if (drop.closeAt && drop.closeAt.getTime() <= nowMs) return { ...HIDDEN };

  // A drop that requires a code is hidden/unpurchasable until the visitor
  // presents a valid code for this drop.
  const codeOk = !drop.requireAccessCode || hasAccessGrant;

  if (status === 'SOLD_OUT') {
    return { visible: codeOk, purchasable: false, earlyAccess: false };
  }

  if (status === 'LIVE') {
    return { visible: codeOk, purchasable: codeOk, earlyAccess: false };
  }

  if (status === 'SCHEDULED') {
    const releaseReached = Boolean(drop.releaseDate && drop.releaseDate.getTime() <= nowMs);
    const earlyReached = Boolean(drop.earlyAccessAt && drop.earlyAccessAt.getTime() <= nowMs);
    if (releaseReached) {
      return { visible: codeOk, purchasable: codeOk, earlyAccess: false };
    }
    if (earlyReached && hasAccessGrant) {
      return { visible: true, purchasable: true, earlyAccess: true };
    }
  }

  return { ...HIDDEN };
}

export function hashDropAccessCode(code: string): string {
  return crypto.createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateDropAccessCode(): string {
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `SNAKE-${suffix}`;
}

export const DROP_ACCESS_COOKIE_PREFIX = 'snake_drop_';

export function dropAccessCookieName(dropId: string): string {
  return `${DROP_ACCESS_COOKIE_PREFIX}${String(dropId || '').trim()}`;
}

function dropAccessSignature(dropId: string, codeId: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`snake-drop-access:${dropId}:${codeId}`)
    .digest('hex');
}

export function createDropAccessCookieValue(dropId: string, codeId: string, secret: string): string {
  if (!dropId || !codeId || !secret) return '';
  return `${codeId}.${dropAccessSignature(dropId, codeId, secret)}`;
}

export function verifyDropAccessCookieValue(
  value: string | undefined | null,
  dropId: string,
  secret: string,
): boolean {
  if (!value || !dropId || !secret) return false;
  const trimmed = String(value).trim();
  const dot = trimmed.indexOf('.');
  if (dot <= 0 || dot === trimmed.length - 1) return false;
  const codeId = trimmed.slice(0, dot);
  const provided = trimmed.slice(dot + 1);
  const expected = dropAccessSignature(dropId, codeId, secret);
  try {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
