// T-098 (#190): the processor's step for an order whose creation timed out. It sends the same create request again, with
// the same PayPal-Request-Id (from the work reference), so PayPal answers with the first order instead of making another.
// The request is rebuilt from the order stored at checkout, never from the browser or today's prices. The caller decides
// when it is too late to send (orderMaySend in workflow.ts). Nothing here can take money, and nothing is logged.
// Relative imports only.

import type { CheckoutDetails } from './checkoutDetails.ts';
import type { OrderOutcome, ProcessorSteps } from './processor.ts';
import type { TemporaryStore } from './temporaryStore.ts';
import type { PaymentProvider } from './paymentProvider.ts';

export function resendOrderStep(options: {
  paypal: Pick<PaymentProvider, 'createOrder'>;
  store: Pick<TemporaryStore<CheckoutDetails>, 'read'>;
  /** The online payment switch. While it is off no order may be created, so nothing is sent. */
  onlinePayment: boolean;
  siteOrigin: string;
}): ProcessorSteps['resendOrder'] {
  const unknown: OrderOutcome = { status: 'unknown' };
  return async (item) => {
    if (options.onlinePayment !== true || !item.payloadRef) return unknown;
    const stored = await options.store.read({ workRef: item.workRef, payloadRef: item.payloadRef });
    if (stored.status !== 'found') return unknown;
    const { lines, contributionPence } = stored.contents.order;
    const totalPence = lines.reduce((sum, l) => sum + l.amountPence, contributionPence);
    if (totalPence !== item.amountPence) return unknown; // not the same request: never send it
    const reply = await options.paypal.createOrder(item.workRef, { currency: item.currency, lines, contributionPence, totalPence }, options.siteOrigin);
    if (reply.ok) return { status: 'created', orderId: reply.value.orderId };
    return reply.failure === 'rejected' ? { status: 'rejected' } : unknown;
  };
}
