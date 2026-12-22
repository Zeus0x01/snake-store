'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { initCartTracking } from '@/lib/cart-client';

/** Hydrates abandoned-cart tracking for carts already persisted in localStorage. */
export default function CartTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname.startsWith('/admin')) return;
    initCartTracking();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'snake_cart_v1' || e.key === 'snake_cart_token_v1') initCartTracking();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [pathname]);

  return null;
}
