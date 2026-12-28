// T-087 (#161): decides, from PayPal's own server-side answer, whether a work item's payment is verified.
// Used on the capture response (Prefer: return=representation returns the whole order) and on GET order when an
// uncertain outcome is reconciled. The browser's word is never part of this.
//
// "paid" only when ALL of these hold:
// - the order id is the one stored on the work item;
// - the order status is COMPLETED, with exactly one purchase unit and exactly one capture;
// - that capture's status is COMPLETED;
// - its amount is the server-calculated total, in GBP (compared in integer pence);
// - its id has the form the workflow stores (isCaptureId), so a paid result can always be recorded;
// - its custom_id (and the purchase unit's, when present) is the work reference.
// Anything else is not paid. Relative imports only.

import { valueToPence } from '../donation/pricing.ts';
import { isCaptureId } from '../donation/workflow.ts';

export type CaptureAssessment =
  | { outcome: 'paid'; captureId: string; amountPence: number; currency: 'GBP'; paypalFeePence: number | null }
  /** A capture exists but PayPal is still processing it (for example an eCheck or a review): not paid yet. */
  | { outcome: 'pending' }
  /** PayPal declined or failed the capture, or the order was voided: terminal, nothing was taken. */
  | { outcome: 'failed' }
  /** Approved by the donor but not captured: a capture may be made (with the same PayPal-Request-Id). */
  | { outcome: 'approved' }
  /** The donor has not approved the order (yet). */
  | { outcome: 'not-approved' }
  /** PayPal's answer disagrees with the work item (order, amount, currency, reference, several captures). Needs a person. */
  | { outcome: 'mismatch' }
  /** Not a shape we recognise. Treat as unknown. */
  | { outcome: 'invalid' };

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export function assessCapture(order: unknown, expected: { orderId: string; workRef: string; amountPence: number }): CaptureAssessment {
  const o = rec(order);
  if (!o || typeof o.id !== 'string' || typeof o.status !== 'string') return { outcome: 'invalid' };
  if (o.id !== expected.orderId) return { outcome: 'mismatch' };
  const units = o.purchase_units;
  if (!Array.isArray(units) || units.length === 0) {
    // GET order always returns the purchase unit; without it we cannot check anything.
    return { outcome: 'invalid' };
  }
  if (units.length !== 1) return { outcome: 'mismatch' };
  const unit = rec(units[0]);
  if (!unit) return { outcome: 'invalid' };
  if (unit.custom_id !== undefined && unit.custom_id !== expected.workRef) return { outcome: 'mismatch' };

  const payments = rec(unit.payments);
  const captures = payments?.captures;
  if (captures === undefined || (Array.isArray(captures) && captures.length === 0)) {
    if (o.status === 'APPROVED') return { outcome: 'approved' };
    if (o.status === 'CREATED' || o.status === 'SAVED' || o.status === 'PAYER_ACTION_REQUIRED') return { outcome: 'not-approved' };
    if (o.status === 'VOIDED') return { outcome: 'failed' };
    return { outcome: 'invalid' };
  }
  if (!Array.isArray(captures)) return { outcome: 'invalid' };
  if (captures.length !== 1) return { outcome: 'mismatch' };
  const capture = rec(captures[0]);
  if (!capture || typeof capture.id !== 'string' || !capture.id || typeof capture.status !== 'string') return { outcome: 'invalid' };

  const customId = capture.custom_id ?? unit.custom_id;
  if (customId !== expected.workRef) return { outcome: 'mismatch' };
  const amount = rec(capture.amount);
  const pence = valueToPence(amount?.value);
  if (amount?.currency_code !== 'GBP' || pence !== expected.amountPence) return { outcome: 'mismatch' };

  if (capture.status === 'PENDING') return { outcome: 'pending' };
  if (capture.status === 'DECLINED' || capture.status === 'FAILED') return { outcome: 'failed' };
  if (capture.status !== 'COMPLETED' || o.status !== 'COMPLETED') return { outcome: 'mismatch' };

  // A completed capture whose id the workflow would refuse can't be recorded: a person must look, never "paid".
  if (!isCaptureId(capture.id)) return { outcome: 'mismatch' };

  // The actual PayPal charge, kept separately from the donor's contribution (#161, 6 Dec 2026). Not stored by
  // the workflow: recording (#162) reads it with the capture.
  const fee = rec(rec(capture.seller_receivable_breakdown)?.paypal_fee);
  const feePence = fee && fee.currency_code === 'GBP' ? valueToPence(fee.value) : null;
  return { outcome: 'paid', captureId: capture.id, amountPence: pence, currency: 'GBP', paypalFeePence: feePence };
}
