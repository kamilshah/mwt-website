// Cloudflare Pages Function: GET /api/donate/config (T-105, #197, REQ-PAY-001).
// Gives the basket page PayPal's client ID, so it can load PayPal's buttons. The client ID is public by design; the
// secret, the webhook ID and the mode are never returned. It answers 503 unless online payment is on
// (content/checkout.json) and PayPal's settings are valid, so the two-switch rule for live payments (specs/04 §3)
// is decided by paypalConfig alone and a live client ID is never given out under any other combination.
// `applePay: true` is added only while the owner has switched Apple Pay on (T-133).
// Logs carry fixed labels and status codes only.

import checkoutJson from '../../../content/checkout.json' with { type: 'json' };
import { UNAVAILABLE, json, logEvent } from '../../../lib/donation/http.ts';
import { type PayPalEnv, applePayOn, paypalConfig } from '../../../lib/paypal/client.ts';
import { type Observer, type TelemetryEnv, observed } from '../../../lib/telemetry/store.ts';

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;

export function handleConfig(env: PayPalEnv, onlinePayment = checkoutJson.onlinePayment === true, observe?: Observer): Response {
  const refuse = (reason: string) => {
    logEvent('config', reason, 503);
    observe?.log(reason, 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  };
  if (onlinePayment !== true) return refuse('online payment is off');
  const config = paypalConfig(env);
  if (!config.ok) return refuse(`not configured: paypal ${config.reason}`);
  const clientId = env.PAYPAL_CLIENT_ID ?? '';
  if (!CLIENT_ID_RE.test(clientId)) return refuse('not configured: paypal client id');
  return json(200, { ok: true, clientId, ...(applePayOn(env) && { applePay: true }) });
}

export const onRequestGet = (context: { request: Request; env: PayPalEnv & TelemetryEnv }) => observed('config', context, async (observe) => handleConfig(context.env, undefined, observe));
