'use client';

// T-105 (#197), T-133: whether this site can take a PayPal payment now. The site's own server says so; PayPal isn't contacted.
// Off means no request at all.
import { useEffect, useState } from 'react';
import { report } from '@/lib/telemetry/browser';

export type PayPalState = 'off' | 'loading' | 'ready' | 'failed';
export const READY_TIMEOUT_MS = 15_000;

export function usePayPalReady(enabled: boolean): PayPalState {
  const [state, setState] = useState<PayPalState>(enabled ? 'loading' : 'off');

  useEffect(() => {
    if (!enabled) return;
    const stop = new AbortController();
    const settle = (next: PayPalState, code?: string) => {
      if (stop.signal.aborted) return;
      if (code) report('paypal-script-failed', { code });
      setState(next);
    };
    fetch('/api/donate/config', { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(READY_TIMEOUT_MS)]) }).then(
      (res) => (res.ok ? settle('ready') : settle('failed', 'config-refused')),
      () => settle('failed', 'config-unreachable'),
    );
    return () => stop.abort();
  }, [enabled]);

  return state;
}
