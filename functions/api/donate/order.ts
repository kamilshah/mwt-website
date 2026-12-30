// Cloudflare Pages Function: POST /api/donate/order (T-087, #161, REQ-PAY-001).
// Creates a PayPal order for a basket, priced entirely on the server:
//   same origin → body ≤ 10,000 bytes, JSON → only the known fields → ledger, details store and PayPal configured →
//   price from content/funds.json and content/checkout.json (fail closed) → donor's details checked with the form's
//   own rules → Turnstile (action "donate") → rate limit (T-112) → work item stored → donor's details stored encrypted (T-097, #189) →
//   PayPal order (PayPal-Request-Id from the work reference) → order-created recorded.
// Nothing reaches PayPal until the work item and the details are both held. The donor's details go only to the
// encrypted store: never to the work item, PayPal, a log or an answer. Logs carry fixed labels and status codes only.
// The same submission arriving twice gets the same references, so there is one record and one order
// (lib/donation/submission.ts).
// Live PayPal is used only when the owner's switch allows it (lib/paypal/client.ts). Without the donations Sheet, the
// encrypted store, PayPal and Turnstile all configured, this answers 503 and nothing is created.

import catalogueJson from '../../../content/funds.json' with { type: 'json' };
import checkoutJson from '../../../content/checkout.json' with { type: 'json' };
import { TURNSTILE_ACTIONS, turnstileToken, verifyTurnstile } from '../../../lib/contact/turnstile.ts';
import type { DonationScriptEnv } from '../../../lib/donation/appsScriptLedger.ts';
import { CHECKOUT_FIELDS, checkoutDetails, holdDetails, readCheckoutInput } from '../../../lib/donation/checkoutDetails.ts';
import type { StoreEnv } from '../../../lib/donation/d1Store.ts';
import { type LedgerFor, type StoreFor, UNAVAILABLE, connectedLedger, connectedStore, json, logEvent, platformFetch, readJsonBody, sameOrigin } from '../../../lib/donation/http.ts';
import { recordEvent } from '../../../lib/donation/ledger.ts';
import { type Catalogue, type PricedOrder, type PricingSettings, priceOrder } from '../../../lib/donation/pricing.ts';
import { declarationRef, submissionRefs } from '../../../lib/donation/submission.ts';
import { type WorkItem, newWorkItem, orderMaySend } from '../../../lib/donation/workflow.ts';
import { DECLARATION_VERSION } from '../../../lib/giftaid/declaration.ts';
import { type PayPalEnv, type PayPalFetch, createPayPalClient, paypalConfig } from '../../../lib/paypal/client.ts';
import { type RateLimitEnv, checkRateLimit } from '../../../lib/security/rateLimit.ts';
import { SITE_NAME } from '../../../lib/site.ts';

export type DonateEnv = PayPalEnv & DonationScriptEnv & StoreEnv & RateLimitEnv & {
  /** Cloudflare Turnstile secret key. Required: without it no order is created. */
  TURNSTILE_SECRET_KEY?: string;
};

export type OrderDeps = {
  fetch: PayPalFetch;
  ledgerFor: LedgerFor<DonateEnv>;
  storeFor: StoreFor<DonateEnv>;
  now: () => number;
  settings: PricingSettings;
  catalogue: Catalogue;
};

const ALLOWED_KEYS = new Set<string>(['lines', 'contribution', 'currency', 'turnstileToken', ...CHECKOUT_FIELDS]);
const VERIFY_AGAIN = 'The verification check expired or did not work. Please complete it again and try again.';

export const defaultOrderDeps = (): OrderDeps => ({
  fetch: platformFetch,
  ledgerFor: connectedLedger,
  storeFor: connectedStore,
  now: () => Date.now(),
  settings: {
    onlinePayment: checkoutJson.onlinePayment === true,
    minimumGiftGbp: checkoutJson.minimumGiftGbp as number | null,
    donorContributionPercent: (checkoutJson as { donorContributionPercent?: number | null }).donorContributionPercent ?? null,
  },
  catalogue: catalogueJson as Catalogue,
});

