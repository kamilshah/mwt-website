// T-088 (#162, T-053): records a donation in the charity's own donations Sheet (integrations/google-sheet/Donations.gs)
// and feeds each completed donation to the existing Gift Aid Sheet's Donations tab (integrations/google-sheet/
// GiftAid.gs, #173), through signed calls. The Sheets are the permanent record. The donor's details come from the
// injected `details` source (the encrypted temporary store, OD-3, #194) and go only into the signed requests: this
// module never stores personal data anywhere else and never logs.
//
// - record(item) accepts only a work item whose payment the server has verified as captured (never a client's
//   claim). It writes one row per fund line in the donations Sheet, then one row per fund line in the Gift Aid
//   Sheet's Donations tab, where matchDonations and exportGiftAidClaim use it like an offline row. Both scripts are
//   idempotent by capture and line number, so a retry never adds a second row.
// - When the donor made a Gift Aid declaration at checkout, record(item) saves it in the Gift Aid Sheet first, once, so
//   both donation rows carry its reference (T-110, #225). An unpaid checkout never saves one.
// - recordUnsuccessful(item) records a failed or abandoned payment (name, email and optional phone; never the
//   address). It is never fed to the Gift Aid Sheet: no money was received.
// - lookupRecord(item) says what is already recorded, for a capture and for a failed or abandoned payment, so a
//   write that timed out is looked up before any retry.
// record, recordUnsuccessful and lookupRecord take the work item only and answer in the processor's step types
// (lib/donation/processor.ts, #165): done with the work reference, failed with a category, uncertain, or not-done.
// They are bound, so they can be passed to the processor as its steps. The donor, fund lines and Gift Aid association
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
import type { DailyRate } from './pricing.ts';
import type { FailureCategory, WorkItem } from './workflow.ts';

/** One fund line of the basket, as the server priced it, with the daily rate and days used if it has them (T-111). */
export type DonationLine = { slug: string; name: string; code: string | null; amountPence: number } & DailyRate;

/**
 * The donor's details for the permanent record. For a failed or abandoned payment only the name, email and phone
 * are sent to the Sheet, whatever the source holds.
 */
