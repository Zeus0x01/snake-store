'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { captureAttribution, getAttribution, initMetaPixel, isMetaPixelReady, trackMetaEvent } from '@/lib/meta-client';

export default function MetaPixel() {
  const pathname = usePathname() || '/';
  const isAdmin = pathname.startsWith('/admin');
  const [ready, setReady] = useState(false);
  const lastPageRef = useRef<string | null>(null);

  useEffect(() => {
    if (isAdmin) return;
    getAttribution();
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/public/site', { cache: 'no-store' });
        const data = await res.json();
        const pixelId = typeof data?.settings?.metaPixelId === 'string' ? data.settings.metaPixelId : '';
        if (cancelled || !/^\d{5,25}$/.test(pixelId)) return;
        initMetaPixel(pixelId);
        setReady(true);
        if (!lastPageRef.current) {
          lastPageRef.current = pathname;
          trackMetaEvent('PageView');
        }
      } catch {
        // Pixel must never block storefront rendering.
      }
    })();
    return () => {
      cancelled = true;
    };
    // Pixel initialization runs once per storefront session; route changes are tracked below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin || !ready || !isMetaPixelReady()) return;
    if (lastPageRef.current === pathname) return;
    lastPageRef.current = pathname;
    trackMetaEvent('PageView');
  }, [pathname, ready, isAdmin]);

  useEffect(() => {
    if (isAdmin) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') captureAttribution();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isAdmin]);

  return null;
}
