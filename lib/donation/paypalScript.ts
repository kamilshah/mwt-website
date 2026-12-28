// T-105 (#197): loads PayPal's button script in the browser. The client ID comes from the site's own server, which gives
// it out only when online payment is on and PayPal's settings are valid. Any problem (no answer, a blocked or slow
// script) gives 'failed', so the page can offer another way to give. No donor details are involved, and nothing here
// is specific to one charity. Relative imports only.

export const PAYPAL_SDK_URL = 'https://www.paypal.com/sdk/js';
/** For both steps together: the client ID and the script. */
export const SCRIPT_TIMEOUT_MS = 15_000;

export type PayPalScriptResult = 'ready' | 'failed';

const loaded = () => typeof (window as { paypal?: unknown }).paypal === 'object';

export function paypalScriptUrl(clientId: string, currency: string): string {
  return `${PAYPAL_SDK_URL}?${new URLSearchParams({ 'client-id': clientId, currency, intent: 'capture', components: 'buttons' })}`;
}

/** Asks `configUrl` for the client ID, then adds PayPal's script. Once `signal` is aborted, no script is added. */
export async function loadPayPalScript(configUrl: string, currency: string, signal: AbortSignal): Promise<PayPalScriptResult> {
  if (loaded()) return 'ready';
  const startedAt = performance.now();
  let clientId: unknown;
  try {
    const res = await fetch(configUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(SCRIPT_TIMEOUT_MS)]) });
    if (!res.ok) return 'failed';
    clientId = ((await res.json()) as { clientId?: unknown }).clientId;
  } catch {
    return 'failed';
  }
  if (typeof clientId !== 'string' || !clientId || signal.aborted) return 'failed';
  const src = paypalScriptUrl(clientId, currency);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => resolve('failed'), Math.max(0, SCRIPT_TIMEOUT_MS - (performance.now() - startedAt)));
    const finish = (result: PayPalScriptResult) => {
      clearTimeout(timer);
      resolve(result);
    };
    script.src = src;
    script.async = true;
    script.onload = () => finish(loaded() ? 'ready' : 'failed');
    script.onerror = () => finish('failed');
    document.head.append(script);
  });
}
