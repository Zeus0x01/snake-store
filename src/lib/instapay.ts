/**
 * InstaPay is the only online payment method for the current drop.
 * INSTAPAY_URL accepts either a full payment URL (https://...) or an InstaPay
 * address in the form name@instapay. The value is never hard-coded in the
 * frontend bundle.
 */
export type InstapayConfig =
  | { kind: 'link'; url: string }
  | { kind: 'handle'; handle: string };

const HANDLE = /^[a-z0-9][a-z0-9._-]{1,62}@instapay$/i;

export function instapayConfig(): InstapayConfig | null {
  const raw = (process.env.INSTAPAY_URL || '').trim();
  if (/^https?:\/\//i.test(raw)) return { kind: 'link', url: raw };
  const handle = raw.replace(/\s+/g, '');
  if (HANDLE.test(handle)) return { kind: 'handle', handle };
  return null;
}

export function instapayUrl(): string | null {
  const config = instapayConfig();
  return config?.kind === 'link' ? config.url : null;
}

export function instapayHandle(): string | null {
  const config = instapayConfig();
  return config?.kind === 'handle' ? config.handle : null;
}

export function instapayEnabled(): boolean {
  return Boolean(instapayConfig());
}
