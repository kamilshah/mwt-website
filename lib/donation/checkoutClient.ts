// T-104 (#196, REQ-PAY-001): the browser's side of the donation endpoints. It turns each answer into one of a few plain
// outcomes, and keeps the two things that must survive a refresh: the order the donor hasn't paid yet, and the opaque
// reference of a payment the donor has approved. Nothing about the donor is stored. Anything but a clear answer about an approved payment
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
/** `approveUrl`: PayPal's page for this order. */
export type PlacedOrder = { workRef: string; orderId: string; approveUrl: string; totals: OrderTotals };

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
  | 'not-approved' // the donor hasn't approved it: nothing was charged
  | 'not-completed' // closed: nothing was charged
  | 'not-found'
  | 'checking';

/** A lost connection must not leave the donor waiting for ever. Longer than the server's own PayPal calls. */
export const REQUEST_TIMEOUT_MS = 45_000;

const WORK_REF_RE = /^DW-[0-9a-f]{16}$/;
const isWorkRef = (v: unknown): v is string => typeof v === 'string' && WORK_REF_RE.test(v);
// cspell:ignore checkoutnow
/** The donor is only ever sent to PayPal, whatever an answer or this browser's storage says. */
const APPROVE_URL_RE = /^https:\/\/www\.(sandbox\.)?paypal\.com\/checkoutnow\?token=[A-Z0-9-]{1,64}$/i;
const isApproveUrl = (v: unknown): v is string => typeof v === 'string' && APPROVE_URL_RE.test(v);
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
    if (isWorkRef(body.workRef) && typeof body.orderId === 'string' && body.orderId && isApproveUrl(body.approveUrl) && totals)
      return { outcome: 'placed', order: { workRef: body.workRef, orderId: body.orderId, approveUrl: body.approveUrl, totals } };
    return { outcome: 'unavailable' };
  }
  if (status === 422) return body.code === 'donor' && isRecord(body.errors) ? { outcome: 'details', errors: body.errors as DonorErrors } : { outcome: 'basket' };
  if (status === 403 && body.code === 'verification') return { outcome: 'verify-again' };
  if (status === 409) return body.code === 'already-started' && isWorkRef(body.workRef) ? { outcome: 'started', workRef: body.workRef } : { outcome: 'renew' };
  // PayPal refused to make this order, so the server has closed it (502). The next press needs a new one.
  if (status === 502) return { outcome: 'renew' };
  return { outcome: 'unavailable' };
}

/**
 * Completes a payment the donor approved, or finds out what happened to it. Safe to repeat: it never charges twice.
 * `lookFirst`: the donor may not have approved it, and then the order stays as it was.
 */
export async function completePayment(workRef: string, lookFirst = false): Promise<CaptureResult> {
  const answer = await post('/api/donate/capture', { workRef, ...(lookFirst && { lookFirst }) });
  if (answer?.status === 200 && answer.body.ok === true && answer.body.status === 'captured') return 'paid';
  if (answer?.status === 402) return 'declined';
  if (answer?.status === 409) return answer.body.code === 'not-approved' ? 'not-approved' : 'not-completed';
  if (answer?.status === 404 && answer.body.code === 'not-found') return 'not-found';
  return 'checking';
}

export const APPROVED_KEY = 'donation-approved-v1';
/** After this long the outcome has been settled and recorded without the browser, so the page starts afresh. */
export const APPROVED_FOR_MS = 24 * 60 * 60 * 1000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const OPEN_ORDER_KEY = 'donation-open-order-v1';
/** PayPal gives a donor 6 hours to open an order (docs/DONATION-WORKFLOW.md). After that a new one is needed. */
export const OPEN_ORDER_FOR_MS = 6 * 60 * 60 * 1000;

/**
 * The submission this browser has sent and nobody has paid yet, so that a refresh, the back button or a second tab
 * goes on with it instead of making another order. Saved before the request is sent, and again with the server's order.
 */
export type OpenOrder = {
  submissionId: string;
  at: number;
  lines: BasketLine[];
  order: PlacedOrder | null;
  /** The donor went to PayPal's page with it and hasn't come back: it may have been paid (T-134). */
  left?: true;
};

const SUBMISSION_ID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ORDER_ID_RE = /^[A-Z0-9-]{1,64}$/i;

export function openOrder(store: Store | null, now: number): OpenOrder | null {
  try {
    const saved: unknown = JSON.parse(store?.getItem(OPEN_ORDER_KEY) ?? 'null');
    if (!isRecord(saved) || typeof saved.submissionId !== 'string' || !SUBMISSION_ID_RE.test(saved.submissionId)) return null;
    if (typeof saved.at !== 'number' || saved.at > now || now - saved.at >= OPEN_ORDER_FOR_MS || !Array.isArray(saved.lines)) return null;
    const lines: BasketLine[] = [];
    for (const l of saved.lines as unknown[]) {
      if (!isRecord(l) || typeof l.slug !== 'string' || !isPence(l.amountPence)) return null;
      lines.push({ slug: l.slug, amountPence: l.amountPence });
    }
    const o = isRecord(saved.order) ? saved.order : {};
    const totals = readTotals(o.totals);
    const order = isWorkRef(o.workRef) && typeof o.orderId === 'string' && ORDER_ID_RE.test(o.orderId) && isApproveUrl(o.approveUrl) && totals ? { workRef: o.workRef, orderId: o.orderId, approveUrl: o.approveUrl, totals } : null;
    return { submissionId: saved.submissionId, at: saved.at, lines, order, ...(order && saved.left === true && { left: true as const }) };
  } catch {
    return null;
  }
}

/** Saves it and reads it back. False: this browser didn't keep it, so the donor must not be sent to PayPal. */
export function rememberOpenOrder(store: Store | null, open: OpenOrder): boolean {
  const lines = open.lines.map(({ slug, amountPence }) => ({ slug, amountPence }));
  const text = JSON.stringify({ ...open, lines });
  try {
    store?.setItem(OPEN_ORDER_KEY, text);
    return store?.getItem(OPEN_ORDER_KEY) === text;
  } catch {
    return false;
  }
}

export function forgetOpenOrder(store: Store | null): void {
  try {
    store?.removeItem(OPEN_ORDER_KEY);
  } catch {
    // Nothing to do.
  }
}

/**
 * Notes that the donor is leaving for PayPal's page with this order, or is back without having paid.
 * `refused`: the browser didn't keep the note. `gone`: this is no longer the order it remembers (settled, replaced or too old).
 */
export function markLeft(store: Store | null, workRef: string, left: boolean, now: number): 'noted' | 'refused' | 'gone' {
  try {
    if (!store) return 'refused';
    store.getItem(OPEN_ORDER_KEY);
  } catch {
    return 'refused';
  }
  const open = openOrder(store, now);
  if (!open?.order || open.order.workRef !== workRef) return 'gone';
  const noted = rememberOpenOrder(store, { submissionId: open.submissionId, at: open.at, lines: open.lines, order: open.order, ...(left && { left: true as const }) });
  return noted ? 'noted' : 'refused';
}

/** The same funds and amounts, in any order. */
export function sameBasket(a: BasketLine[], b: BasketLine[]): boolean {
  const text = (lines: BasketLine[]) => JSON.stringify(lines.map((l) => `${l.slug}:${l.amountPence}`).sort());
  return text(a) === text(b);
}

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
