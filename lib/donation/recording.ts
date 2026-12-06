// T-088 (#162, T-053): records a donation in the charity's own donations Sheet (integrations/google-sheet/Donations.gs)
// through signed calls, and manages the temporary donor payload there. The Sheet is the permanent record; this
// module never stores personal data anywhere else and never logs.
//
// - record(item, details) accepts only a work item whose payment the server has verified as captured (never a
//   client's claim). It writes one row per fund line; the script makes it idempotent by capture and line number.
// - lookupRecord(item) says what is already recorded, so a write that timed out is looked up before any retry.
// - recordUnsuccessful(item, details) records a failed or abandoned payment (name, email and phone, no address).
// Outcomes use the workflow's types: done with a reference, failed with a category, or uncertain.
// Relative imports only, so Node can run it in tests and Cloudflare can run it in a function.

import {
  type DonationScriptCall,
  type DonationScriptEnv,
  type DonationScriptFetch,
  type DonationScriptOptions,
  DonationScriptError,
  donationScriptCaller,
} from './appsScriptLedger.ts';
import type { FailureCategory, WorkItem } from './workflow.ts';

/** One fund line of the basket, as the server priced it (fund identity from content/funds.json). */
export type DonationLine = { slug: string; name: string; code: string | null; amountPence: number };

/** What the server knows about the payment, besides the work item. */
export type DonationDetails = {
  /** When PayPal completed the capture (or when the payment failed or was abandoned), ms since epoch. */
  paymentDate: number;
  lines: DonationLine[];
  /** The donor's optional processing-fee contribution, in pence (part of the amount charged). */
  contributionPence: number;
  /** Gift Aid association only: the declaration itself lives in the Gift Aid Sheet. */
  giftAid: { claimed: boolean; reference: string | null };
};

/** The temporary donor payload held in the charity's Workspace until the workflow is settled. */
export type DonorPayload = {
  title: string;
  firstName: string;
  surname: string;
  email: string;
  /** Empty when not supplied. */
  phone: string;
  houseNameOrNumber: string;
  street: string;
  town: string;
  /** Empty for an overseas address without one. */
  postcode: string;
  country: string;
  /** Checkout: "Send me updates … by email" (opt-in). */
  emailUpdates: boolean;
  /** Checkout: no post about the charity's work (opt-out). */
  noPost: boolean;
};

export type RecordOutcome = { outcome: 'done'; ref: string } | { outcome: 'failed'; failure: FailureCategory } | { outcome: 'uncertain' };
export type LookupOutcome =
  | { outcome: 'done'; ref: string }
  | { outcome: 'not-recorded'; partial: boolean }
  | { outcome: 'failed'; failure: FailureCategory }
  | { outcome: 'uncertain' };

