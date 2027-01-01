// Cloudflare Pages Function: POST /api/donate/webhook (T-087, #161, REQ-PAY-001). PayPal calls this, not browsers.
// 1. The signature is verified with PayPal (verify-webhook-signature, PAYPAL_WEBHOOK_ID) before anything else; an
//    unverified event gets 400 and is not processed. If PayPal can't be asked, 503, so PayPal sends it again later.
// 2. PAYMENT.CAPTURE.COMPLETED: the work item named by the capture's custom_id is reconciled with GET order and the
//    same checks as the capture endpoint (lib/donation/payment.ts). It never starts a capture. Replays are no-ops.
//    It checks earlier payments even while online payment is switched off (specs/04 §3).
// 3. CHECKOUT.ORDER.APPROVED (T-133): the donor pressed Pay on PayPal's page, and may never come back to ours. The payment is
//    captured exactly as the capture endpoint would, under the same switches. Whichever comes first, it is taken once.
// 4. Every other event type is acknowledged with 200 and ignored.
// Logs carry fixed labels and status codes only: never the event body, headers or PayPal answers.

import checkoutJson from '../../../content/checkout.json' with { type: 'json' };
import type { DonationScriptEnv } from '../../../lib/donation/appsScriptLedger.ts';
import type { StoreEnv } from '../../../lib/donation/d1Store.ts';
import { type LedgerFor, type StoreFor, connectedLedger, connectedStore, json, logEvent, platformFetch, readJsonBody } from '../../../lib/donation/http.ts';
import { type SettleOutcome, settlePayment } from '../../../lib/donation/payment.ts';
import { isWorkRef } from '../../../lib/donation/workflow.ts';
import { type PayPalEnv, type PayPalFetch, type WebhookHeaders, createPayPalClient } from '../../../lib/paypal/client.ts';
import { type Observer, type TelemetryEnv, observed } from '../../../lib/telemetry/store.ts';

export type WebhookEnv = PayPalEnv & DonationScriptEnv & StoreEnv & TelemetryEnv;

export type WebhookDeps = {
  fetch: PayPalFetch;
  ledgerFor: LedgerFor<WebhookEnv>;
  /** Only asked whether it is set up, before a capture: without it the gift couldn't be recorded. */
  storeFor: StoreFor<WebhookEnv>;
  now: () => number;
  random: () => string;
  /** The online-payment switch. Off: nothing is captured. */
  onlinePayment: boolean;
  /** What telemetry is told (T-120). The endpoint works the same without it. */
  observe?: Observer;
};

/** PayPal's webhook events are a few kilobytes; anything far larger is not one. */
export const MAX_WEBHOOK_BYTES = 64_000;

export const defaultWebhookDeps = (): WebhookDeps => ({
  fetch: platformFetch,
  ledgerFor: connectedLedger,
  storeFor: connectedStore,
  now: () => Date.now(),
  random: () => crypto.randomUUID(),
  onlinePayment: checkoutJson.onlinePayment === true,
});

function transmission(request: Request): WebhookHeaders | null {
  const h = (name: string) => request.headers.get(name) ?? '';
  const out = {
    authAlgo: h('paypal-auth-algo'),
    certUrl: h('paypal-cert-url'),
    transmissionId: h('paypal-transmission-id'),
    transmissionSig: h('paypal-transmission-sig'),
    transmissionTime: h('paypal-transmission-time'),
  };
  return Object.values(out).every((v) => v.length > 0 && v.length <= 2048) ? out : null;
}

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export async function handleWebhook(request: Request, env: WebhookEnv, overrides: Partial<WebhookDeps> = {}): Promise<Response> {
  const deps = { ...defaultWebhookDeps(), ...overrides };
  const log = (event: string, status?: number) => {
    logEvent('webhook', event, status);
    deps.observe?.log(event, status);
  };
  if (request.method !== 'POST') return json(405, { ok: false });

  let event: Record<string, unknown> | null;
  let raw: string;
  try {
    const body = await readJsonBody(request, MAX_WEBHOOK_BYTES);
    event = rec(body.value);
    raw = body.raw;
  } catch {
    event = null;
    raw = '';
  }
  const headers = transmission(request);
  if (!event || !headers) {
    log('rejected: unreadable or unsigned', 400);
    return json(400, { ok: false });
  }

  const client = createPayPalClient(env, deps.fetch, { onFailure: deps.observe?.paypal });
  const ledger = deps.ledgerFor(env, deps.fetch, deps.now);
  if (!client.ok || !env.PAYPAL_WEBHOOK_ID || !ledger) {
    log(`not configured: ${!client.ok || !env.PAYPAL_WEBHOOK_ID ? 'paypal' : 'ledger'}`, 503);
    return json(503, { ok: false });
  }

  const verified = await client.value.verifyWebhook(headers, raw);
  if (!verified.ok) {
    log(`verification ${verified.failure}`, 503);
    return json(503, { ok: false });
  }
  if (!verified.value) {
    log('rejected: signature', 400);
    return json(400, { ok: false });
  }

  const approved = event.event_type === 'CHECKOUT.ORDER.APPROVED';
  if (!approved && event.event_type !== 'PAYMENT.CAPTURE.COMPLETED') {
    log('ignored: event type', 200);
    return json(200, { ok: true });
  }
  const resource = rec(event.resource);
  // An approved order names the donation in its purchase unit, a capture in itself.
  const workRef = approved ? rec(Array.isArray(resource?.purchase_units) ? resource.purchase_units[0] : null)?.custom_id : resource?.custom_id;
  if (!isWorkRef(workRef)) {
    log('ignored: no work reference', 200);
    return json(200, { ok: true });
  }
  deps.observe?.donation(workRef);
  if (approved && (deps.onlinePayment !== true || !deps.storeFor(env))) {
    log('ignored: approved, but payment is off', 200);
    return json(200, { ok: true });
  }
  const related = approved ? resource?.id : rec(rec(resource?.supplementary_data)?.related_ids)?.order_id;

  let outcome: SettleOutcome;
  try {
    const item = await ledger.get(workRef);
    if (item && typeof related === 'string' && related !== item.payment.orderId) outcome = 'not-found';
    else
      outcome = await settlePayment({
        ledger,
        paypal: client.value,
        workRef,
        now: deps.now,
        worker: `webhook-${deps.random()}`,
        allowCapture: approved,
      });
  } catch {
    log('ledger error', 503);
    return json(503, { ok: false });
  }
  // A busy item or one PayPal couldn't confirm yet: ask PayPal to send the event again later.
  if (outcome === 'busy' || outcome === 'pending' || outcome === 'unavailable') {
    log(`outcome ${outcome}`, 503);
    return json(503, { ok: false });
  }
  log(`outcome ${outcome}`, 200);
  return json(200, { ok: true });
}

export const onRequestPost = (context: { request: Request; env: WebhookEnv }) => observed('webhook', context, (observe) => handleWebhook(context.request, context.env, { observe }));
