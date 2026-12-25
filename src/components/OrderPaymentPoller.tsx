'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';

export function OrderPaymentPoller({
  orderId,
  token,
  active,
  initialOrderStatus,
  initialPaymentStatus,
  initialLinkState,
}: {
  orderId: string;
  token: string;
  active: boolean;
  initialOrderStatus: string;
  initialPaymentStatus: string;
  initialLinkState: string | null;
}) {
  const router = useRouter();
  const paymentRef = useRef(initialPaymentStatus);
  const linkRef = useRef(initialLinkState);
  const orderStatusRef = useRef<string>(initialOrderStatus);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const interval = setInterval(async () => {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch(`/api/orders/${orderId}/payment-status?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.paymentStatus === 'PAID' || data.paymentStatus === 'REFUNDED' || data.orderStatus === 'CANCELLED') {
          if (data.paymentStatus !== paymentRef.current || data.orderStatus !== orderStatusRef.current || data.linkState !== linkRef.current) {
            paymentRef.current = data.paymentStatus;
            orderStatusRef.current = data.orderStatus;
            linkRef.current = data.linkState;
            router.refresh();
          }
          stopped = true;
          clearInterval(interval);
          return;
        }
        if (data.paymentStatus !== paymentRef.current || data.orderStatus !== orderStatusRef.current || data.linkState !== linkRef.current) {
          paymentRef.current = data.paymentStatus;
          orderStatusRef.current = data.orderStatus;
          linkRef.current = data.linkState;
          router.refresh();
        }
      } catch {
        // ignore
      }
    }, 5000);
    return () => { stopped = true; clearInterval(interval); };
  }, [active, orderId, token, router]);

  return null;
}