/** A new opaque payload reference, e.g. DP-1a2b3c4d5e6f7a8b. */
export function newPayloadRef(): string {
  return `DP-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const failed = (failure: FailureCategory): { outcome: 'failed'; failure: FailureCategory } => ({ outcome: 'failed', failure });

/** Maps a thrown call failure to the workflow's outcome: uncertain when the call may have taken effect. */
function fromError(err: unknown): { outcome: 'failed'; failure: FailureCategory } | { outcome: 'uncertain' } {
  if (err instanceof DonationScriptError) return err.uncertain ? { outcome: 'uncertain' } : failed(err.failure);
  return { outcome: 'uncertain' };
}

function linesAddUp(item: WorkItem, details: DonationDetails): boolean {
  const total = details.lines.reduce((sum, l) => sum + l.amountPence, details.contributionPence);
  return details.lines.length > 0 && total === item.amountPence;
}

export class DonationRecorder {
  private readonly call: DonationScriptCall;

  constructor(call: DonationScriptCall) {
    this.call = call;
  }

  /** Stores the temporary payload once. 'exists' (already held) is success too; 'removed' and 'conflict' are refusals. */
  async putPayload(item: WorkItem, payload: DonorPayload): Promise<{ ok: true } | { ok: false; reason: 'removed' | 'conflict' | 'invalid' }> {
    if (!item.payloadRef) return { ok: false, reason: 'invalid' };
    const r = await this.call({
      op: 'payload.put',
      payloadRef: item.payloadRef,
      workRef: item.workRef,
      payload: {
        title: payload.title,
        firstName: payload.firstName,
        surname: payload.surname,
        email: payload.email,
        phone: payload.phone,
        houseNameOrNumber: payload.houseNameOrNumber,
        street: payload.street,
        town: payload.town,
        postcode: payload.postcode,
        country: payload.country,
        emailUpdates: payload.emailUpdates,
        noPost: payload.noPost,
      },
    });
    if (isObject(r) && (r.stored === true || r.reason === 'exists')) return { ok: true };
    if (isObject(r) && (r.reason === 'removed' || r.reason === 'conflict')) return { ok: false, reason: r.reason };
    throw new DonationScriptError('invalid-response', true);
  }

  /** The held payload (for the receipt), or null when missing or already removed. */
  async getPayload(item: WorkItem): Promise<DonorPayload | null> {
    if (!item.payloadRef) return null;
    const r = await this.call({ op: 'payload.get', payloadRef: item.payloadRef });
    if (isObject(r) && r.payload === null) return null;
    if (isObject(r) && isObject(r.payload)) return r.payload as DonorPayload;
    throw new DonationScriptError('invalid-response', true);
  }

  /** Blanks the payload's personal cell; the row and the permanent Donations rows are kept. */
  async removePayload(item: WorkItem): Promise<boolean> {
    if (!item.payloadRef) return false;
    const r = await this.call({ op: 'payload.remove', payloadRef: item.payloadRef });
    if (isObject(r) && typeof r.removed === 'boolean') return r.removed;
    throw new DonationScriptError('invalid-response', true);
  }

  /** Records a verified capture: one row per fund line. Refuses (without a call) anything not captured. */
  async record(item: WorkItem, details: DonationDetails): Promise<RecordOutcome> {
    if (item.payment.state !== 'captured' || !item.payment.captureId || !item.payloadRef) return failed('rejected');
    return this.write(item, details, 'completed', item.payment.captureId);
  }

  /** Records a failed or abandoned payment (no address is stored). Refuses a payment that is not failed or cancelled. */
  async recordUnsuccessful(item: WorkItem, details: DonationDetails): Promise<RecordOutcome> {
    const outcome = item.payment.state === 'failed' ? 'failed' : item.payment.state === 'cancelled' ? 'abandoned' : null;
    if (!outcome || !item.payloadRef) return failed('rejected');
    return this.write(item, details, outcome, null);
  }

  /** What is recorded for this item's capture: look this up before repeating a write that timed out. */
  async lookupRecord(item: WorkItem): Promise<LookupOutcome> {
    const outcome = item.payment.state === 'captured' ? 'completed' : item.payment.state === 'failed' ? 'failed' : item.payment.state === 'cancelled' ? 'abandoned' : null;
    const captureId = outcome === 'completed' ? item.payment.captureId : null;
    if (!outcome || (outcome === 'completed' && !captureId)) return failed('rejected');
    try {
      const r = await this.call({ op: 'donation.lookup', workRef: item.workRef, outcome, captureId });
      if (!isObject(r)) return failed('invalid-response');
      if (r.state === 'complete') return { outcome: 'done', ref: item.workRef };
      if (r.state === 'none' || r.state === 'partial') return { outcome: 'not-recorded', partial: r.state === 'partial' };
      if (r.state === 'conflict') return failed('rejected');
      return failed('invalid-response');
    } catch (err) {
      return fromError(err);
    }
  }

  private async write(item: WorkItem, details: DonationDetails, outcome: 'completed' | 'failed' | 'abandoned', captureId: string | null): Promise<RecordOutcome> {
    if (!linesAddUp(item, details)) return failed('rejected');
    try {
      // Key order is fixed; the script re-serialises the record to check the signature.
      const r = await this.call({
        op: 'donation.record',
        workRef: item.workRef,
        payloadRef: item.payloadRef,
        outcome,
        captureId,
        orderId: item.payment.orderId,
        paymentDate: details.paymentDate,
        amountPence: item.amountPence,
        contributionPence: details.contributionPence,
        lines: details.lines.map((l) => ({ slug: l.slug, name: l.name, code: l.code, amountPence: l.amountPence })),
        giftAid: { claimed: details.giftAid.claimed, reference: details.giftAid.reference },
      });
      if (isObject(r) && r.ok === true) return { outcome: 'done', ref: item.workRef };
      if (isObject(r) && r.ok === false && (r.reason === 'conflict' || r.reason === 'payload-missing')) return failed('rejected');
      return { outcome: 'uncertain' }; // an unexpected answer after a possible write: look up first
    } catch (err) {
      return fromError(err);
    }
  }
}

export type RecorderSetup = { status: 'on'; recorder: DonationRecorder } | { status: 'off' };

/** The recorder for the donations Sheet (the same web app and secret as the ledger), or off when not configured. */
export function donationRecorder(env: DonationScriptEnv, fetchImpl: DonationScriptFetch, options: DonationScriptOptions = {}): RecorderSetup {
  const call = donationScriptCaller(env, fetchImpl, options);
  return call ? { status: 'on', recorder: new DonationRecorder(call) } : { status: 'off' };
}
