// Cloudflare Pages Function: POST /api/donate/order (T-087, #161, REQ-PAY-001).
// Creates a PayPal order for a basket, priced entirely on the server:
//   same origin → body ≤ 10,000 bytes, JSON → only { lines, contribution, currency?, submissionId,
//   turnstileToken } →
//   ledger and PayPal configured → price from content/funds.json and content/checkout.json (fail closed) →
//   Turnstile (action "donate") → work item stored BEFORE PayPal is called → PayPal order (PayPal-Request-Id from
//   the work reference) → order-created recorded.
// The same submission arriving twice gets the same work item and PayPal order (lib/donation/submission.ts).
// The request carries no donor personal data. Logs carry fixed labels and status codes only.
// Live PayPal is used only when the owner's switch allows it (lib/paypal/client.ts); the ledger adapter is not
// connected yet (#164), so by default this answers 503 and nothing is created.

import catalogueJson from '../../../content/funds.json' with { type: 'json' };
import checkoutJson from '../../../content/checkout.json' with { type: 'json' };
import { TURNSTILE_ACTIONS, turnstileToken, verifyTurnstile } from '../../../lib/contact/turnstile.ts';
import { type LedgerFor, UNAVAILABLE, json, logEvent, noLedger, readJsonBody, sameOrigin } from '../../../lib/donation/http.ts';
import { recordEvent } from '../../../lib/donation/ledger.ts';
import { type Catalogue, type PricedOrder, type PricingSettings, priceOrder } from '../../../lib/donation/pricing.ts';
import { isSubmissionId, submissionWorkRef } from '../../../lib/donation/submission.ts';
import { type WorkItem, newWorkItem } from '../../../lib/donation/workflow.ts';
import { type PayPalEnv, type PayPalFetch, createPayPalClient, paypalConfig } from '../../../lib/paypal/client.ts';

export type DonateEnv = PayPalEnv & {
  /** Cloudflare Turnstile secret key. Required: without it no order is created. */
  TURNSTILE_SECRET_KEY?: string;
};

export type OrderDeps = {
  fetch: PayPalFetch;
  ledgerFor: LedgerFor<DonateEnv>;
  now: () => number;
  settings: PricingSettings;
  catalogue: Catalogue;
};

const ALLOWED_KEYS = new Set(['lines', 'contribution', 'currency', 'submissionId', 'turnstileToken']);
const VERIFY_AGAIN = 'The verification check expired or did not work. Please complete it again and try again.';

export const defaultOrderDeps = (): OrderDeps => ({
  fetch: fetch as unknown as PayPalFetch,
  ledgerFor: noLedger,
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
    return json(403, { ok: false, error: 'Donations can only be made from the Mercy Welfare Trust website.' });
  }

  let input: unknown;
  try {
    input = (await readJsonBody(request)).value;
  } catch {
    log('rejected: unreadable body', 400);
    return json(400, { ok: false, code: 'bad-request', error: 'We could not read your basket. Please try again.' });
  }
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((k) => !ALLOWED_KEYS.has(k)) || !isSubmissionId((input as { submissionId?: unknown }).submissionId)) {
    // Only the basket, the contribution choice, the page's random submission id and the verification token are accepted: no personal data here.
    log('rejected: unexpected fields', 400);
    return json(400, { ok: false, code: 'bad-request', error: 'We could not read your basket. Please try again.' });
  }

  // Not set up: refuse before using the donor's verification token.
  const ledger = deps.ledgerFor(env);
  const config = paypalConfig(env);
  if (!ledger || !config.ok || !env.TURNSTILE_SECRET_KEY) {
    log(`not configured: ${!ledger ? 'ledger' : !config.ok ? `paypal ${config.reason}` : 'verification'}`, 503);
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

  const token = turnstileToken(input);
  const check = token
    ? await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, deps.fetch, { action: TURNSTILE_ACTIONS.donate })
    : { outcome: 'rejected' as const, reason: 'missing-input-response' };
  if (check.outcome !== 'passed') {
    const rejected = check.outcome === 'rejected';
    log(`${rejected ? 'rejected' : 'unavailable'}: verification (${check.reason})`, rejected ? 403 : 503);
    return rejected ? json(403, { ok: false, code: 'verification', error: VERIFY_AGAIN }) : json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  const client = createPayPalClient(env, deps.fetch);
  if (!client.ok) {
    log('not configured: paypal', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  // Durable state first: the work item exists before PayPal is asked for anything. The same submission arriving again
  // finds the item it made before, and through it the same PayPal order.
  const { order } = priced;
  const workRef = await submissionWorkRef((input as { submissionId: string }).submissionId, order);
  let item: WorkItem;
  try {
    ({ item } = await ledger.create(newWorkItem({ workRef, amountPence: order.totalPence, payloadRef: null, now: deps.now() })));
  } catch {
    log('ledger error: create', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }
  if (item.payment.state !== 'pending' && item.payment.state !== 'order-created') {
    // This submission has already gone further. The page asks for its outcome; it never starts another payment.
    log('repeat: payment already started', 409);
    return json(409, { ok: false, code: 'already-started', workRef, error: 'This donation has already been started. Please check whether it went through before trying again.' });
  }
  if (item.payment.orderId) {
    log('repeat: same order', 200);
    return created(workRef, item.payment.orderId, order);
  }

  // Two copies at the same moment both get here: the PayPal-Request-Id comes from the work reference, so PayPal
  // answers both with one order.
  const paypal = await client.value.createOrder(workRef, order);
  if (!paypal.ok) {
    // A rejected order can never be paid; anything else leaves the item pending (no order id reached the browser,
    // so nothing can be approved or charged against it).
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
