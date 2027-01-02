// T-108 (#200): what the donation workflow needs from a payment provider. PayPal is the first (lib/paypal/client.ts);
// another provider, or another project's own, only has to do the same. Types only: nothing here is specific to one
// provider or one charity. The proposal is in docs/DONATION-WORKFLOW.md, "Moving the donation code to another project".
//
// Every method must be safe to repeat with the same work reference: the provider returns the first result again and
// never makes a second order or a second charge. None of them throws: a problem is a failure category.

import type { PricedOrder } from './pricing.ts';
import type { FailureCategory } from './workflow.ts';

/** `notFound`: only from getOrder, when the provider itself answered that it has no such order. */
export type ProviderResult<T> = { ok: true; value: T } | { ok: false; failure: FailureCategory; notFound?: true };

/** The parts of a priced order that the provider is sent. Never the donor's details. */
export type OrderToCreate = Pick<PricedOrder, 'currency' | 'lines' | 'contributionPence' | 'totalPence'>;

/** What the server knows about the payment, to compare the provider's answer with. */
export type ExpectedPayment = { orderId: string; workRef: string; amountPence: number };

/** What the provider's own answer says about a payment. Only `paid` means the money was taken. */
export type PaymentAssessment =
  /** Verified against every part of ExpectedPayment. The workflow accepts ids that pass isOrderId and isCaptureId. */
  | { outcome: 'paid'; captureId: string; amountPence: number; currency: 'GBP' }
  /** Taken, but the provider is still processing it: not paid yet. */
  | { outcome: 'pending' }
  /** Declined, failed or closed for good: nothing was taken. */
  | { outcome: 'failed' }
  /** Approved by the donor and not captured: a capture may be made. */
  | { outcome: 'approved' }
  /** The donor has not approved it (yet). */
  | { outcome: 'not-approved' }
  /** The answer disagrees with what the server expects. Needs a person. */
  | { outcome: 'mismatch' }
  /** Not a shape we recognise. Treat as unknown. */
  | { outcome: 'invalid' };

export interface PaymentProvider {
  /** `siteOrigin`: the site the donor comes back to after the provider's own page. */
  createOrder(workRef: string, order: OrderToCreate, siteOrigin: string): Promise<ProviderResult<{ orderId: string }>>;
  /** Read only. The answer goes to `assess`. */
  getOrder(orderId: string): Promise<ProviderResult<unknown>>;
  /** Takes the approved payment. The answer goes to `assess`. */
  captureOrder(workRef: string, orderId: string): Promise<ProviderResult<unknown>>;
  /** Decides from the provider's answer alone, never from the browser's word. */
  assess(answer: unknown, expected: ExpectedPayment): PaymentAssessment;
}
