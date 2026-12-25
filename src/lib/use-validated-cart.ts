'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyCartValidation,
  cartLineKey,
  type CartSyncIssue,
  type CartValidationItem,
} from '@/lib/cart-validate';
import { replaceCart, type CartLine } from '@/lib/cart-client';

type ValidatePayload = { ok?: boolean; lines?: CartValidationItem[]; error?: string };

/**
 * Validates the local cart against authoritative server data (stock, price,
 * availability, drop access). Safe adjustments (qty clamp, price/name/image
 * refresh) are applied to localStorage once; remaining issues are exposed so
 * drawers/cart can explain them and block checkout when a line is unavailable.
 */
export type CartLineLimit = { maxQty: number; ok: boolean; reason: string | null };

export function useValidatedCart(lines: CartLine[] | null, active = true) {
  const [issues, setIssues] = useState<CartSyncIssue[]>([]);
  const [limits, setLimits] = useState<Record<string, CartLineLimit>>({});
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validated, setValidated] = useState(false);
  const pendingSyncKey = useRef<string>('');
  const linesRef = useRef<CartLine[] | null>(lines);
  linesRef.current = lines;

  const key = lines
    ? lines.map((l) => `${cartLineKey(l)}|${l.qty}|${l.price}|${l.size}`).join(';')
    : '';

  const clearIssues = useCallback(() => setIssues([]), []);

  useEffect(() => {
    if (!active) return;
    if (!lines || lines.length === 0) {
      setIssues([]);
      setLimits({});
      setValidating(false);
      setError(null);
      setValidated(true);
      pendingSyncKey.current = '';
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setValidating(true);
    const timer = window.setTimeout(async () => {
      try {
        const current = linesRef.current || [];
        const res = await fetch('/api/cart/validate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            items: current.map((l) => ({ productId: l.productId, size: l.size, color: l.color || '', qty: l.qty })),
          }),
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => null)) as ValidatePayload | null;
        if (cancelled) return;
        if (!res.ok || !data?.ok || !Array.isArray(data.lines)) {
          setError(data?.error || 'تعذّر التحقق من المخزون الآن.');
          setValidated(true);
          setValidating(false);
          return;
        }
        const applied = applyCartValidation(current, data.lines);
        const nextLimits: Record<string, CartLineLimit> = {};
        for (const line of data.lines) {
          nextLimits[cartLineKey(line)] = { maxQty: line.maxQty, ok: line.ok, reason: line.reason };
        }
        setLimits(nextLimits);
        setError(null);
        setValidated(true);
        if (applied.changed) {
          const nextKey = applied.lines
            .map((l) => `${cartLineKey(l)}|${l.qty}|${l.price}|${l.size}`)
            .join(';');
          pendingSyncKey.current = nextKey;
          setIssues(applied.issues);
          replaceCart(applied.lines);
        } else if (applied.issues.length > 0) {
          setIssues(applied.issues);
        } else if (pendingSyncKey.current && pendingSyncKey.current === key) {
          // This response is the confirmation pass right after our own sync;
          // keep the adjustment notices visible for the customer.
          pendingSyncKey.current = '';
        } else {
          setIssues([]);
        }
      } catch (e) {
        if (cancelled || (e instanceof DOMException && e.name === 'AbortError')) return;
        setError('تعذّر التحقق من المخزون الآن.');
      } finally {
        if (!cancelled) setValidating(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
    // key captures line identity/qty/price; linesRef always holds the latest array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active]);

  const unavailableKeys = new Set(issues.filter((i) => i.kind === 'unavailable').map((i) => i.key));

  return {
    issues,
    limits,
    unavailableKeys,
    validating,
    error,
    validated,
    clearIssues,
  };
}
