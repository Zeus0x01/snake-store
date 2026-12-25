import { API_URL } from './config';
import { authHeaders, createSingleFlight, type Tokens } from '@/lib/tokens';

export { API_URL };

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type RequestOptions = {
  body?: unknown;
  formData?: FormData;
  auth?: boolean;
  timeoutMs?: number;
};

export type ApiClient = {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  delete<T>(path: string, body?: unknown): Promise<T>;
  upload<T>(path: string, formData: FormData): Promise<T>;
};

export type ApiClientDeps = {
  getTokens: () => Promise<Tokens | null>;
  setTokens: (tokens: Tokens | null) => Promise<void>;
  onAuthLost: () => void;
};

const DEFAULT_TIMEOUT = 25_000;
const AUTH_PATHS = ['/api/admin/auth/login', '/api/admin/auth/refresh'];

function buildUrl(path: string) {
  if (/^https?:\/\//.test(path)) return path;
  return `${API_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export function createApiClient(deps: ApiClientDeps): ApiClient {
  async function refreshTokens(): Promise<Tokens> {
    const tokens = await deps.getTokens();
    if (!tokens?.refreshToken) throw new ApiError('انتهت الجلسة', 401);
    const res = await fetch(buildUrl('/api/admin/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    const payload = (await res.json().catch(() => null)) as { ok?: boolean; tokens?: Tokens; error?: string } | null;
    if (!res.ok || !payload?.ok || !payload.tokens) {
      throw new ApiError(payload?.error || 'انتهت الجلسة', res.status || 401);
    }
    await deps.setTokens(payload.tokens);
    return payload.tokens;
  }

  const singleFlightRefresh = createSingleFlight(refreshTokens);

  async function rawRequest(path: string, init: { method: string; options: RequestOptions }): Promise<Response> {
    const { method, options } = init;
    const tokens = options.auth === false ? null : await deps.getTokens();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || DEFAULT_TIMEOUT);
    const headers: Record<string, string> = { Accept: 'application/json', ...authHeaders(tokens) };
    let body: BodyInit | undefined;
    if (options.formData) {
      body = options.formData;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    try {
      return await fetch(buildUrl(path), {
        method,
        headers,
        body,
        signal: controller.signal,
      });
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError';
      throw new ApiError(aborted ? 'انتهت مهلة الاتصال بالخادم' : 'تعذّر الاتصال بالخادم — تحقق من الإنترنت', 0);
    } finally {
      clearTimeout(timer);
    }
  }

  async function parse<T>(res: Response): Promise<T> {
    const text = await res.text();
    let payload: Record<string, unknown> | null = null;
    try {
      payload = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      payload = null;
    }
    if (!res.ok) {
      const message = (payload && typeof payload.error === 'string' && payload.error) || `خطأ من الخادم (${res.status})`;
      throw new ApiError(message, res.status);
    }
    return (payload ?? {}) as T;
  }

  async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const isAuthPath = AUTH_PATHS.some((p) => path.startsWith(p));
    let res = await rawRequest(path, { method, options });
    if (res.status === 401 && options.auth !== false && !isAuthPath) {
      try {
        await singleFlightRefresh();
      } catch {
        await deps.setTokens(null);
        deps.onAuthLost();
        throw new ApiError('انتهت الجلسة — سجّل الدخول مرة أخرى', 401);
      }
      res = await rawRequest(path, { method, options });
      if (res.status === 401) {
        await deps.setTokens(null);
        deps.onAuthLost();
        throw new ApiError('انتهت الجلسة — سجّل الدخول مرة أخرى', 401);
      }
    }
    return parse<T>(res);
  }

  return {
    get: <T>(path: string) => request<T>('GET', path),
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
    patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
    delete: <T>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
    upload: <T>(path: string, formData: FormData) => request<T>('POST', path, { formData }),
  };
}
