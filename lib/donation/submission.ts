// T-087 (#161): one submission of the checkout form is one work item and one PayPal order, however often it arrives.
// The page makes a random submission id for each attempt to donate and keeps it for a retry. The references are a
// one-way hash of that id and the basket as the SERVER priced it, so:
// - a double click, or a retry after a lost answer, finds the same work item and the same PayPal order;
// - a changed basket is a different donation and never gets the earlier basket's order.
// The id is random, holds nothing about the donor, and isn't stored or logged. Relative imports only.

import type { PricedOrder } from './pricing.ts';
import type { DetailsRef } from './temporaryStore.ts';
import { newWorkRef } from './workflow.ts';

const sha256Hex = async (text: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');

const SUBMISSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The form crypto.randomUUID() makes. */
export function isSubmissionId(value: unknown): value is string {
  return typeof value === 'string' && SUBMISSION_RE.test(value);
}

/** The two opaque references for one submission: its work item, and its stored donor details (temporaryStore.ts). */
export async function submissionRefs(submissionId: string, order: PricedOrder): Promise<DetailsRef> {
  const basket = order.lines.map((l) => [l.slug, l.amountPence]).sort(([a], [b]) => (a < b ? -1 : 1));
  const text = JSON.stringify(['donation-submission', submissionId, basket, order.contributionPence, order.currency]);
  const hex = await sha256Hex(text);
  return { workRef: newWorkRef(() => hex.slice(0, 16)), payloadRef: `DP-${hex.slice(16, 32)}` };
}

/** The reference of the Gift Aid declaration made with this checkout (T-110). The same checkout always gets the same one. */
export async function declarationRef(workRef: string): Promise<string> {
  return `GA-${(await sha256Hex(JSON.stringify(['checkout-declaration', workRef]))).slice(0, 8)}`;
}
