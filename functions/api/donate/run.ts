// Cloudflare Pages Function: POST /api/donate/run (T-096, #188, REQ-PAY-001). The donations script calls this every
// minute when work is due; browsers and donors never do. docs/DONATION-RECOVERY.md, "The scheduler".
// 1. Off unless DONATION_PROCESSING is exactly "on" and DONATION_RUN_SECRET is set: 503, and the request isn't read.
// 2. The request must be signed with that secret and under 5 minutes old. It names no donation, so a repeated request
//    can only do work that is already due.
// 3. Every setting must be present, or nothing runs.
// 4. One piece of work is done (lib/donation/run.ts). It never captures a payment. While online payment is on, it may send
//    a create request that timed out again, with the same PayPal-Request-Id, so PayPal returns the first order (T-098).
//    While it is off that is never sent, and earlier payments are still checked, recorded and receipted (specs/04 §3).
// Logs carry fixed labels, status codes and opaque work references only.

import checkoutJson from '../../../content/checkout.json' with { type: 'json' };
import { type GmailEnv, type GmailFetch, gmailConfigured } from '../../../lib/contact/gmail.ts';
import { TEST_SUBJECT_PREFIX } from '../../../lib/contact/environment.ts';
import { signRecord } from '../../../lib/contact/sheet.ts';
import { type DonationScriptFetch, appsScriptLedger } from '../../../lib/donation/appsScriptLedger.ts';
import { type CheckoutDetails, parseCheckoutDetails, storedDetailsSource } from '../../../lib/donation/checkoutDetails.ts';
import { type StoreEnv, donationDetailsStore } from '../../../lib/donation/d1Store.ts';
import { json, logEvent, readJsonBody } from '../../../lib/donation/http.ts';
import type { WorkLedger } from '../../../lib/donation/ledger.ts';
import { resendOrderStep } from '../../../lib/donation/orderRecovery.ts';
import type { ProcessorSteps } from '../../../lib/donation/processor.ts';
import { type ReceiptEnv, confirmThenReceipt, receiptLive, recipientAllowed, sendReceipt } from '../../../lib/donation/receipt.ts';
import type { PaymentProvider } from '../../../lib/donation/paymentProvider.ts';
import { type DeclarationDestination, type DonationRecordDestination, type DonationRecorder, type RecorderEnv, donationRecorder } from '../../../lib/donation/recording.ts';
import { runOnce } from '../../../lib/donation/run.ts';
import { type TemporaryStore, donationSettlementGate, removeSettledDetails } from '../../../lib/donation/temporaryStore.ts';
import { DECLARATION_VERSION } from '../../../lib/giftaid/declaration.ts';
import { DONOR_SUBJECT, renderDonorConfirmation } from '../../../lib/giftaid/emailTemplate.ts';
import { DONATION_RECEIPT } from '../../../lib/notify/brand.ts';
import { type NotificationMessage, type NotificationSender, createGmailSender } from '../../../lib/notify/sender.ts';
import { type PayPalEnv, type PayPalFetch, createPayPalClient } from '../../../lib/paypal/client.ts';
import { CONTACT_EMAIL } from '../../../lib/site.ts';
import { type Observer, type TelemetryEnv, observed } from '../../../lib/telemetry/store.ts';

export type RunEnv = PayPalEnv &
  RecorderEnv &
  StoreEnv &
  GmailEnv &
  TelemetryEnv &
  ReceiptEnv & {
    /** The mailbox that sends the receipts (docs/GMAIL-SETUP.md). */
    CONTACT_FROM_EMAIL?: string;
    /** The switch. Anything but exactly "on" means off. */
    DONATION_PROCESSING?: string;
    /** Signs the scheduler's requests. Its own secret, never the ledger's. */
    DONATION_RUN_SECRET?: string;
  };

export type RunDeps = { fetch: typeof fetch; now: () => number; random: () => number; onlinePayment: boolean; observe?: Observer };

export const MAX_RUN_BYTES = 1_000;
/** The same window as the scripts' own requests. */
export const MAX_RUN_AGE_MS = 300_000;
const MAIL_TIMEOUT_MS = 20_000;
const MIN_SECRET_LENGTH = 32;

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signedAndFresh(request: Request, secret: string, now: number): Promise<boolean> {
  try {
    const { v, ts, id, record, sig } = (await readJsonBody(request, MAX_RUN_BYTES)).value as Record<string, unknown>;
    if (v !== 1 || typeof ts !== 'number' || !(Math.abs(now - ts) <= MAX_RUN_AGE_MS)) return false;
    if (typeof id !== 'string' || !/^RN-[0-9a-f]{16}$/.test(id) || typeof sig !== 'string') return false;
    if (JSON.stringify(record) !== '{"op":"donation.run"}') return false;
    return sameText(sig, await signRecord(secret, ts, id, record as object));
  } catch {
    return false;
  }
}