export async function handleOrder(request: Request, env: DonateEnv, overrides: Partial<OrderDeps> = {}): Promise<Response> {
  const deps = { ...defaultOrderDeps(), ...overrides };
  const log = (event: string, status?: number) => logEvent('order', event, status);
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
    return json(400, { ok: false, code: 'bad-request', error: 'We could not read your basket. Please try again.' });
  }
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((k) => !ALLOWED_KEYS.has(k))) {
    // Only the basket, the donor's own details and choices, and the verification token are accepted.
    log('rejected: unexpected fields', 400);
    return json(400, { ok: false, code: 'bad-request', error: 'We could not read your basket. Please try again.' });
  }

  // Not set up: refuse before using the donor's verification token.
  const ledger = deps.ledgerFor(env, deps.fetch, deps.now);
  const config = paypalConfig(env);
  const store = deps.storeFor(env);
  if (!ledger || !store || !config.ok || !env.TURNSTILE_SECRET_KEY) {
    log(`not configured: ${!ledger ? 'ledger' : !store ? 'details store' : !config.ok ? `paypal ${config.reason}` : 'verification'}`, 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  const priced = priceOrder(input, deps.settings, deps.catalogue);
  if (!priced.ok) {
    if (priced.reason === 'not-ready') {
      // Setting names only (never values): the Treasurer's settings still to be supplied.
      log(`not ready: ${priced.missing.join(',')}`, 503);
      return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
    }
    log(`rejected: basket (${priced.error})`, 422);
    return json(422, { ok: false, code: priced.error, error: 'Please check the amounts in your basket and try again.' });
  }

  const checkout = readCheckoutInput(input as Record<string, unknown>);
  if (!checkout.ok) {
    if (checkout.reason === 'bad-shape') {
      log('rejected: checkout fields', 400);
      return json(400, { ok: false, code: 'bad-request', error: 'We could not read your details. Please try again.' });
    }
    log('rejected: donor details', 422);
    return json(422, { ok: false, code: 'donor', error: 'Please check your details and try again.', errors: checkout.errors });
  }

  const token = turnstileToken(input);
  const check = token
    ? await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, deps.fetch, { action: TURNSTILE_ACTIONS.donate })
    : { outcome: 'rejected' as const, reason: 'missing-input-response' };
  if (check.outcome !== 'passed') {
    const rejected = check.outcome === 'rejected';
    log(`${rejected ? 'rejected' : 'unavailable'}: verification (${check.reason})`, rejected ? 403 : 503);
    return rejected ? json(403, { ok: false, code: 'verification', error: VERIFY_AGAIN }) : json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  // How often orders can be created (T-112). Live payments need a working counter; the sandbox runs without one.
  const rate = await checkRateLimit(request, env, 'donate-order', deps.now());
  if (rate.status === 'limited') {
    log('rejected: rate limit', 429);
    const refused = json(429, { ok: false, code: 'limited', error: 'Too many donations have been started just now. Nothing has been charged. Please try again later.' });
    refused.headers.set('Retry-After', String(rate.retryAfterSeconds));
    return refused;
  }
  if (rate.status === 'unavailable' || (rate.status === 'off' && config.mode === 'live')) {
    log(`rate limit ${rate.status}`, 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  const client = createPayPalClient(env, deps.fetch);
  if (!client.ok) {
    log('not configured: paypal', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  // Durable state first: the work item, then the donor's details, exist before PayPal is asked for anything.
  const { order } = priced;
  const ref = await submissionRefs(checkout.input.submissionId, order);
  const { workRef } = ref;
  let item: WorkItem;
  try {
    ({ item } = await ledger.create(newWorkItem({ ...ref, amountPence: order.totalPence, now: deps.now() })));
  } catch {
    log('ledger error: create', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }
  if (item.payment.state === 'order-unresolved' || item.payment.state === 'cancelled') {
    log('repeat: checkout closed', 409);
    return json(409, { ok: false, code: 'expired', error: NOT_COMPLETED });
  }
  if (!['pending', 'order-unknown', 'order-created'].includes(item.payment.state)) {
    // This submission has already gone further. The page asks for its outcome; it never starts another payment.
    log('repeat: payment already started', 409);
    return json(409, { ok: false, code: 'already-started', workRef, error: 'This donation has already been started. Please check whether it went through before trying again.' });
  }
  if (!item.payment.orderId && !orderMaySend(item, deps.now())) {
    // PayPal may have forgotten this request's id, so sending it again could make a second order (T-098). Nothing is
    // saved for it either: the checkout is about to be closed (T-099).
    if (item.payment.state === 'order-unknown') return checking(workRef, log, 'repeat: order unknown');
    log('repeat: too late', 409);
    return json(409, { ok: false, code: 'expired', error: NOT_COMPLETED });
  }
  const details = checkoutDetails(checkout.input, order, { wording: DECLARATION_VERSION, reference: await declarationRef(workRef) });
  const held = await holdDetails(store, ref, details, deps.now()).catch(() => 'unavailable' as const);
  if (held === 'different') {
    log('repeat: details changed', 409);
    return json(409, { ok: false, code: 'changed', error: 'Your details changed after this donation was started. Please try again.' });
  }
  if (held !== 'held') {
    log('details store unavailable', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }
  if (item.payment.orderId) {
    log('repeat: same order', 200);
    return created(workRef, item.payment.orderId, order);
  }

  // Two copies at the same moment both get here: the PayPal-Request-Id comes from the work reference, so PayPal
  // answers both with one order.
  const paypal = await client.value.createOrder(workRef, order);
  if (!paypal.ok) {
    // No order id reached the browser, so nothing can be approved or charged against it.
    // - No answer, or an unreadable one: PayPal may have made the order. The processor asks again (T-098).
    // - Refused: the order can never be paid. Bad credentials: nothing was made, and the item stays pending.
    if (paypal.failure !== 'rejected' && paypal.failure !== 'misconfigured') {
      const noted = await recordEvent(ledger, workRef, { type: 'order-unknown' }, deps.now()).catch(() => null);
      if (!noted) {
        // Another copy of this submission may have got the order in the meantime.
        const current = await ledger.get(workRef).catch(() => null);
        if (current?.payment.state === 'order-created' && current.payment.orderId) {
          log('repeat: same order', 200);
          return created(workRef, current.payment.orderId, order);
        }
        log('ledger error: order-unknown');
      }
      return checking(workRef, log, `paypal create ${paypal.failure}`);
    }
    if (paypal.failure === 'rejected') await recordEvent(ledger, workRef, { type: 'payment-failed' }, deps.now()).catch(() => undefined);
    log(`paypal create ${paypal.failure}`, 502);
    return json(502, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  try {
    const stored = await recordEvent(ledger, workRef, { type: 'order-created', orderId: paypal.value.orderId }, deps.now());
    if (!stored.ok) throw new Error(stored.reason);
  } catch {
    log('ledger error: order-created', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  log('order created', 200);
  return created(workRef, paypal.value.orderId, order);
}

const NOT_COMPLETED = 'This donation was not completed, and nothing has been charged. Please start again.';

/** PayPal hasn't confirmed the order. Sending the same form again is safe; starting a new donation isn't needed. */
function checking(workRef: string, log: (event: string, status?: number) => void, event: string): Response {
  log(event, 202);
  return json(202, {
    ok: false,
    code: 'order-unknown',
    workRef,
    error: 'PayPal has not confirmed this donation yet. Nothing has been charged. Please wait a minute and check again on this page. Please do not start a new donation.',
  });
}

/** The answer for a created order: opaque references and the server's own totals. */
function created(workRef: string, orderId: string, order: PricedOrder): Response {
  return json(200, {
    ok: true,
    workRef,
    orderId,
    totals: {
      currency: order.currency,
      lines: order.lines.map(({ slug, name, amountPence }) => ({ slug, name, amountPence })),
      donationPence: order.donationPence,
      contributionPence: order.contributionPence,
      contributionPercent: order.contributionPercent,
      totalPence: order.totalPence,
    },
  });
}

export const onRequestPost = ({ request, env }: { request: Request; env: DonateEnv }) => handleOrder(request, env);