export type DonorDetails = {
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

/** The Gift Aid declaration the donor made at checkout: its own fixed reference, its wording, and when it was made. */
export type CheckoutDeclaration = { reference: string; wording: string; declaredAt: number };

/** What the server knows about the payment, besides the work item. */
export type DonationDetails = {
  donor: DonorDetails;
  /** When PayPal completed the capture (or when the payment failed or was abandoned), ms since epoch. */
  paymentDate: number;
  lines: DonationLine[];
  /** The donor's optional processing-fee contribution, in pence (part of the amount charged; never the PayPal fee). */
  contributionPence: number;
  /**
   * Gift Aid association: the declaration itself lives in the Gift Aid Sheet. With `declaration`, it is saved there
   * before the donation is recorded, and the reference the Sheet answers with is used.
   */
  giftAid: { claimed: boolean; reference: string | null; declaration?: CheckoutDeclaration };
};

/** Where the recorder finds a work item's donor, fund lines and Gift Aid association (null: not known). */
export type DetailsSource = (item: WorkItem) => Promise<DonationDetails | null>;

/** A step's outcome, as lib/donation/processor.ts (#165) expects: `ref` is the work reference (DW- + 16 hex). */
export type StepOutcome = { status: 'done'; ref: string } | { status: 'failed'; failure: FailureCategory } | { status: 'uncertain' };
/** What a lookup found, as the processor expects. A partial record is not-done: repeating it adds only missing lines. */
export type LookupOutcome = { status: 'done'; ref: string } | { status: 'not-done' } | { status: 'failed'; failure: FailureCategory };
/** The reference recorded with a donation, and whether its confirmation email is still to be sent. */
export type DeclarationState = { status: 'found'; reference: string | null; confirmationOwed: boolean } | { status: 'failed'; failure: FailureCategory };

/** Request id for one signed call to the Gift Aid Sheet's donations feed, e.g. GD-1a2b3c4d5e6f7a8b (GiftAid.gs). */
export function newGiftAidFeedRequestId(): string {
  return `GD-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

const isDeclarationRef = (v: unknown): v is string => typeof v === 'string' && /^GA-[0-9a-f]{8}$/.test(v);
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

/**
 * The donor's details one outcome may send, named one by one so nothing else in the source ever leaves it. Failed or
 * abandoned: name, email and phone only, never the address or contact preferences (owner decision, 2026-12-06).
 */
function donorFor(outcome: Outcome, d: DonorDetails): Partial<DonorDetails> {
  const contact = { title: d.title, firstName: d.firstName, surname: d.surname, email: d.email, phone: d.phone };
  if (outcome !== 'completed') return contact;
  return {
    ...contact,
    houseNameOrNumber: d.houseNameOrNumber,
    street: d.street,
    town: d.town,
    postcode: d.postcode,
    country: d.country,
    emailUpdates: d.emailUpdates,
    noPost: d.noPost,
  };
}

/**
 * Where a charity keeps its permanent donation records (T-108, #200). The Google Sheets below are the first; another
 * charity's own system only has to do the same three things. Each is safe to repeat: a donation is never recorded
 * twice. They answer with an outcome and never throw.
 */
export interface DonationRecordDestination {
  /** Records a payment the server has verified. */
  record(item: WorkItem): Promise<StepOutcome>;
  /** Records a failed or abandoned payment, without the donor's address. */
  recordUnsuccessful(item: WorkItem): Promise<StepOutcome>;
  /** What is already recorded, looked up before an uncertain write is repeated and before the donor's details go. */
  lookupRecord(item: WorkItem): Promise<LookupOutcome>;
}

/** Only for a charity that takes Gift Aid declarations at checkout: whether the confirmation email is still owed. */
export interface DeclarationDestination {
  declarationState(item: WorkItem, reference: string): Promise<DeclarationState>;
  declarationConfirmed(item: WorkItem, reference: string): Promise<boolean>;
}

export class DonationRecorder implements DonationRecordDestination, DeclarationDestination {
  private readonly call: DonationScriptCall;
  private readonly giftAid: DonationScriptCall | null;
  private readonly details: DetailsSource | null;

  /** `giftAid` null: a charity without Gift Aid. Nothing is sent to a Gift Aid Sheet, and a donation that claims it is refused. */
  constructor(call: DonationScriptCall, giftAid: DonationScriptCall | null, details: DetailsSource | null = null) {
    this.call = call;
    this.giftAid = giftAid;
    this.details = details;
    // Bound, so they can be handed to the processor as its steps (#165).
    this.record = this.record.bind(this);
    this.recordUnsuccessful = this.recordUnsuccessful.bind(this);
    this.lookupRecord = this.lookupRecord.bind(this);
    this.declarationState = this.declarationState.bind(this);
    this.declarationConfirmed = this.declarationConfirmed.bind(this);
  }

  /**
   * Records a verified capture: one row per fund line in the donations Sheet, then the same lines in the Gift Aid
   * Sheet's Donations tab. A declaration made at checkout is saved before either. Refuses (without a call) anything
   * not captured. Done only when all are written.
   */
  async record(item: WorkItem, given?: DonationDetails): Promise<StepOutcome> {
    if (item.payment.state !== 'captured' || !item.payment.captureId) return failed('rejected');
    const resolved = await this.resolve(item, given);
    if ('status' in resolved) return resolved;
    if (!linesAddUp(item, resolved)) return failed('rejected');
    if (!this.giftAid && resolved.giftAid.claimed) return failed('misconfigured'); // never dropped silently
    const saved = await this.saveDeclaration(item, resolved, item.payment.captureId);
    if ('status' in saved) return saved;
    const details = { ...resolved, giftAid: saved };
    const written = await this.write(item, details, 'completed', item.payment.captureId);
    if (written.status !== 'done') return written;
    return this.feedGiftAid(item, details, item.payment.captureId);
  }

  /** Records a failed or abandoned payment (no address is stored). Refuses a payment that is not failed or cancelled. */
  async recordUnsuccessful(item: WorkItem, given?: DonationDetails): Promise<StepOutcome> {
    const outcome = outcomeOf(item);
    if (outcome === null || outcome === 'completed') return failed('rejected');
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
      if (outcome !== 'completed' || !this.giftAid) return { status: 'done', ref: item.workRef };
      const g = lookupState(await this.giftAid({ op: 'donation.lookup', workRef: item.workRef, captureId }));
      if (g === 'complete') return { status: 'done', ref: item.workRef };
      return g === 'conflict' ? failed('rejected') : g === 'not-done' ? { status: 'not-done' } : failed('invalid-response');
    } catch (err) {
      return lookupError(err);
    }
  }

  /**
   * The Gift Aid association to record. Saves the checkout's declaration first, if there is one. The script saves a
   * reference once, so a repeat is safe, and it may answer with the donor's earlier declaration instead (DD-4).
   */
  private async saveDeclaration(item: WorkItem, { donor, giftAid }: DonationDetails, captureId: string): Promise<{ claimed: boolean; reference: string | null } | StepOutcome> {
    const { claimed, reference, declaration } = giftAid;
    if (!claimed || !declaration || !this.giftAid) return { claimed, reference };
    try {
      const r = await this.giftAid({
        op: 'declaration.save',
        workRef: item.workRef,
        captureId,
        reference: declaration.reference,
        declaredAt: declaration.declaredAt,
        declaration: {
          title: donor.title,
          firstName: donor.firstName,
          surname: donor.surname,
          houseNameOrNumber: donor.houseNameOrNumber,
          street: donor.street,
          town: donor.town,
          postcode: donor.postcode,
          email: donor.email,
          declarationVersion: declaration.wording,
        },
      });
      if (isObject(r) && r.ok === true && (r.reference === null || isDeclarationRef(r.reference))) return { claimed, reference: r.reference };
      if (isObject(r) && r.ok === false && (r.reason === 'conflict' || r.reason === 'layout')) return failed('rejected');
      return { status: 'uncertain' };
    } catch (err) {
      return fromError(err);
    }
  }

  /** For the receipt step: what the Gift Aid Sheet holds for a recorded donation's declaration. */
  async declarationState(item: WorkItem, reference: string): Promise<DeclarationState> {
    if (!item.payment.captureId) return failed('rejected');
    if (!this.giftAid) return failed('misconfigured');
    try {
      const r = await this.giftAid({ op: 'declaration.lookup', workRef: item.workRef, captureId: item.payment.captureId, reference });
      if (isObject(r) && (r.reference === null || isDeclarationRef(r.reference)) && typeof r.confirmationOwed === 'boolean')
        return { status: 'found', reference: r.reference, confirmationOwed: r.confirmationOwed };
      return failed('invalid-response');
    } catch (err) {
      return failed(err instanceof DonationScriptError ? err.failure : 'unavailable');
    }
  }

  /** Notes that the confirmation email went out. False when that isn't certain. */
  async declarationConfirmed(item: WorkItem, reference: string): Promise<boolean> {
    if (!this.giftAid) return false;
    try {
      const r = await this.giftAid({ op: 'declaration.confirmed', workRef: item.workRef, captureId: item.payment.captureId, reference });
      return isObject(r) && r.ok === true;
    } catch {
      return false;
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
        outcome,
        captureId,
        orderId: item.payment.orderId,
        paymentDate: details.paymentDate,
        amountPence: item.amountPence,
        contributionPence: details.contributionPence,
        lines: details.lines.map((l) => ({ slug: l.slug, name: l.name, code: l.code, amountPence: l.amountPence, dailyRatePence: l.dailyRatePence, days: l.days })),
        giftAid: { claimed: details.giftAid.claimed, reference: details.giftAid.reference },
        donor: donorFor(outcome, details.donor),
      });
      if (isObject(r) && r.ok === true) return { status: 'done', ref: item.workRef };
      if (isObject(r) && r.ok === false && r.reason === 'conflict') return failed('rejected');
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
    if (!this.giftAid) return { status: 'done', ref: item.workRef };
    try {
      const r = await this.giftAid({
        op: 'donation.append',
        workRef: item.workRef,
        captureId,
        paymentDate: details.paymentDate,
        lines: details.lines.map((l) => ({ fund: l.name, amountPence: l.amountPence })),
        donor: { email: details.donor.email, surname: details.donor.surname, postcode: details.donor.postcode },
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
  /** The donor, fund lines and Gift Aid association for a work item (used when a step is called with the item only). */
  details?: DetailsSource;
  /** False only for a charity that doesn't take Gift Aid. By default the Gift Aid Sheet is required. */
  withGiftAid?: boolean;
  /** Tests only: the Gift Aid feed's request id. */
  giftAidRequestId?: () => string;
};

export type RecorderSetup = { status: 'on'; recorder: DonationRecorder } | { status: 'off' };

/**
 * The recorder: the donations Sheet (the same web app and secret as the ledger) and the Gift Aid Sheet (its own web
 * app and secret, GIFTAID_SHEETS_WEBHOOK_URL/SECRET). Off unless both are configured: online donations and Gift
 * Aid launch together, so a donation is never recorded without its Gift Aid feed. A charity without Gift Aid says so
 * with `withGiftAid: false`; a missing setting never switches it off.
 */
export function donationRecorder(env: RecorderEnv, fetchImpl: DonationScriptFetch, options: RecorderOptions = {}): RecorderSetup {
  const { details, giftAidRequestId, withGiftAid = true, ...scriptOptions } = options;
  const call = donationScriptCaller(env, fetchImpl, scriptOptions);
  if (!withGiftAid) return call ? { status: 'on', recorder: new DonationRecorder(call, null, details ?? null) } : { status: 'off' };
  const giftAid = donationScriptCaller(
    { DONATION_LEDGER_URL: env.GIFTAID_SHEETS_WEBHOOK_URL, DONATION_LEDGER_SECRET: env.GIFTAID_SHEETS_WEBHOOK_SECRET },
    fetchImpl,
    { ...scriptOptions, requestId: giftAidRequestId ?? newGiftAidFeedRequestId },
  );
  return call && giftAid ? { status: 'on', recorder: new DonationRecorder(call, giftAid, details ?? null) } : { status: 'off' };
}
