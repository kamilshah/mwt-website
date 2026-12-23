// T-088 (#162, T-053): records a donation in the charity's own donations Sheet (integrations/google-sheet/Donations.gs)
// and feeds each completed donation to the existing Gift Aid Sheet's Donations tab (integrations/google-sheet/
// GiftAid.gs, #173), through signed calls, and manages the temporary donor payload. The Sheets are the permanent
// record; this module never stores personal data anywhere else and never logs.
//
// - record(item) accepts only a work item whose payment the server has verified as captured (never a client's
//   claim). It writes one row per fund line in the donations Sheet, then one row per fund line in the Gift Aid
//   Sheet's Donations tab, where matchDonations and exportGiftAidClaim use it like an offline row. Both scripts are
//   idempotent by capture and line number, so a retry never adds a second row.
// - recordUnsuccessful(item) records a failed or abandoned payment (name, email and optional phone; never the
//   address). It is never fed to the Gift Aid Sheet: no money was received.
// - lookupRecord(item) says what is already recorded, for a capture and for a failed or abandoned payment, so a
//   write that timed out is looked up before any retry.
// record, recordUnsuccessful and lookupRecord take the work item only and answer in the processor's step types
// (lib/donation/processor.ts, #165): done with the work reference, failed with a category, uncertain, or not-done.
// They are bound, so they can be passed to the processor as its steps. The fund lines and Gift Aid association
// come from the injected `details` source (or an explicit second argument).
// Relative imports only, so Node can run it in tests and Cloudflare can run it in a function.

import type { GiftAidSheetEnv } from '../giftaid/sheet.ts';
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
  /** The donor's optional processing-fee contribution, in pence (part of the amount charged; never the PayPal fee). */
  contributionPence: number;
  /** Gift Aid association only: the declaration itself lives in the Gift Aid Sheet. */
  giftAid: { claimed: boolean; reference: string | null };
};

/** Where the recorder finds a work item's fund lines and Gift Aid association (null: not known). */
export type DetailsSource = (item: WorkItem) => Promise<DonationDetails | null>;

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

/** A step's outcome, as lib/donation/processor.ts (#165) expects: `ref` is the work reference (DW- + 16 hex). */
export type StepOutcome = { status: 'done'; ref: string } | { status: 'failed'; failure: FailureCategory } | { status: 'uncertain' };
/** What a lookup found, as the processor expects. A partial record is not-done: repeating it adds only missing lines. */
export type LookupOutcome = { status: 'done'; ref: string } | { status: 'not-done' } | { status: 'failed'; failure: FailureCategory };

export type PayloadRemoval = { removed: true } | { removed: false; reason: 'not-found' | 'not-recorded' | 'workflow-incomplete' | 'no-work-item' };