type Parts = { ledger: WorkLedger; recorder: DonationRecordDestination & DeclarationDestination; paypal: PaymentProvider; store: TemporaryStore<CheckoutDetails>; sender: NotificationSender };

/** Everything a run needs, or the name of the first part that isn't configured. */
function connect(env: RunEnv, deps: RunDeps): Parts | string {
  const scriptFetch = deps.fetch as unknown as DonationScriptFetch;
  const ledger = appsScriptLedger(env, scriptFetch, { now: deps.now });
  if (ledger.status === 'off') return 'ledger';
  const paypal = createPayPalClient(env, deps.fetch as unknown as PayPalFetch, { onFailure: deps.observe?.paypal });
  if (!paypal.ok) return 'paypal';
  if (!env.CONTACT_FROM_EMAIL || !gmailConfigured(env)) return 'mail';
  // The recorder reads the store, and the store's guard asks the recorder, so each looks the other up when it is used.
  let recorder: DonationRecorder | null = null;
  const store = donationDetailsStore<CheckoutDetails>(env, {
    parse: parseCheckoutDetails,
    gate: donationSettlementGate({
      ledger: ledger.ledger,
      lookupRecord: async (item) => (recorder ? recorder.lookupRecord(item) : { status: 'failed', failure: 'misconfigured' }),
    }),
  });
  if (store.status === 'off') return 'details store';
  const recording = donationRecorder(env, scriptFetch, { now: deps.now, details: storedDetailsSource(store.store) });
  if (recording.status === 'off') return 'recording';
  recorder = recording.recorder;
  const sender = createGmailSender({ from: env.CONTACT_FROM_EMAIL, env, fetch: deps.fetch as unknown as GmailFetch, timeoutMs: MAIL_TIMEOUT_MS });
  return { ledger: ledger.ledger, recorder, paypal: paypal.value, store: store.store, sender };
}

/** The Gift Aid form's own confirmation email, for a declaration made at checkout (T-110). */
function declarationMessage(workRef: string, date: number, { donor, order }: CheckoutDetails, env: RunEnv, log: (label: string) => void): NotificationMessage | null {
  const { reference, wording } = order.giftAid;
  if (!reference) return null;
  if (wording !== DECLARATION_VERSION) {
    // The email quotes the wording. After a change it would quote words this donor never saw.
    log(`declaration email not sent: the wording has changed ${workRef}`);
    return null;
  }
  return {
    to: donor.email,
    replyTo: CONTACT_EMAIL,
    subject: receiptLive(env) ? DONOR_SUBJECT : `${TEST_SUBJECT_PREFIX}${DONOR_SUBJECT}`,
    ...renderDonorConfirmation({ values: donor, reference, date: new Date(date) }),
    reference: `${workRef}-declaration`,
  };
}

