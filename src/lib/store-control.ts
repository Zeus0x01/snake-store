import crypto from 'node:crypto';

/**
 * Pure store-control helpers (state evaluation, access-cookie signing and
 * store-password hashing). No DB / Next imports: safe for tsx unit tests.
 * Server-only value imports of this module (node:crypto) must not be pulled
 * into client bundles — client components should import types only.
 */

export type StoreMode = 'ONLINE' | 'OFFLINE' | 'MAINTENANCE' | 'COMING_SOON' | 'PASSWORD_PROTECTED' | 'EMERGENCY';

export const STORE_MODES: StoreMode[] = [
  'ONLINE',
  'OFFLINE',
  'MAINTENANCE',
  'COMING_SOON',
  'PASSWORD_PROTECTED',
  'EMERGENCY',
];

export const STORE_ACCESS_COOKIE = 'snake_store_access';

export function isStoreMode(value: unknown): value is StoreMode {
  return typeof value === 'string' && (STORE_MODES as string[]).includes(value.trim().toUpperCase());
}

/** Normalizes a raw mode string; unknown/empty values fail closed to OFFLINE. */
export function normalizeStoreMode(value: unknown): StoreMode {
  if (typeof value !== 'string') return 'OFFLINE';
  const upper = value.trim().toUpperCase();
  return isStoreMode(upper) ? upper : 'OFFLINE';
}

export type StoreAccessEvaluation = {
  allowed: boolean;
  checkoutAllowed: boolean;
  reason: string | null;
  mode: StoreMode;
};

export function evaluateStoreAccess(input: {
  mode: string;
  checkoutEnabled: boolean;
  hasAccessCookie: boolean;
  accessVersion: number;
  cookieVersion: number | null;
  isAdmin?: boolean;
}): StoreAccessEvaluation {
  const mode = normalizeStoreMode(input.mode);

  const browsingMode = mode === 'ONLINE' || mode === 'PASSWORD_PROTECTED';
  const cookieValid =
    input.hasAccessCookie && input.cookieVersion !== null && input.cookieVersion === input.accessVersion;

  if (input.isAdmin) {
    // Admin bypass is for browsing/access (e.g. /admin preview); checkout
    // still respects the store mode class and the checkout toggle.
    const checkoutAllowed = browsingMode && input.checkoutEnabled;
    return {
      allowed: true,
      checkoutAllowed,
      reason: checkoutAllowed ? null : input.checkoutEnabled ? 'STORE_UNAVAILABLE' : 'CHECKOUT_DISABLED',
      mode,
    };
  }

  if (mode === 'PASSWORD_PROTECTED' && !cookieValid) {
    return { allowed: false, checkoutAllowed: false, reason: 'PASSWORD_REQUIRED', mode };
  }

  if (!browsingMode) {
    return { allowed: false, checkoutAllowed: false, reason: 'STORE_UNAVAILABLE', mode };
  }

  return {
    allowed: true,
    checkoutAllowed: input.checkoutEnabled,
    reason: input.checkoutEnabled ? null : 'CHECKOUT_DISABLED',
    mode,
  };
}

// ---------- Access cookie (HMAC-SHA256) ----------

export function getStoreAccessSecret(): string {
  return process.env.STORE_ACCESS_SECRET || process.env.META_ENCRYPTION_KEY || process.env.ADMIN_PASSWORD || '';
}

function accessCookieHmac(accessVersion: number, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`snake-store-access:${accessVersion}`).digest('hex');
}

export function createAccessCookieValue(accessVersion: number, secret: string): string {
  if (!secret) return '';
  return `${accessVersion}.${accessCookieHmac(accessVersion, secret)}`;
}

export function parseAccessCookieVersion(value: string | undefined | null): number | null {
  if (!value) return null;
  const match = /^(\d+)\./.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function verifyAccessCookieValue(value: string | undefined, accessVersion: number, secret: string): boolean {
  if (!value || !secret) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const expected = accessCookieHmac(accessVersion, secret);
  // Accept both `${version}.${hmac}` (what we mint) and a bare HMAC for the
  // given version.
  const candidate = trimmed.includes('.') ? trimmed.slice(trimmed.indexOf('.') + 1) : trimmed;
  const versionPart = trimmed.includes('.') ? trimmed.slice(0, trimmed.indexOf('.')) : null;
  if (versionPart !== null && versionPart !== String(accessVersion)) return false;
  try {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// ---------- Store password (scrypt, same format as admin passwords) ----------

export function hashStorePassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyStorePasswordHash(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  try {
    const [scheme, salt, hash] = stored.split(':');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

// ---------- Public shape (never includes passwordHash / accessVersion) ----------

export type PublicStoreControl = {
  mode: StoreMode;
  checkoutEnabled: boolean;
  maintenanceTitle: string | null;
  maintenanceMessage: string | null;
  comingSoonTitle: string | null;
  comingSoonMessage: string | null;
  comingSoonMediaUrl: string | null;
  comingSoonDropAt: string | null;
  emergencyTitle: string | null;
  emergencyMessage: string | null;
};

type PublicStoreControlInput = {
  mode?: unknown;
  checkoutEnabled?: unknown;
  maintenanceTitle?: unknown;
  maintenanceMessage?: unknown;
  comingSoonTitle?: unknown;
  comingSoonMessage?: unknown;
  comingSoonMediaUrl?: unknown;
  comingSoonDropAt?: unknown;
  emergencyTitle?: unknown;
  emergencyMessage?: unknown;
};

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function dateOrNull(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

export function toPublicStoreControlShape(control: PublicStoreControlInput | null | undefined): PublicStoreControl {
  if (!control) {
    return {
      mode: 'ONLINE',
      checkoutEnabled: true,
      maintenanceTitle: null,
      maintenanceMessage: null,
      comingSoonTitle: null,
      comingSoonMessage: null,
      comingSoonMediaUrl: null,
      comingSoonDropAt: null,
      emergencyTitle: null,
      emergencyMessage: null,
    };
  }
  const rawMode = typeof control.mode === 'string' ? control.mode.trim().toUpperCase() : '';
  return {
    // Public shape falls back to ONLINE (not OFFLINE) when absent/unknown so
    // the default state renders as a normal open store.
    mode: isStoreMode(rawMode) ? rawMode : 'ONLINE',
    checkoutEnabled: control.checkoutEnabled === false ? false : true,
    maintenanceTitle: textOrNull(control.maintenanceTitle),
    maintenanceMessage: textOrNull(control.maintenanceMessage),
    comingSoonTitle: textOrNull(control.comingSoonTitle),
    comingSoonMessage: textOrNull(control.comingSoonMessage),
    comingSoonMediaUrl: textOrNull(control.comingSoonMediaUrl),
    comingSoonDropAt: dateOrNull(control.comingSoonDropAt),
    emergencyTitle: textOrNull(control.emergencyTitle),
    emergencyMessage: textOrNull(control.emergencyMessage),
  };
}
