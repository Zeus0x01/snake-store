'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  egp,
  fmtDate,
  fmtDateTime,
  timeAgo,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  FULFILLMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  statusBadgeClass,
  paymentBadgeClass,
} from '@/lib/admin-format';
import { useRouter } from 'next/navigation';

type ToastState = { message: string; error?: boolean } | null;
const ToastContext = createContext<{ toast: (message: string, isError?: boolean) => void }>({
  toast: () => undefined,
});

export function AdminToastProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((message: string, isError = false) => {
    setState({ message, error: isError });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(null), isError ? 5200 : 3200);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {state && (
        <div className={`ad-toast${state.error ? ' ad-toast--err' : ''}`} role="status">
          {state.message}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useAdminToast() {
  return useContext(ToastContext).toast;
}

export async function adminFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit & { json?: unknown } = {},
): Promise<{ ok: boolean; status: number; data: T & { error?: string; ok?: boolean } }> {
  const { json, ...rest } = options;
  const headers = new Headers(rest.headers || {});
  let body = rest.body;
  if (json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(json);
  }
  let res: Response;
  try {
    res = await fetch(url, { ...rest, headers, body, credentials: 'same-origin' });
  } catch {
    return { ok: false, status: 0, data: { error: 'تعذّر الاتصال بالسيرفر — تحقق من الشبكة' } as T & { error?: string } };
  }
  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/admin/login')) {
    window.location.href = '/admin/login';
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const text = await res.text().catch(() => '');
    return { ok: res.ok, status: res.status, data: { error: res.ok ? undefined : text.slice(0, 200) } as T & { error?: string } };
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; ok?: boolean };
  return { ok: res.ok && data.ok !== false, status: res.status, data };
}

export {
  egp,
  fmtDate,
  fmtDateTime,
  timeAgo,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  FULFILLMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  statusBadgeClass,
  paymentBadgeClass,
};

export function Modal({
  title,
  onClose,
  children,
  footer,
  size = '',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: '' | 'ad-modal--sm' | 'ad-modal--lg';
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="ad-modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ad-modal ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ad-modal-head">
          <h2>{title}</h2>
          <button type="button" className="ad-close" onClick={onClose} aria-label="إغلاق">×</button>
        </div>
        <div className="ad-modal-body">{children}</div>
        {footer && <div className="ad-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export function useAdminPath() {
  const router = useRouter();
  return router;
}
