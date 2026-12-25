// Expo Push delivery (Android/iOS native app). No tokens are ever logged.

export type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default';
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
};

export type ExpoPushTicket = {
  ok: boolean;
  id?: string;
  error?: string;
  deviceNotRegistered?: boolean;
};

const EXPO_TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && EXPO_TOKEN_RE.test(token.trim());
}

export function buildExpoPushMessage(input: {
  token: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: boolean;
  channelId?: string;
}): ExpoPushMessage {
  const sound = input.sound !== false;
  const clean = (v: string) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return {
    to: input.token,
    title: clean(input.title).slice(0, 90) || 'SNAKE Admin',
    body: clean(input.body).slice(0, 220),
    data: input.data && typeof input.data === 'object' ? input.data : {},
    sound: sound ? 'default' : undefined,
    channelId: input.channelId || (sound ? 'snake_orders' : 'snake_orders_silent'),
    priority: 'high',
  };
}

export function chunkExpoMessages<T>(items: T[], size = 100): T[][] {
  const chunkSize = Math.max(1, Math.min(100, Math.floor(size) || 100));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) out.push(items.slice(i, i + chunkSize));
  return out;
}

export const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

/**
 * Sends messages to the Expo Push service in chunks of 100.
 * Returns one ticket per input message (aligned by index).
 */
export async function sendExpoPushMessages(
  messages: ExpoPushMessage[],
  fetchImpl: typeof fetch = fetch,
): Promise<ExpoPushTicket[]> {
  const results: ExpoPushTicket[] = new Array(messages.length);
  // Default all to failed; overwritten on success.
  for (let i = 0; i < messages.length; i += 1) results[i] = { ok: false, error: 'not sent' };

  const accessToken = (process.env.EXPO_ACCESS_TOKEN || '').trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let offset = 0;
  for (const chunk of chunkExpoMessages(messages, 100)) {
    try {
      const res = await fetchImpl(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify(chunk),
      });
      const json = (await res.json().catch(() => null)) as
        | { data?: Array<{ status?: string; id?: string; message?: string; details?: { error?: string } }>; errors?: unknown }
        | null;
      if (!res.ok || !json || !Array.isArray(json.data)) {
        for (let i = 0; i < chunk.length; i += 1) {
          results[offset + i] = { ok: false, error: `Expo push HTTP ${res.status}` };
        }
        offset += chunk.length;
        continue;
      }
      for (let i = 0; i < chunk.length; i += 1) {
        const ticket = json.data[i];
        if (ticket && ticket.status === 'ok') {
          results[offset + i] = { ok: true, id: ticket.id };
        } else {
          const errCode = ticket?.details?.error || '';
          results[offset + i] = {
            ok: false,
            error: ticket?.message || errCode || 'Expo push error',
            deviceNotRegistered: errCode === 'DeviceNotRegistered',
          };
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 200) : 'network error';
      for (let i = 0; i < chunk.length; i += 1) results[offset + i] = { ok: false, error: message };
    }
    offset += chunk.length;
  }
  return results;
}