/** A new opaque payload reference, e.g. DP-1a2b3c4d5e6f7a8b. */
export function newPayloadRef(): string {
  return `DP-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

/** Request id for one signed call to the Gift Aid Sheet's donations feed, e.g. GD-1a2b3c4d5e6f7a8b (GiftAid.gs). */
export function newGiftAidFeedRequestId(): string {
  return `GD-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const failed = (failure: FailureCategory): { status: 'failed'; failure: FailureCategory } => ({ status: 'failed', failure });

/** Maps a thrown call failure to a step outcome: uncertain when the call may have taken effect. */
function fromError(err: unknown): StepOutcome {
  if (err instanceof DonationScriptError) return err.uncertain ? { status: 'uncertain' } : failed(err.failure);
  return { status: 'uncertain' };
}

/** Maps a thrown call failure to a lookup outcome: the lookup could not tell. */
function lookupError(err: unknown): LookupOutcome {
  return failed(err instanceof DonationScriptError ? err.failure : 'unavailable');
}

function linesAddUp(item: WorkItem, details: DonationDetails): boolean {
  const total = details.lines.reduce((sum, l) => sum + l.amountPence, details.contributionPence);
  return details.lines.length > 0 && total === item.amountPence;
}

type Outcome = 'completed' | 'failed' | 'abandoned';
const outcomeOf = (item: WorkItem): Outcome | null =>
  item.payment.state === 'captured' ? 'completed' : item.payment.state === 'failed' ? 'failed' : item.payment.state === 'cancelled' ? 'abandoned' : null;

export class DonationRecorder {
  private readonly call: DonationScriptCall;
  private readonly giftAid: DonationScriptCall;
  private readonly details: DetailsSource | null;

  constructor(call: DonationScriptCall, giftAid: DonationScriptCall, details: DetailsSource | null = null) {
    this.call = call;
    this.giftAid = giftAid;
    this.details = details;
    // Bound, so they can be handed to the processor as its steps (#165).
    this.record = this.record.bind(this);
    this.recordUnsuccessful = this.recordUnsuccessful.bind(this);
    this.lookupRecord = this.lookupRecord.bind(this);
  }

  /** Stores the temporary payload once. 'exists' (already held) is success too; anything else is a refusal. */
  async putPayload(item: WorkItem, payload: DonorPayload): Promise<{ ok: true } | { ok: false; reason: 'removed' | 'conflict' | 'no-work-item' | 'invalid' }> {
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
    if (isObject(r) && (r.reason === 'removed' || r.reason === 'conflict' || r.reason === 'no-work-item')) return { ok: false, reason: r.reason };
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

  /**
   * Blanks the payload's personal cell; the row and the permanent Donations rows are kept. The script refuses
   * (#173) until the donation, or its failed/abandoned outcome, is recorded (or the owner settled it, audited) and,
   * for a capture, the receipt is settled. Callers must also check payloadRemovable (workflow.ts) first.
   */
  async removePayload(item: WorkItem): Promise<PayloadRemoval> {
    if (!item.payloadRef) return { removed: false, reason: 'not-found' };
    const r = await this.call({ op: 'payload.remove', payloadRef: item.payloadRef });
    if (isObject(r) && r.removed === true) return { removed: true };
    const reasons = ['not-found', 'not-recorded', 'workflow-incomplete', 'no-work-item'] as const;
    if (isObject(r) && r.removed === false && reasons.includes(r.reason as (typeof reasons)[number])) {
      return { removed: false, reason: r.reason as (typeof reasons)[number] };
    }
    throw new DonationScriptError('invalid-response', true);
  }

  /**
   * Records a verified capture: one row per fund line in the donations Sheet, then the same lines in the Gift Aid
   * Sheet's Donations tab. Refuses (without a call) anything not captured. Done only when both are written.
   */
  async record(item: WorkItem, given?: DonationDetails): Promise<StepOutcome> {
    if (item.payment.state !== 'captured' || !item.payment.captureId || !item.payloadRef) return failed('rejected');
    const details = await this.resolve(item, given);
    if ('status' in details) return details;
    const written = await this.write(item, details, 'completed', item.payment.captureId);
    if (written.status !== 'done') return written;
    return this.feedGiftAid(item, details, item.payment.captureId);
  }

  /** Records a failed or abandoned payment (no address is stored). Refuses a payment that is not failed or cancelled. */
  async recordUnsuccessful(item: WorkItem, given?: DonationDetails): Promise<StepOutcome> {
    const outcome = outcomeOf(item);
    if (outcome === null || outcome === 'completed' || !item.payloadRef) return failed('rejected');
    const details = await this.resolve(item, given);
    if ('status' in details) return details;
    return this.write(item, details, outcome, null);
  }

  /**
   * What is recorded for this item: a capture (both Sheets), or a failed or abandoned payment (donations Sheet only).
   * Look this up before repeating a write that timed out. Partial: not-done (a repeat adds only the missing lines).
   */
  async lookupRecord(item: WorkItem): Promise<LookupOutcome> {
    const outcome = outcomeOf(item);
    const captureId = outcome === 'completed' ? item.payment.captureId : null;
    if (!outcome || (outcome === 'completed' && !captureId)) return failed('rejected');
    try {
      const r = await this.call({ op: 'donation.lookup', workRef: item.workRef, outcome, captureId });
      const state = lookupState(r);
      if (state !== 'complete') return state === 'conflict' ? failed('rejected') : state === 'not-done' ? { status: 'not-done' } : failed('invalid-response');
      if (outcome !== 'completed') return { status: 'done', ref: item.workRef };
      const g = lookupState(await this.giftAid({ op: 'donation.lookup', workRef: item.workRef, captureId }));
      if (g === 'complete') return { status: 'done', ref: item.workRef };
      return g === 'conflict' ? failed('rejected') : g === 'not-done' ? { status: 'not-done' } : failed('invalid-response');
    } catch (err) {
      return lookupError(err);
    }
  }

  private async resolve(item: WorkItem, given: DonationDetails | undefined): Promise<DonationDetails | StepOutcome> {
    if (given) return given;
    if (!this.details) return failed('misconfigured');
    try {
      return (await this.details(item)) ?? failed('rejected');
    } catch {
      return failed('unavailable');
    }
  }

  private async write(item: WorkItem, details: DonationDetails, outcome: Outcome, captureId: string | null): Promise<StepOutcome> {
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
      if (isObject(r) && r.ok === true) return { status: 'done', ref: item.workRef };
      if (isObject(r) && r.ok === false && (r.reason === 'conflict' || r.reason === 'payload-missing')) return failed('rejected');
      return { status: 'uncertain' }; // an unexpected answer after a possible write: look up first
    } catch (err) {
      return fromError(err);
    }
  }

  /**
   * Feeds a recorded capture to the Gift Aid Sheet's Donations tab (#173): fund lines only (never the donor's fee
   * contribution or the PayPal fee), with the donor's email, surname and postcode that matchDonations uses.
   */
  private async feedGiftAid(item: WorkItem, details: DonationDetails, captureId: string): Promise<StepOutcome> {
    try {
      const donor = await this.getPayload(item);
      if (!donor) {
        // The payload is gone, so the feed can only already be complete (a repeat after removal).
        const g = lookupState(await this.giftAid({ op: 'donation.lookup', workRef: item.workRef, captureId }));
        return g === 'complete' ? { status: 'done', ref: item.workRef } : failed('rejected');
      }
      const r = await this.giftAid({
        op: 'donation.append',
        workRef: item.workRef,
        captureId,
        paymentDate: details.paymentDate,
        lines: details.lines.map((l) => ({ fund: l.name, amountPence: l.amountPence })),
        donor: { email: donor.email, surname: donor.surname, postcode: donor.postcode },
        giftAid: { claimed: details.giftAid.claimed, reference: details.giftAid.reference },
      });
      if (isObject(r) && r.ok === true) return { status: 'done', ref: item.workRef };
      if (isObject(r) && r.ok === false && (r.reason === 'conflict' || r.reason === 'layout')) return failed('rejected');
      return { status: 'uncertain' };
    } catch (err) {
      return fromError(err);
    }
  }
}

/** A script's lookup answer: complete, not-done (none or partial), conflict, or invalid. */
function lookupState(r: unknown): 'complete' | 'not-done' | 'conflict' | 'invalid' {
  if (!isObject(r)) return 'invalid';
  if (r.state === 'complete') return 'complete';
  if (r.state === 'none' || r.state === 'partial') return 'not-done';
  if (r.state === 'conflict') return 'conflict';
  return 'invalid';
}

export type RecorderEnv = DonationScriptEnv & GiftAidSheetEnv;
export type RecorderOptions = DonationScriptOptions & {
  /** The fund lines and Gift Aid association for a work item (used when a step is called with the item only). */
  details?: DetailsSource;
  /** Tests only: the Gift Aid feed's request id. */
  giftAidRequestId?: () => string;
};

export type RecorderSetup = { status: 'on'; recorder: DonationRecorder } | { status: 'off' };

/**
 * The recorder: the donations Sheet (the same web app and secret as the ledger) and the Gift Aid Sheet (its own web
 * app and secret, GIFTAID_SHEETS_WEBHOOK_URL/SECRET). Off unless both are configured: online donations and Gift
 * Aid launch together, so a donation is never recorded without its Gift Aid feed.
 */
export function donationRecorder(env: RecorderEnv, fetchImpl: DonationScriptFetch, options: RecorderOptions = {}): RecorderSetup {
  const { details, giftAidRequestId, ...scriptOptions } = options;
  const call = donationScriptCaller(env, fetchImpl, scriptOptions);
  const giftAid = donationScriptCaller(
    { DONATION_LEDGER_URL: env.GIFTAID_SHEETS_WEBHOOK_URL, DONATION_LEDGER_SECRET: env.GIFTAID_SHEETS_WEBHOOK_SECRET },
    fetchImpl,
    { ...scriptOptions, requestId: giftAidRequestId ?? newGiftAidFeedRequestId },
  );
  return call && giftAid ? { status: 'on', recorder: new DonationRecorder(call, giftAid, details ?? null) } : { status: 'off' };
}
