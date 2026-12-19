'use client';

export type Attribution = {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  fbclid: string | null;
  fbp: string | null;
  fbc: string | null;
  landingPage: string | null;
  referrer: string | null;
};

const STORAGE_KEY = 'snake_attribution_v1';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const found = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!found) return null;
  try {
    return decodeURIComponent(found.slice(prefix.length)) || null;
  } catch {
    return found.slice(prefix.length) || null;
  }
}

function readStored(): Partial<Attribution> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<Attribution>) : {};
  } catch {
    return {};
  }
}

function clean(value: string | null | undefined): string | null {
  const text = String(value || '').trim();
  return text ? text.slice(0, 500) : null;
}

export function captureAttribution(): Attribution {
  if (typeof window === 'undefined') {
    return {
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmContent: null,
      utmTerm: null,
      fbclid: null,
      fbp: null,
      fbc: null,
      landingPage: null,
      referrer: null,
    };
  }
  const stored = readStored();
  const params = new URL(window.location.href).searchParams;
  const landing = clean(stored.landingPage) ? stored.landingPage! : `${window.location.pathname}${window.location.search}`;
  const referrer = clean(stored.referrer) ? stored.referrer! : clean(document.referrer);
  const directFbclid = clean(params.get('fbclid'));
  const hasNewUtm = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].some((key) =>
    params.has(key),
  );
  const hasNewTouch = hasNewUtm || Boolean(directFbclid);
  const utmSource = hasNewTouch ? clean(params.get('utm_source')) : clean(stored.utmSource);
  const utmMedium = hasNewTouch ? clean(params.get('utm_medium')) : clean(stored.utmMedium);
  const utmCampaign = hasNewTouch ? clean(params.get('utm_campaign')) : clean(stored.utmCampaign);
  const utmContent = hasNewTouch ? clean(params.get('utm_content')) : clean(stored.utmContent);
  const utmTerm = hasNewTouch ? clean(params.get('utm_term')) : clean(stored.utmTerm);
  const storedFbclid = clean(stored.fbclid);
  const fbclid = directFbclid ?? storedFbclid;
  const fbp = clean(readCookie('_fbp')) ?? clean(stored.fbp);
  const isNewClick = Boolean(directFbclid && directFbclid !== storedFbclid);
  const clickedFbc = directFbclid && isNewClick ? `fb.1.${Date.now()}.${directFbclid}` : null;
  const fbc = clickedFbc ?? clean(readCookie('_fbc')) ?? clean(stored.fbc);
  return { utmSource, utmMedium, utmCampaign, utmContent, utmTerm, fbclid, fbp, fbc, landingPage: landing, referrer };
}

export function saveAttribution(attribution: Attribution): Attribution {
  if (typeof window === 'undefined') return attribution;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(attribution));
  } catch {
    // Storage can be unavailable in private browsing; the current page still keeps values in memory via return value.
  }
  return attribution;
}

export function getAttribution(): Attribution {
  return saveAttribution(captureAttribution());
}

type PendingEvent = {
  eventName: string;
  params?: Record<string, unknown>;
  options?: { eventID?: string };
};

type MetaWindow = Window & {
  fbq?: (...args: unknown[]) => void;
  _fbq?: (...args: unknown[]) => void;
  __snakeMeta?: {
    ready: boolean;
    pixelId: string;
    queue: PendingEvent[];
  };
};

function metaWindow(): MetaWindow | null {
  return typeof window === 'undefined' ? null : (window as unknown as MetaWindow);
}

function ensureState() {
  const w = metaWindow();
  if (!w) return null;
  if (!w.__snakeMeta) w.__snakeMeta = { ready: false, pixelId: '', queue: [] };
  return w.__snakeMeta;
}

export function isMetaPixelReady(): boolean {
  const state = ensureState();
  return Boolean(state?.ready && state.pixelId);
}

export function trackMetaEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
) {
  if (typeof window === 'undefined') return;
  const w = metaWindow();
  const state = ensureState();
  if (!w || !state) return;
  if (!state.ready) {
    state.queue.push({ eventName, params, options });
    return;
  }
  w.fbq?.('track', eventName, params || {}, options?.eventID ? { eventID: options.eventID } : undefined);
}

export function initMetaPixel(pixelId: string) {
  const w = metaWindow();
  const state = ensureState();
  if (!w || !state || !/^\d{5,25}$/.test(pixelId)) return false;
  if (state.ready) return state.pixelId === pixelId;
  if (!w.fbq) {
    const fbq = function (...args: unknown[]) {
      const fn = fbq as unknown as { queue?: unknown[][]; callMethod?: (...a: unknown[]) => void };
      if (fn.callMethod) fn.callMethod(...args);
      else fn.queue?.push(args);
    } as unknown as ((...args: unknown[]) => void) & {
      queue: unknown[][];
      loaded: boolean;
      version: string;
      callMethod?: (...args: unknown[]) => void;
    };
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = '2.0';
    w.fbq = fbq;
    w._fbq = fbq;
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
  }
  w.fbq('init', pixelId);
  state.ready = true;
  state.pixelId = pixelId;
  const queued = state.queue.splice(0);
  for (const entry of queued) {
    w.fbq('track', entry.eventName, entry.params || {}, entry.options?.eventID ? { eventID: entry.options.eventID } : undefined);
  }
  return true;
}
