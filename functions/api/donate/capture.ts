// Cloudflare Pages Function: POST /api/donate/capture (T-087, #161, REQ-PAY-001).
// Body: { workRef } and, optionally, { orderId }, which must then match. After a refresh the page has only the work
// reference (T-104, #196), which finds the stored order. Optionally { lookFirst: true }: nothing changes unless PayPal says the
// donor approved the order (T-134). Captures the donor-approved PayPal order and verifies it server-side
// (lib/donation/payment.ts). Idempotent: an already captured item returns the same success with no PayPal call; an
// uncertain one is reconciled with PayPal before any capture; a timeout returns 202 "pending". Never trusts an
// amount or success flag from the browser (none is accepted). Logs carry fixed labels and status codes only.

import checkoutJson from '../../../content/checkout.json' with { type: 'json' };
import type { DonationScriptEnv } from '../../../lib/donation/appsScriptLedger.ts';
import type { StoreEnv } from '../../../lib/donation/d1Store.ts';
import { type LedgerFor, type StoreFor, UNAVAILABLE, connectedLedger, connectedStore, json, logEvent, platformFetch, readJsonBody, sameOrigin } from '../../../lib/donation/http.ts';
import { type SettleOutcome, settlePayment } from '../../../lib/donation/payment.ts';
import { isWorkRef } from '../../../lib/donation/workflow.ts';
import { type PayPalEnv, type PayPalFetch, createPayPalClient } from '../../../lib/paypal/client.ts';
import { SITE_NAME } from '../../../lib/site.ts';
import { type Observer, type TelemetryEnv, observed } from '../../../lib/telemetry/store.ts';

export type CaptureEnv = PayPalEnv & DonationScriptEnv & StoreEnv & TelemetryEnv;

export type CaptureDeps = {
  fetch: PayPalFetch;
  ledgerFor: LedgerFor<CaptureEnv>;
  /** Only asked whether it is set up: this endpoint never reads the donor's details. */
  storeFor: StoreFor<CaptureEnv>;
  now: () => number;
  random: () => string;
  /** The normal online-payment switch (content/checkout.json). Off: this endpoint never calls PayPal. */
  onlinePayment: boolean;
  /** What telemetry is told (T-120). The endpoint works the same without it. */
  observe?: Observer;
};

const ORDER_ID_RE = /^[A-Z0-9-]{1,64}$/i;
const PENDING = 'We are confirming your payment with PayPal. Please do not pay again; check back shortly.';

const RESPONSES: Record<SettleOutcome, [number, Record<string, unknown>]> = {
  captured: [200, { ok: true, status: 'captured' }],
  pending: [202, { ok: false, code: 'pending', error: PENDING }],
  busy: [202, { ok: false, code: 'pending', error: PENDING }],
  failed: [402, { ok: false, code: 'declined', error: 'PayPal did not accept the payment. Nothing has been taken. Please try again.' }],
  'not-approved': [409, { ok: false, code: 'not-approved', error: 'The payment has not been approved in PayPal yet.' }],
  'not-verified': [502, { ok: false, code: 'not-verified', error: PENDING }],
  closed: [409, { ok: false, code: 'closed', error: 'This payment can no longer be completed. Please start again from your basket.' }],
  'not-found': [404, { ok: false, code: 'not-found', error: 'We could not find this payment. Please start again from your basket.' }],
  unavailable: [503, { ok: false, code: 'unavailable', error: UNAVAILABLE }],
};

export const defaultCaptureDeps = (): CaptureDeps => ({
  fetch: platformFetch,
  ledgerFor: connectedLedger,
  storeFor: connectedStore,
  now: () => Date.now(),
  random: () => crypto.randomUUID(),
  onlinePayment: checkoutJson.onlinePayment === true,
});

export async function handleCapture(request: Request, env: CaptureEnv, overrides: Partial<CaptureDeps> = {}): Promise<Response> {
  const deps = { ...defaultCaptureDeps(), ...overrides };
  const log = (event: string, status?: number) => {
    logEvent('capture', event, status);
    deps.observe?.log(event, status);
  };
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed.' });
  if (!sameOrigin(request)) {
    log('rejected: cross-origin', 403);
    return json(403, { ok: false, error: `Donations can only be made from the ${SITE_NAME} website.` });
  }

  let input: unknown;
  try {
    input = (await readJsonBody(request)).value;
  } catch {
    log('rejected: unreadable body', 400);
    return json(400, { ok: false, code: 'bad-request', error: 'We could not read the request. Please try again.' });
  }
  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  const orderId = body?.orderId === undefined ? undefined : String(body.orderId);
  const orderIdOk = orderId === undefined || (typeof body?.orderId === 'string' && ORDER_ID_RE.test(orderId));
  const keysOk = body !== null && Object.keys(body).every((k) => k === 'workRef' || k === 'orderId' || (k === 'lookFirst' && body.lookFirst === true));
  if (!body || !keysOk || !isWorkRef(body.workRef) || !orderIdOk) {
    log('rejected: bad request', 400);
    return json(400, { ok: false, code: 'bad-request', error: 'We could not read the request. Please try again.' });
  }

  deps.observe?.donation(body.workRef);

  const ledger = deps.ledgerFor(env, deps.fetch, deps.now);
  // Taking money needs both switches (specs/04 §3): online payment here, and PayPal's live mode in createPayPalClient.
  // Nor is money taken while the store that holds the donor's details isn't set up: the gift couldn't be recorded.
  // Either way, a payment already captured is still reported, from the ledger alone.
  const off = deps.onlinePayment !== true ? 'online payment is off' : !deps.storeFor(env) ? 'not configured: details store' : null;
  if (ledger && off) {
    const item = await ledger.get(body.workRef).catch(() => null);
    if (item?.payment.state === 'captured' && (orderId === undefined || item.payment.orderId === orderId)) {
      log('outcome captured', 200);
      return json(200, { ok: true, status: 'captured', workRef: body.workRef });
    }
    log(off, 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }
  const client = createPayPalClient(env, deps.fetch, { onFailure: deps.observe?.paypal });
  if (!ledger || !client.ok) {
    log(`not configured: ${!ledger ? 'ledger' : 'paypal'}`, 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  let outcome: SettleOutcome;
  try {
    outcome = await settlePayment({
      ledger,
      paypal: client.value,
      workRef: body.workRef,
      orderId,
      now: deps.now,
      worker: `capture-${deps.random()}`,
      allowCapture: true,
      lookFirst: body.lookFirst === true,
    });
  } catch {
    log('ledger error', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }
  const [status, reply] = RESPONSES[outcome];
  log(`outcome ${outcome}`, status);
  return json(status, outcome === 'captured' ? { ...reply, workRef: body.workRef } : reply);
}

export const onRequestPost = (context: { request: Request; env: CaptureEnv }) => observed('capture', context, (observe) => handleCapture(context.request, context.env, { observe }));
