'use client';

// T-126: loads the cookie choice and the code that talks to Google only where analytics is switched on, so that while it
// is off, and for everyone away from the live site, pages carry none of it.
import { Suspense, lazy, useSyncExternalStore } from 'react';
import { type Status, status, subscribe } from '@/lib/analytics/store';

const CookieBanner = lazy(() => import('./CookieBanner'));

export default function CookieChoice() {
  const current = useSyncExternalStore<Status>(subscribe, status, () => 'off');
  if (current === 'off') return null;
  return (
    <Suspense fallback={null}>
      <CookieBanner />
    </Suspense>
  );
}
