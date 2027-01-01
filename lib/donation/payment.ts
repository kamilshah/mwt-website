// T-087 (#161): capture and reconciliation of a work item's PayPal payment, shared by POST /api/donate/capture and
// the PayPal webhook. The rules (docs/DONATION-WORKFLOW.md, "PayPal order, capture and webhook"):
// - one worker at a time per work item (the ledger's expiring lease);
// - a capture-pending or capture-unknown item is reconciled with GET order BEFORE any capture call, and captured
//   again only when PayPal shows the order approved and never captured (same PayPal-Request-Id, so PayPal itself
//   would also return the first result rather than charge twice);
// - "captured" is recorded only when the provider's `assess` says paid (status, amount, currency, order, custom_id);
// - any outcome that may have taken money but can't be verified leaves the item capture-unknown for reconciliation.
// Never reads or trusts anything the browser says beyond the work reference and order id it echoes back.
// Relative imports only.

import { type WorkLedger, recordEvent } from './ledger.ts';
import { type WorkItem, type WorkflowEvent, TransitionError } from './workflow.ts';
import type { PaymentAssessment, PaymentProvider } from './paymentProvider.ts';

/** How long one worker holds a work item while it talks to PayPal. A crashed worker's lease simply expires. */
export const CAPTURE_LEASE_MS = 60_000;

export type SettleOutcome =
  | 'captured' // verified paid (now or earlier)
  | 'pending' // outcome not yet known; reconcile later (never capture blindly)
  | 'failed' // PayPal declined or failed it; nothing was taken
  | 'not-approved' // the donor has not approved the order
  | 'not-verified' // PayPal's answer disagrees with the work item: a person must look (#165)
  | 'closed' // the item is already failed or cancelled
  | 'busy' // another worker holds the item
  | 'not-found' // no such item, or the order id doesn't match it
  | 'unavailable'; // storage or configuration failed before PayPal was asked to do anything

export type SettleInput = {
  ledger: WorkLedger;
  paypal: PaymentProvider;
  workRef: string;
  /** The order id the caller expects; must equal the stored one. Omit (webhook) to use the stored one. */
  orderId?: string;
  now: () => number;
  worker: string;
  /** false: only reconcile, never start a capture (the webhook, except when PayPal says the donor has approved). */
  allowCapture: boolean;
  /**
   * Ask PayPal before starting a capture, and change nothing if the donor hasn't approved the order (T-134). For a donor who
   * went to PayPal's page and is back without PayPal saying how it ended.
   */
  lookFirst?: boolean;
};

export async function settlePayment(input: SettleInput): Promise<SettleOutcome> {
  const { ledger, workRef, worker } = input;
  const first = await ledger.get(workRef);
  if (!first || !first.payment.orderId || (input.orderId !== undefined && input.orderId !== first.payment.orderId)) return 'not-found';
  if (first.payment.state === 'captured') return 'captured';
  if (first.payment.state === 'failed' || first.payment.state === 'cancelled') return 'closed';

  const lease = await ledger.claim(workRef, worker, CAPTURE_LEASE_MS);
  if (!lease.ok) return lease.reason === 'held' ? 'busy' : 'not-found';
  try {
    const item = await ledger.get(workRef);
    if (!item || !item.payment.orderId) return 'not-found';
    return await settleHeld(item, item.payment.orderId, input);
  } finally {
    await ledger.release(workRef, worker);
  }
}

async function settleHeld(item: WorkItem, orderId: string, input: SettleInput): Promise<SettleOutcome> {
  const { ledger, paypal, workRef, now, allowCapture, lookFirst } = input;
  const expected = { orderId, workRef, amountPence: item.amountPence };
  const record = async (event: WorkflowEvent): Promise<boolean> => {
    try {
      return (await recordEvent(ledger, workRef, event, now())).ok;
    } catch (error) {
      if (error instanceof TransitionError) return false;
      throw error;
    }
  };
  const markUnknown = async () => {
    const current = await ledger.get(workRef);
    if (current?.payment.state === 'capture-pending') await record({ type: 'capture-unknown' });
  };
  /** Applies a verified assessment; returns null when a capture may be (re)made. */
  const apply = async (a: PaymentAssessment, approvedMeans: 'capture' | 'failed' | 'wait'): Promise<SettleOutcome | null> => {
    switch (a.outcome) {
      case 'paid':
        return (await record({ type: 'capture-verified', captureId: a.captureId, amountPence: a.amountPence, currency: a.currency })) ? 'captured' : 'not-verified';
      case 'failed':
        return (await record({ type: 'payment-failed' })) ? 'failed' : 'pending';
      case 'approved':
        if (approvedMeans === 'capture') return null;
        if (approvedMeans === 'failed') return (await record({ type: 'payment-failed' })) ? 'failed' : 'pending';
        await markUnknown();
        return 'pending';
      case 'not-approved':
        await markUnknown();
        return 'not-approved';
      case 'mismatch':
        await markUnknown();
        return 'not-verified';
      case 'pending':
      case 'invalid':
        await markUnknown();
        return 'pending';
    }
  };

  const state = item.payment.state;
  if (state === 'captured') return 'captured';
  if (state === 'failed' || state === 'cancelled') return 'closed';

  if (state === 'capture-pending' || state === 'capture-unknown' || !allowCapture) {
    // Reconcile first: ask PayPal what happened before anything else.
    const order = await paypal.getOrder(orderId);
    if (!order.ok) {
      if (state !== 'order-created') await markUnknown();
      return 'pending';
    }
    const assessment = paypal.assess(order.value, expected);
    if (state === 'order-created') {
      // Webhook on an item whose capture we never started: only a verified payment changes anything.
      return assessment.outcome === 'paid' ? await apply(assessment, 'wait') ?? 'pending' : 'pending';
    }
    const settled = await apply(assessment, allowCapture && state === 'capture-unknown' ? 'capture' : 'wait');
    if (settled !== null) return settled;
  }

  if (lookFirst && state === 'order-created') {
    const order = await paypal.getOrder(orderId);
    // No capture was ever asked for, so an order PayPal no longer has was never paid (as in functions/api/donate/run.ts).
    if (!order.ok) return order.notFound ? 'not-approved' : 'pending';
    // Only an order that matches and is approved goes on to a capture. One already paid is recorded, and anything else takes nothing.
    const settled = await apply(paypal.assess(order.value, expected), 'capture');
    if (settled !== null) return settled;
  }

  // Capture: record the intent first, so a crash or timeout leaves a state that is reconciled, never repeated blindly.
  if (!(await record({ type: 'capture-requested' }))) return 'unavailable';
  const reply = await paypal.captureOrder(workRef, orderId);
  if (reply.ok) return (await apply(paypal.assess(reply.value, expected), 'wait')) ?? 'pending';
  if (reply.failure === 'rejected') {
    // PayPal refused the capture (for example a declined card, or an order not yet approved). Look before deciding.
    const order = await paypal.getOrder(orderId);
    if (!order.ok) {
      await markUnknown();
      return 'pending';
    }
    return (await apply(paypal.assess(order.value, expected), 'failed')) ?? 'pending';
  }
  // Timeout, outage, unreadable answer or a credentials problem: the capture may or may not have happened.
  await markUnknown();
  return reply.failure === 'misconfigured' ? 'unavailable' : 'pending';
}
