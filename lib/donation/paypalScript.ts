// T-105 (#197): loads PayPal's button script in the browser. The client ID comes from the site's own server, which gives
// it out only when online payment is on and PayPal's settings are valid. Any problem (no answer, a blocked or slow
// script) gives 'failed', so the page can offer another way to give. No donor details are involved, and nothing here
// is specific to one charity. Relative imports only.

export const PAYPAL_SDK_URL = 'https://www.paypal.com/sdk/js';
/** For both steps together: the client ID and the script. */
export const SCRIPT_TIMEOUT_MS = 15_000;

export type PayPalScriptResult = 'ready' | 'failed';
/** Why it failed, for the trial site's telemetry (T-120). */
export type ScriptFailure = `config-${number}` | 'config-unreachable' | 'config-invalid' | 'script-timeout' | 'script-blocked' | 'script-empty';

const loaded = () => typeof (window as { paypal?: unknown }).paypal === 'object';

export function paypalScriptUrl(clientId: string, currency: string): string {
  return `${PAYPAL_SDK_URL}?${new URLSearchParams({ 'client-id': clientId, currency, intent: 'capture', components: 'buttons' })}`;
}

/** Asks `configUrl` for the client ID, then adds PayPal's script. Once `signal` is aborted, no script is added. */
export async function loadPayPalScript(configUrl: string, currency: string, signal: AbortSignal, onFailure?: (why: ScriptFailure) => void): Promise<PayPalScriptResult> {
  const failed = (why: ScriptFailure): PayPalScriptResult => {
    if (!signal.aborted) onFailure?.(why);
    return 'failed';
  };
  if (loaded()) return 'ready';
  const startedAt = performance.now();
  let clientId: unknown;
  try {
    const res = await fetch(configUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(SCRIPT_TIMEOUT_MS)]) });
    if (!res.ok) return failed(`config-${res.status}`);
    clientId = ((await res.json()) as { clientId?: unknown }).clientId;
  } catch {
    return failed('config-unreachable');
  }
  if (typeof clientId !== 'string' || !clientId || signal.aborted) return failed('config-invalid');
  const src = paypalScriptUrl(clientId, currency);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(failed('script-timeout')), Math.max(0, SCRIPT_TIMEOUT_MS - (performance.now() - startedAt)));
    let done = false;
    const finish = (result: PayPalScriptResult) => {
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    script.src = src;
    script.async = true;
    script.onload = () => {
      if (!done) finish(loaded() ? 'ready' : failed('script-empty'));
    };
    script.onerror = () => {
      if (!done) finish(failed('script-blocked'));
    };
    document.head.append(script);
  });
}
