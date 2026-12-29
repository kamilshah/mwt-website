// T-097 (#189): what a checkout stores in the encrypted temporary store (temporaryStore.ts) before PayPal is called,
// and the source the recorder reads it back from (recording.ts DetailsSource). Two parts:
// - donor: the donor's details and the two contact preferences, checked by the same rules as the form (donor.ts);
// - order: the donation as the server priced it, with the Gift Aid choice and the wording version the donor saw.
// Later steps read this, never the browser and never today's prices. Nothing here logs, and errors name fields only.
// Relative imports only, so Node can run it in tests and Cloudflare can run it in a function.

import { type DonorErrors, normaliseDonor, normalisePhone, phoneError, validateDonor } from './donor.ts';
import { type PricedLine, type PricedOrder, validDailyRate } from './pricing.ts';
import type { DetailsSource, DonorDetails } from './recording.ts';
import { isSubmissionId } from './submission.ts';
import type { DetailsRef, TemporaryStore } from './temporaryStore.ts';
import type { WorkItem, WorkflowEvent } from './workflow.ts';

/** Includes the daily rate and days used, so later steps never work them out from today's rate (T-111, #180). */
export type StoredLine = PricedLine;

export type CheckoutDetails = {
  v: 1;
  donor: DonorDetails;
  order: {
    lines: StoredLine[];
    /** The donor's optional contribution to costs, part of the amount charged. */
    contributionPence: number;
    /** The version of the declaration the donor agreed to, and its own reference (T-110). Both null without Gift Aid. */
    giftAid: { claimed: true; wording: string; reference: string } | { claimed: false; wording: null; reference: null };
  };
};

const DONOR_TEXT = ['title', 'firstName', 'surname', 'email', 'phone', 'houseNameOrNumber', 'street', 'town', 'postcode', 'country'] as const;
const CHOICES = ['giftAid', 'declaration', 'emailUpdates', 'noPost'] as const;
/** The request fields this module reads; the endpoint refuses any others. */
export const CHECKOUT_FIELDS = ['submissionId', 'donor', ...CHOICES] as const;

// Control characters and lone surrogates: never typed on purpose, and the charity's Sheet refuses or damages them.
const UNSAFE_RE = /[\p{Cc}\p{Cs}]/u;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasExactly = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const isPence = (v: unknown, min: number): v is number => Number.isSafeInteger(v) && (v as number) >= min;

export type CheckoutInput = { submissionId: string; donor: DonorDetails; giftAid: boolean };
export type CheckoutInputResult =
  | { ok: true; input: CheckoutInput }
  | { ok: false; reason: 'bad-shape' }
  /** Fixed messages by field name. They never repeat what the donor typed. */
  | { ok: false; reason: 'invalid'; errors: DonorErrors };

/** Checks the donor's part of an untrusted checkout request, with the form's own rules. */
export function readCheckoutInput(body: Record<string, unknown>): CheckoutInputResult {
  const { submissionId, donor } = body;
  if (!isSubmissionId(submissionId) || !isRecord(donor)) return { ok: false, reason: 'bad-shape' };
  if (CHOICES.some((k) => typeof body[k] !== 'boolean')) return { ok: false, reason: 'bad-shape' };
  if (!hasExactly(donor, DONOR_TEXT) || DONOR_TEXT.some((k) => typeof donor[k] !== 'string')) return { ok: false, reason: 'bad-shape' };

  const typed = donor as Record<(typeof DONOR_TEXT)[number], string>;
  const giftAid = body.giftAid === true;
  const values = normaliseDonor(typed);
  const phone = normalisePhone(typed.phone);
  const errors: DonorErrors = validateDonor(values, { giftAid, declared: body.declaration === true });
  const badPhone = phoneError(phone);
  if (badPhone) errors.phone = badPhone;
  const clean = { ...values, phone };
  for (const k of DONOR_TEXT) if (UNSAFE_RE.test(clean[k])) errors[k] ??= 'Remove any unusual characters and try again.';
  if (Object.keys(errors).length > 0) return { ok: false, reason: 'invalid', errors };

  return {
    ok: true,
    input: {
      submissionId,
      giftAid,
      donor: {
        title: clean.title,
        firstName: clean.firstName,
        surname: clean.surname,
        email: clean.email,
        phone: clean.phone,
        houseNameOrNumber: clean.houseNameOrNumber,
        street: clean.street,
        town: clean.town,
        postcode: clean.postcode,
        country: clean.country,
        emailUpdates: body.emailUpdates === true,
        noPost: body.noPost === true,
      },
    },
  };
}

/** What to store: the checked donor and the server's own prices. `declaration` is used only if the donor chose Gift Aid. */
export function checkoutDetails(input: CheckoutInput, order: PricedOrder, declaration: { wording: string; reference: string }): CheckoutDetails {
  return {
    v: 1,
    donor: input.donor,
    order: {
      lines: order.lines.map((l) => ({ ...l })),
      contributionPence: order.contributionPence,
      giftAid: input.giftAid ? { claimed: true, ...declaration } : { claimed: false, wording: null, reference: null },
    },
  };
}

