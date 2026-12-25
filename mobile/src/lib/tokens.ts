// Pure token helpers (no native imports) — testable with tsx.

export type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  refreshExpiresAt: string;
};

export function parseTokens(raw: unknown): Tokens | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const accessToken = typeof r.accessToken === 'string' ? r.accessToken : '';
  const refreshToken = typeof r.refreshToken === 'string' ? r.refreshToken : '';
  const expiresAt = typeof r.expiresAt === 'string' ? r.expiresAt : '';
  const refreshExpiresAt = typeof r.refreshExpiresAt === 'string' ? r.refreshExpiresAt : '';
  if (!accessToken || !refreshToken || !expiresAt || !refreshExpiresAt) return null;
  return { accessToken, refreshToken, expiresAt, refreshExpiresAt };
}

export function isAccessTokenExpired(tokens: Tokens | null, now: number = Date.now(), skewMs = 30_000): boolean {
  if (!tokens) return true;
  const exp = new Date(tokens.expiresAt).getTime();
  if (Number.isNaN(exp)) return true;
  return exp - skewMs <= now;
}

export function isRefreshTokenExpired(tokens: Tokens | null, now: number = Date.now()): boolean {
  if (!tokens) return true;
  const exp = new Date(tokens.refreshExpiresAt).getTime();
  if (Number.isNaN(exp)) return true;
  return exp <= now;
}

/** Creates a single-flight wrapper so concurrent callers share one refresh request. */
export function createSingleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null;
  return () => {
    if (!inFlight) {
      inFlight = fn().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  };
}

export function authHeaders(tokens: Tokens | null): Record<string, string> {
  return tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {};
}
