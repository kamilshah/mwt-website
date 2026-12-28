// T-104 (#196, REQ-PAY-001): the browser's side of the donation endpoints. It turns each answer into one of a few plain
// outcomes, and keeps the one thing that must survive a refresh: the opaque reference of a payment the donor has
// approved. No donor details, amounts or order ids are stored. Anything but a clear answer about an approved payment
// counts as "checking", never as unpaid, so the donor is never invited to pay twice.
// Nothing here is specific to one charity. Relative imports only.

import type { DonorErrors, DonorValues } from './donor.ts';
import type { BasketLine } from './basket.ts';

export type CheckoutPayload = {
  lines: BasketLine[];
  contribution: boolean;
  donor: DonorValues & { phone: string };
  giftAid: boolean;
  declaration: boolean;
  emailUpdates: boolean;
  noPost: boolean;
};

/** The donation as the server priced it. */
export type OrderTotals = {
  lines: { slug: string; name: string; amountPence: number }[];
  donationPence: number;
  contributionPence: number;
  totalPence: number;
};
export type PlacedOrder = { workRef: string; orderId: string; totals: OrderTotals };

export type OrderResult =
  | { outcome: 'placed'; order: PlacedOrder }
  | { outcome: 'details'; errors: DonorErrors } // the server refused these fields
  | { outcome: 'basket' } // the server refused the basket
  | { outcome: 'verify-again' } // the verification check expired or was used
  | { outcome: 'started'; workRef: string } // this submission's payment has already begun: ask for its outcome
  | { outcome: 'renew' } // this submission can't be used again; nothing was charged
  | { outcome: 'unavailable' }; // nothing was charged; the same submission may be sent again

export type CaptureResult =
  | 'paid'
  | 'declined'
  | 'not-completed' // never approved, or closed: nothing was charged
  | 'not-found'
  | 'checking';

/** A lost connection must not leave the donor waiting for ever. Longer than the server's own PayPal calls. */
export const REQUEST_TIMEOUT_MS = 45_000;

const WORK_REF_RE = /^DW-[0-9a-f]{16}$/;
const isWorkRef = (v: unknown): v is string => typeof v === 'string' && WORK_REF_RE.test(v);
const isPence = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

async function post(url: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> } | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const answer: unknown = await res.json();
    return { status: res.status, body: isRecord(answer) ? answer : {} };
  } catch {
    return null;
  }
}

function readTotals(v: unknown): OrderTotals | null {
  if (!isRecord(v) || !Array.isArray(v.lines) || v.lines.length === 0) return null;
  const { donationPence, contributionPence, totalPence } = v;
  if (!isPence(donationPence) || !isPence(contributionPence) || !isPence(totalPence)) return null;
  const lines: OrderTotals['lines'] = [];
  for (const l of v.lines as unknown[]) {
    if (!isRecord(l) || typeof l.slug !== 'string' || typeof l.name !== 'string' || !isPence(l.amountPence)) return null;
    lines.push({ slug: l.slug, name: l.name, amountPence: l.amountPence });
  }
  return { lines, donationPence, contributionPence, totalPence };
}

/** Sends one submission of the form. Sending the same one again is safe: the server gives back the same order. */
export async function placeOrder(submissionId: string, payload: CheckoutPayload, turnstileToken: string): Promise<OrderResult> {
  const lines = payload.lines.map(({ slug, amountPence }) => ({ slug, amountPence }));
  const answer = await post('/api/donate/order', { ...payload, lines, submissionId, ...(turnstileToken ? { turnstileToken } : {}) });
  if (!answer) return { outcome: 'unavailable' };
  const { status, body } = answer;
  if (status === 200) {
    const totals = readTotals(body.totals);
    if (isWorkRef(body.workRef) && typeof body.orderId === 'string' && body.orderId && totals)
      return { outcome: 'placed', order: { workRef: body.workRef, orderId: body.orderId, totals } };
    return { outcome: 'unavailable' };
  }
  if (status === 422) return body.code === 'donor' && isRecord(body.errors) ? { outcome: 'details', errors: body.errors as DonorErrors } : { outcome: 'basket' };
  if (status === 403 && body.code === 'verification') return { outcome: 'verify-again' };
  if (status === 409) return body.code === 'already-started' && isWorkRef(body.workRef) ? { outcome: 'started', workRef: body.workRef } : { outcome: 'renew' };
  // PayPal refused to make this order, so the server has closed it (502). The next press needs a new one.
  if (status === 502) return { outcome: 'renew' };
  return { outcome: 'unavailable' };
}

/** Completes a payment the donor approved, or finds out what happened to it. Safe to repeat: it never charges twice. */
export async function completePayment(workRef: string): Promise<CaptureResult> {
  const answer = await post('/api/donate/capture', { workRef });
  if (answer?.status === 200 && answer.body.ok === true && answer.body.status === 'captured') return 'paid';
  if (answer?.status === 402) return 'declined';
  if (answer?.status === 409) return 'not-completed';
  if (answer?.status === 404 && answer.body.code === 'not-found') return 'not-found';
  return 'checking';
}

export const APPROVED_KEY = 'donation-approved-v1';
/** After this long the outcome has been settled and recorded without the browser, so the page starts afresh. */
export const APPROVED_FOR_MS = 24 * 60 * 60 * 1000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The reference of an approved payment whose outcome this browser hasn't seen yet. */
export function approvedPayment(store: Store | null, now: number): string | null {
  try {
    const saved: unknown = JSON.parse(store?.getItem(APPROVED_KEY) ?? 'null');
    if (!isRecord(saved) || !isWorkRef(saved.workRef) || typeof saved.at !== 'number') return null;
    return saved.at <= now && now - saved.at < APPROVED_FOR_MS ? saved.workRef : null;
  } catch {
    return null;
  }
}

/** Remembers an approved payment before it is completed. A browser that refuses storage still works until a refresh. */
export function rememberApproved(store: Store | null, workRef: string, now: number): void {
  try {
    store?.setItem(APPROVED_KEY, JSON.stringify({ workRef, at: now }));
  } catch {
    // Nothing to do: the page still holds the reference.
  }
}

export function forgetApproved(store: Store | null): void {
  try {
    store?.removeItem(APPROVED_KEY);
  } catch {
    // Nothing to do.
  }
}
