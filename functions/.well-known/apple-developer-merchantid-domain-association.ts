// Cloudflare Pages Function: GET /.well-known/apple-developer-merchantid-domain-association (T-133).
// Apple reads this file to check that the site may show Apple Pay. PayPal publishes it, one for its sandbox and one for
// live payments, so the site passes on the one for the PayPal mode it is in, and a copy can't be wrong or out of date.
// 404 unless Apple Pay is switched on. It holds nothing about the charity or a donor.
// Apple needs a 200 over HTTPS, no redirect, and a binary content type (developer.paypal.com/docs/checkout/apm/apple-pay, read 2027-01-01).

import { logEvent } from '../../lib/donation/http.ts';
import { type PayPalEnv, applePayOn, paypalConfig } from '../../lib/paypal/client.ts';

const FILE = 'apple-developer-merchantid-domain-association';
export const ASSOCIATION_FILES = {
  sandbox: `https://www.paypalobjects.com/devdoc/apple-pay/sandbox/${FILE}`,
  live: `https://www.paypalobjects.com/devdoc/apple-pay/well-known/${FILE}`,
};
const MAX_BYTES = 100_000;
const TIMEOUT_MS = 10_000;

export async function handleAssociation(env: PayPalEnv, fetchImpl: typeof fetch = (...args) => fetch(...args)): Promise<Response> {
  const config = paypalConfig(env);
  if (!applePayOn(env) || !config.ok) return new Response(null, { status: 404 });
  const unavailable = (why: string) => {
    logEvent('apple-pay-domain', why, 502);
    return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  };
  try {
    const res = await fetchImpl(ASSOCIATION_FILES[config.mode], { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return unavailable('paypal refused');
    const file = await res.arrayBuffer();
    // An error page would fail Apple's check in a way that is hard to trace.
    if (file.byteLength === 0 || file.byteLength > MAX_BYTES || new TextDecoder().decode(file).trimStart().startsWith('<')) return unavailable('unexpected file');
    return new Response(file, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return unavailable('paypal unreachable');
  }
}

export const onRequestGet = ({ env }: { env: PayPalEnv }) => handleAssociation(env);
