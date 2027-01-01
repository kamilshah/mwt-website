'use client';

// T-105 (#197): PayPal's script on the basket page, only while online payment is on. Off means no request at all.
import { useEffect, useRef, useState } from 'react';
import { currentPath, loadedHere, reloadPage } from '@/lib/donation/pageLoad';
import { loadPayPalScript } from '@/lib/donation/paypalScript';
import { report } from '@/lib/telemetry/browser';

export type PayPalState = 'off' | 'loading' | 'ready' | 'failed';

/** `basketSaved` false: the browser refused to save the basket, so loading the page afresh would lose it. */
export function usePayPalScript(enabled: boolean, basketSaved = true): PayPalState {
  const mayReload = useRef(basketSaved); // as the donor arrived: a later change to the basket never reloads the page
  const [state, setState] = useState<PayPalState>(enabled ? 'loading' : 'off');

  useEffect(() => {
    if (!enabled) return;
    // Reached from another page of the site: that page's security policy is still in force and blocks PayPal.
    if (!loadedHere()) {
      if (mayReload.current) reloadPage();
      else setState('failed'); // keep the donor's basket on the page, and offer bank transfer (T-109)
      return;
    }
    const basket = currentPath();
    const stop = new AbortController();
    void loadPayPalScript('/api/donate/config', 'GBP', stop.signal, (code) => report('paypal-script-failed', { code })).then((result) => {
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