/** The store's own check of decrypted contents: exactly the shape above, or null. */
export function parseCheckoutDetails(value: unknown): CheckoutDetails | null {
  if (!isRecord(value) || !hasExactly(value, ['v', 'donor', 'order']) || value.v !== 1) return null;
  const { donor, order } = value;
  if (!isRecord(donor) || !hasExactly(donor, [...DONOR_TEXT, 'emailUpdates', 'noPost'])) return null;
  if (DONOR_TEXT.some((k) => typeof donor[k] !== 'string') || typeof donor.emailUpdates !== 'boolean' || typeof donor.noPost !== 'boolean') return null;
  if (!isRecord(order) || !hasExactly(order, ['lines', 'contributionPence', 'giftAid'])) return null;
  const { lines, giftAid } = order;
  if (!Array.isArray(lines) || lines.length === 0 || !isPence(order.contributionPence, 0)) return null;
  for (const l of lines) {
    if (!isRecord(l) || !hasExactly(l, ['slug', 'name', 'code', 'amountPence', 'dailyRatePence', 'days']) || !isPence(l.amountPence, 1)) return null;
    if (typeof l.slug !== 'string' || typeof l.name !== 'string' || typeof l.code !== 'string') return null;
    if (!validDailyRate(l as StoredLine)) return null;
  }
  if (!isRecord(giftAid) || !hasExactly(giftAid, ['claimed', 'wording', 'reference'])) return null;
  const none = giftAid.claimed === false && giftAid.wording === null && giftAid.reference === null;
  const made = giftAid.claimed === true && typeof giftAid.wording === 'string' && typeof giftAid.reference === 'string' && /^GA-[0-9a-f]{8}$/.test(giftAid.reference);
  if (!none && !made) return null;
  return value as CheckoutDetails;
}

/**
 * Makes sure the details are held before anything can be charged.
 * - held: these exact details are stored (now, or by an earlier copy of the same submission);
 * - different: this submission already stored other details, or its details have been removed;
 * - unavailable: it can't be confirmed, so nothing may be charged.
 */
export async function holdDetails(store: TemporaryStore<CheckoutDetails>, ref: DetailsRef, details: CheckoutDetails, now: number): Promise<'held' | 'different' | 'unavailable'> {
  const saved = await store.save(ref, details, now);
  if (saved.status === 'saved') return 'held';
  if (saved.status === 'refused') return saved.reason === 'removed' ? 'different' : 'unavailable';
  const stored = await store.read(ref); // already there, or the save's answer was lost
  if (stored.status === 'found') return sameDetails(byFund(stored.contents), byFund(details)) ? 'held' : 'different';
  return stored.status === 'removed' ? 'different' : 'unavailable';
}

/** The references ignore the order of the basket's lines, so the comparison does too. */
function byFund(d: CheckoutDetails): CheckoutDetails {
  return { ...d, order: { ...d.order, lines: d.order.lines.toSorted((a, b) => (a.slug < b.slug ? -1 : 1)) } };
}

/** Compares by value, whatever order the keys were stored in. */
function sameDetails(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameDetails(v, b[i]));
  if (isRecord(a) && isRecord(b)) return hasExactly(b, Object.keys(a)) && Object.keys(a).every((k) => sameDetails(a[k], b[k]));
  return a === b;
}

const OUTCOME_EVENTS: readonly WorkflowEvent['type'][] = ['capture-verified', 'payment-failed', 'payment-cancelled'];

/** When the payment's outcome was verified, from the work item's own audit. A retry gives the same date. */
function outcomeAt(item: WorkItem): number | null {
  return item.audit.findLast((e) => OUTCOME_EVENTS.includes(e.event))?.at ?? null;
}

/**
 * The recorder's details source. Null when nothing is stored or the payment has no outcome yet; throws when the store
 * can't answer, so the recorder tries again later instead of giving up. A Gift Aid declaration is given to the recorder
 * to save first (T-110); it was made when the checkout started.
 */
export function storedDetailsSource(store: Pick<TemporaryStore<CheckoutDetails>, 'read'>): DetailsSource {
  return async (item) => {
    const paymentDate = outcomeAt(item);
    if (!item.payloadRef || paymentDate === null) return null;
    const stored = await store.read({ workRef: item.workRef, payloadRef: item.payloadRef });
    if (stored.status === 'failed') throw new Error(`stored details ${stored.reason}`);
    if (stored.status !== 'found') return null;
    const { donor, order } = stored.contents;
    const { claimed, wording, reference } = order.giftAid;
    const giftAid = claimed ? { claimed, reference: null, declaration: { reference, wording, declaredAt: item.createdAt } } : { claimed, reference: null };
    return { donor, paymentDate, lines: order.lines, contributionPence: order.contributionPence, giftAid };
  };
}