function connectedSteps({ recorder, paypal, store, sender }: Parts, env: RunEnv, { onlinePayment, siteOrigin }: { onlinePayment: boolean; siteOrigin: string }, log: (label: string) => void): ProcessorSteps {
  return {
    resendOrder: resendOrderStep({ paypal, store, onlinePayment, siteOrigin }),
    /** Asks PayPal what happened to the order. Read only. */
    async reconcileCapture(item) {
      const { orderId } = item.payment;
      if (!orderId) return { status: 'unknown' };
      const order = await paypal.getOrder(orderId);
      if (!order.ok) {
        // PayPal no longer has it. That means "never captured" only while no capture was ever asked for, which is
        // recorded before it is sent (lib/donation/payment.ts). Otherwise it stays unknown (T-099).
        if (order.notFound && item.payment.state === 'order-created') return { status: 'not-captured' };
        log(`paypal check ${order.failure}`);
        return { status: 'unknown' };
      }
      const found = paypal.assess(order.value, { orderId, workRef: item.workRef, amountPence: item.amountPence });
      if (found.outcome === 'paid') return { status: 'captured', captureId: found.captureId, amountPence: found.amountPence, currency: found.currency };
      // Never captured, and the time a capture could still be under way has passed (the grace period).
      if (found.outcome === 'failed' || found.outcome === 'approved' || found.outcome === 'not-approved') return { status: 'not-captured' };
      log(`paypal check: ${found.outcome} ${item.workRef}`);
      return { status: 'unknown' };
    },
    async detailsHeld({ workRef, payloadRef }) {
      if (!payloadRef) return 'never-saved';
      const { status } = await store.read({ workRef, payloadRef });
      return status === 'found' ? 'held' : status === 'missing' ? 'never-saved' : 'unknown';
    },
    record: (item) => recorder.record(item),
    recordUnsuccessful: (item) => recorder.recordUnsuccessful(item),
    lookupRecord: (item) => recorder.lookupRecord(item),
    async sendReceipt(item) {
      if (!item.payloadRef) return { status: 'failed', failure: 'invalid-response' };
      const stored = await store.read({ workRef: item.workRef, payloadRef: item.payloadRef });
      if (stored.status !== 'found') return { status: 'failed', failure: stored.status === 'failed' ? 'unavailable' : 'invalid-response' };
      const { donor, order } = stored.contents;
      const receipt = (giftAidRef: string | null) =>
        sendReceipt({
          item,
          sender,
          env,
          charity: DONATION_RECEIPT,
          payload: {
            name: [donor.title, donor.firstName, donor.surname].filter(Boolean).join(' '),
            email: donor.email,
            lines: order.lines.map((l) => ({ ...l, fundSlug: l.slug })),
            contributionPence: order.contributionPence,
            giftAidRef,
          },
        });
      const { reference } = order.giftAid;
      // Without Gift Aid there is only the receipt. A donor who may not be emailed in a trial gets neither email.
      const sent =
        reference && recipientAllowed(donor.email, env)
          ? await confirmThenReceipt({
              state: () => recorder.declarationState(item, reference),
              message: () => declarationMessage(item.workRef, item.createdAt, stored.contents, env, log),
              sender,
              confirmed: () => recorder.declarationConfirmed(item, reference),
              receipt,
            })
          : await receipt(null);
      // The workflow starts a receipt only once the recording is settled, so this can't happen here. Nothing was sent.
      return sent.status === 'not-ready' ? { status: 'failed', failure: 'rejected' } : sent;
    },
    // The send-only Gmail permission can't search the Sent folder. "Could not tell" keeps the receipt in the recovery
    // view for the owner, and it is never sent twice.
    lookupReceipt: async () => ({ status: 'failed', failure: 'unavailable' }),
  };
}

export async function handleRun(request: Request, env: RunEnv, overrides: Partial<RunDeps> = {}): Promise<Response> {
  const deps: RunDeps = { fetch: (...args) => fetch(...args), now: Date.now, random: Math.random, onlinePayment: checkoutJson.onlinePayment === true, ...overrides };
  const log = (event: string, status?: number) => {
    logEvent('run', event, status);
    // "off" is a setting, not an event: the script may still ask every minute.
    if (event !== 'off') deps.observe?.log(event, status);
  };
  if (request.method !== 'POST') return json(405, { ok: false });

  const secret = env.DONATION_RUN_SECRET ?? '';
  if (env.DONATION_PROCESSING !== 'on' || secret.length < MIN_SECRET_LENGTH || secret === env.DONATION_LEDGER_SECRET) {
    log('off', 503);
    return json(503, { ok: false });
  }
  if (!(await signedAndFresh(request, secret, deps.now()))) {
    log('rejected: signature', 401);
    return json(401, { ok: false });
  }
  const parts = connect(env, deps);
  if (typeof parts === 'string') {
    log(`not configured: ${parts}`, 503);
    return json(503, { ok: false });
  }

  try {
    const now = deps.now();
    const { ledger, store } = parts;
    const result = await runOnce({
      ledger,
      steps: connectedSteps(parts, env, { onlinePayment: deps.onlinePayment, siteOrigin: new URL(request.url).origin }, log),
      removeDetails: async ({ workRef, payloadRef }) =>
        payloadRef !== null && (await removeSettledDetails({ store, ledger, ref: { workRef, payloadRef }, now })).status === 'removed',
      now,
      random: deps.random,
    });
    if (result.unreadable > 0) log(`unreadable rows: ${result.unreadable}`);
    if (result.did) log(`${result.did.step}: ${result.did.outcome} ${result.did.workRef}`, 200);
    return json(200, { ok: true, more: result.more });
  } catch {
    log('ledger error', 503);
    return json(503, { ok: false });
  }
}

export const onRequestPost = (context: { request: Request; env: RunEnv }) => observed('run', context, (observe) => handleRun(context.request, context.env, { observe }));
