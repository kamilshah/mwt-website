// T-087 (#161): one submission of the checkout form is one work item and one PayPal order, however often it arrives.
// The page makes a random submission id for each attempt to donate and keeps it for a retry. The work reference is a
// one-way hash of that id and the basket as the SERVER priced it, so:
// - a double click, or a retry after a lost answer, finds the same work item and the same PayPal order;
// - a changed basket is a different donation and never gets the earlier basket's order.
// The id is random, holds nothing about the donor, and isn't stored or logged. Relative imports only.

import type { PricedOrder } from './pricing.ts';
import { newWorkRef } from './workflow.ts';

const SUBMISSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The form crypto.randomUUID() makes. */
export function isSubmissionId(value: unknown): value is string {
  return typeof value === 'string' && SUBMISSION_RE.test(value);
}

export async function submissionWorkRef(submissionId: string, order: PricedOrder): Promise<string> {
  const basket = order.lines.map((l) => [l.slug, l.amountPence]).sort(([a], [b]) => (a < b ? -1 : 1));
  const text = JSON.stringify(['donation-submission', submissionId, basket, order.contributionPence, order.currency]);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return newWorkRef(() => Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join(''));
}
