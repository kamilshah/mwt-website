'use client';

// T-105 (#197): PayPal's script on the basket page, only while online payment is on. Off means no request at all.
import { useEffect, useState } from 'react';
import { currentPath, loadedHere, reloadPage } from '@/lib/donation/pageLoad';
import { loadPayPalScript } from '@/lib/donation/paypalScript';

export type PayPalState = 'off' | 'loading' | 'ready' | 'failed';

export function usePayPalScript(enabled: boolean): PayPalState {
  const [state, setState] = useState<PayPalState>(enabled ? 'loading' : 'off');

  useEffect(() => {
    if (!enabled) return;
    // Reached from another page of the site: that page's security policy is still in force and blocks PayPal.
    if (!loadedHere()) {
      reloadPage();
      return;
    }
    const basket = currentPath();
    const stop = new AbortController();
    void loadPayPalScript('/api/donate/config', 'GBP', stop.signal).then((result) => {
      if (!stop.signal.aborted) setState(result);
    });
    return () => {
      stop.abort();
      // Moving to another page of the site: load it afresh, so PayPal's script and this page's policy don't go with it.
      if (currentPath() !== basket) reloadPage();
    };
  }, [enabled]);

  return state;
}
