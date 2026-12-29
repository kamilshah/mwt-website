// T-086 (#160): the donation workflow's state model. One work item follows one checkout from order creation to
// payment, recording in the charity's Sheet and receipt delivery. The three stages have independent states:
// a payment, once captured and verified, stays captured whatever happens to recording or the receipt, and no
// later failure can lead to another charge.
//
// A work item holds operational metadata only: opaque references, amounts, states, attempt counts and times.
// It never holds a donor's name, email, phone, address or declaration. Those travel separately, in a temporary
// payload, to be held encrypted in Cloudflare D1 (docs/DONATION-WORKFLOW.md), referenced here by `payloadRef`.
//
// Pure functions only, so the same rules run in Cloudflare Pages Functions, Node tests and (mirrored) Apps Script.
// Relative imports only (no @/ alias), so Node can run it directly in tests.

export const WORKFLOW_VERSION = 1;

export type PaymentState =
  | 'pending' // work item created; no PayPal order yet
  | 'order-unknown' // creating the order timed out or its reply was unreadable: send the same request again (T-098)
  | 'order-unresolved' // still unknown when re-sending had to stop: the owner closes it; never captured (T-098)
  | 'order-created' // PayPal order exists; donor has not approved it yet
  | 'capture-pending' // capture requested; outcome not yet known
  | 'capture-unknown' // capture outcome uncertain (timeout, 5xx): reconcile with PayPal before any retry
  | 'captured' // capture verified server-side (status, amount, currency, order): terminal success
  | 'failed' // PayPal declined or the capture failed definitively: terminal
  | 'cancelled'; // donor cancelled before capture: terminal

export type StageState =
  | 'not-started' // waiting for the previous stage
  | 'pending' // due to run (first attempt or a retry)
  | 'in-progress' // a worker has started it; a lost worker's lease expires and the stage becomes due again
  | 'uncertain' // the call may have succeeded (timeout): look up before repeating
  | 'done' // recorded / sent
  | 'manual'; // resolved by the owner, with a reason (T-091)

export type Stage = 'recording' | 'receipt';

export type StageStatus = {
  state: StageState;
  /** Failed attempts so far. */
  attempts: number;
  /** When the next attempt is due (ms since epoch); null when not scheduled. */
  nextAttemptAt: number | null;
  /** Short, fixed failure category of the last failure (never a message from an external service). */
  lastFailure: FailureCategory | null;
  /** Reference the downstream system returned (donation reference, message id); opaque. */
  ref: string | null;
};

export type FailureCategory = 'timeout' | 'unavailable' | 'rejected' | 'invalid-response' | 'misconfigured';

/**
 * Why the owner settled a stage by hand (T-091, #165). A fixed set of codes, never free text, so no personal data
 * can enter the audit trail. `stages` lists the stages each code may settle.
 */
export const RESOLUTION_REASONS = {
  'recorded-manually': ['recording'],
  'duplicate-of-existing-record': ['recording'],
  'receipt-sent-manually': ['receipt'],
  'receipt-not-required': ['receipt'],
  other: ['recording', 'receipt'],
} as const satisfies Record<string, readonly Stage[]>;

export type ResolutionReason = keyof typeof RESOLUTION_REASONS;

export function isResolutionReason(value: unknown): value is ResolutionReason {
  return typeof value === 'string' && Object.hasOwn(RESOLUTION_REASONS, value);
}

/** True when `reason` is a known code that may settle `stage`. */
export function reasonFits(reason: unknown, stage: Stage): reason is ResolutionReason {
  return isResolutionReason(reason) && (RESOLUTION_REASONS[reason] as readonly Stage[]).includes(stage);
}

/** `reason` is present only on a manual resolution that gave one (T-091). */
export type AuditEntry = { at: number; event: WorkflowEvent['type']; actor: 'system' | 'owner'; reason?: ResolutionReason };

export type WorkItem = {
  /** Opaque, stable reference (DW- plus 16 hex characters); also the PayPal idempotency key's root. */
  workRef: string;
  schema: typeof WORKFLOW_VERSION;
  /** Incremented on every stored change; used for compare-and-set (see ledger.ts). */
  version: number;
  createdAt: number;
  updatedAt: number;
  /** Server-calculated total charged, in pence, and its currency. Never taken from the browser. */
  amountPence: number;
  currency: 'GBP';
  payment: {
    state: PaymentState;
    orderId: string | null;
    captureId: string | null;
  };
  recording: StageStatus;
  receipt: StageStatus;
  /** Opaque reference to the temporary donor payload, and whether it still exists. */
  payloadRef: string | null;
  payloadRemoved: boolean;
  audit: AuditEntry[];
};

export type WorkflowEvent =
  // T-098: the order's creation is unknown; a check that still couldn't tell; no more checks may be made.
  | { type: 'order-unknown' }
  | { type: 'order-check-failed' }
  | { type: 'order-unresolved' }
  | { type: 'order-created'; orderId: string }
  | { type: 'capture-requested' }
  | { type: 'capture-unknown' }
  | { type: 'capture-verified'; captureId: string; amountPence: number; currency: 'GBP' }
  | { type: 'payment-failed' }
  // T-099: `detailsHeld: false` only for a checkout whose donor details were never saved, so there is nothing to record.
  | { type: 'payment-cancelled'; detailsHeld?: false }
  | { type: 'stage-started'; stage: Stage }
  | { type: 'stage-uncertain'; stage: Stage }
  | { type: 'stage-done'; stage: Stage; ref: string }
  | { type: 'stage-failed'; stage: Stage; failure: FailureCategory }
  | { type: 'stage-resolved-manually'; stage: Stage; reason?: ResolutionReason }
  // T-091: the lookup before repeating an uncertain (or abandoned in-progress) stage could not tell; try again later.
  | { type: 'stage-lookup-failed'; stage: Stage; failure: FailureCategory }
  // T-091: the owner asks for a failed, unsettled stage to be retried now instead of at its scheduled time.
  | { type: 'stage-replay-requested'; stage: Stage }
  | { type: 'payload-removed' };

export class TransitionError extends Error {
  readonly from: string;
  readonly event: WorkflowEvent['type'];
  constructor(from: string, event: WorkflowEvent['type']) {
    super(`transition not allowed: ${event} from ${from}`);
    this.name = 'TransitionError';
    this.from = from;
    this.event = event;
  }
}

/** Retry delays agreed by the owner (#121, 2026-12-06): 1 min, 5 min, 15 min, 1 h, then every 6 h. */
export const RETRY_DELAYS_MS = [60_000, 300_000, 900_000, 3_600_000] as const;
export const RETRY_STEADY_MS = 21_600_000;

/** Delay before the next attempt after `attempts` failures (attempts >= 1). Never stops: no automatic discard. */
export function retryDelayMs(attempts: number): number {
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError('attempts must be a positive integer');
  return attempts <= RETRY_DELAYS_MS.length ? RETRY_DELAYS_MS[attempts - 1] : RETRY_STEADY_MS;
}

/**
 * When an order whose creation is unknown is asked for again, counted from the work item's creation (T-098, #190): after
 * 1, 6, 21 and 81 minutes (the owner's retry delays, one after another), and a last time after 5 hours.
 * The same request with the same PayPal-Request-Id returns the first order, but only while PayPal remembers the id: "The
 * server stores keys for 6 hours" (PayPal's Orders v2 API specification, github.com/paypal/paypal-rest-api-specifications,
 * openapi/checkout_orders_v2.json, read 2026-12-28). So nothing is sent after ORDER_SEND_LIMIT_MS, half an hour before.
 */
export const ORDER_CHECKS_MS = [60_000, 360_000, 1_260_000, 4_860_000, 18_000_000] as const;
export const ORDER_SEND_LIMIT_MS = 19_800_000;

/** True while the create request may still be sent again for this item. */
export function orderMaySend(item: WorkItem, now: number): boolean {
  return now - item.createdAt < ORDER_SEND_LIMIT_MS;
}

/** True once the last check has come: if it can't tell either, the owner decides. */
export function lastOrderCheck(item: WorkItem, now: number): boolean {
  return now - item.createdAt >= ORDER_CHECKS_MS[ORDER_CHECKS_MS.length - 1];
}

/** A check is due when one of the times above has passed since the item last changed, or when sending must stop. */
function orderCheckDue(item: WorkItem, now: number): boolean {
  return !orderMaySend(item, now) || ORDER_CHECKS_MS.some((ms) => item.createdAt + ms <= now && item.createdAt + ms > item.updatedAt);
}

/**
 * A checkout that never reached an outcome is closed 24 hours after it started (owner, 22 December 2026, #191). While it
 * can't be closed, it is tried in the first five minutes of each later hour. PayPal's specification (as above) gives a
 * donor 6 hours to reach PayPal and 6 more to approve, so by then an order can no longer be paid.
 */
export const CHECKOUT_EXPIRY_MS = 86_400_000;

function checkoutExpired(item: WorkItem, now: number): boolean {
  const age = now - item.createdAt;
  return age >= CHECKOUT_EXPIRY_MS && age % 3_600_000 < 300_000;
}

const WORK_REF_RE = /^DW-[0-9a-f]{16}$/;

export function isWorkRef(value: unknown): value is string {
  return typeof value === 'string' && WORK_REF_RE.test(value);
}

// Downstream references (T-091 QA, #165). Only opaque identifiers are ever stored: never free text, and never
// anything that could hold donor data (an email, a name, a phone or card number). A value that doesn't match is
// refused by applyEvent, and the processor treats a "success" carrying one as uncertain.
// - Stage references: the work reference itself (the recording, #162), the work reference plus a short lowercase
//   suffix (the receipt key `DW-…-receipt`, #163), or a 16-hex-character provider message id (Gmail, #142).
// - PayPal capture ids: 10 to 32 upper-case letters and digits with at least one letter. This is a conservative
//   assumption about PayPal's id format, to be confirmed in the sandbox run (#132, T-058): letters only rule out a
//   phone or card number being stored as an id.
const STAGE_REF_RE = /^(?:DW-[0-9a-f]{16}(?:-[a-z]{1,16})?|[0-9a-f]{16})$/;
const ORDER_ID_RE = /^[A-Z0-9-]{1,64}$/i;
const CAPTURE_ID_RE = /^(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,32}$/;

export function isStageRef(value: unknown): value is string {
  return typeof value === 'string' && STAGE_REF_RE.test(value);
}

/** The form of a PayPal order id. */
export function isOrderId(value: unknown): value is string {
  return typeof value === 'string' && ORDER_ID_RE.test(value);
}

export function isCaptureId(value: unknown): value is string {
  return typeof value === 'string' && CAPTURE_ID_RE.test(value);
}

/** A new opaque work reference. 64 random bits: unguessable, and short enough for a Sheet cell and PayPal. */
export function newWorkRef(random: () => string = () => crypto.randomUUID()): string {
  return `DW-${random().replace(/-/g, '').slice(0, 16)}`;
}

const idleStage = (): StageStatus => ({ state: 'not-started', attempts: 0, nextAttemptAt: null, lastFailure: null, ref: null });

export function newWorkItem(input: { workRef: string; amountPence: number; payloadRef: string | null; now: number }): WorkItem {
  if (!isWorkRef(input.workRef)) throw new TypeError('invalid work reference');
  if (!Number.isInteger(input.amountPence) || input.amountPence <= 0) throw new RangeError('amount must be a positive whole number of pence');
  return {
    workRef: input.workRef,
    schema: WORKFLOW_VERSION,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
    amountPence: input.amountPence,
    currency: 'GBP',
    payment: { state: 'pending', orderId: null, captureId: null },
    recording: idleStage(),
    receipt: idleStage(),
    payloadRef: input.payloadRef,
    payloadRemoved: false,
    audit: [],
  };
}

/** PayPal idempotency keys (PayPal-Request-Id) derived from the work reference, so a repeated call is the same call. */
export function paypalRequestId(workRef: string, operation: 'create' | 'capture'): string {
  if (!isWorkRef(workRef)) throw new TypeError('invalid work reference');
  return `${workRef}-${operation}`;
}

const PAYMENT_TERMINAL: readonly PaymentState[] = ['captured', 'failed', 'cancelled'];

export function paymentTerminal(item: WorkItem): boolean {
  return PAYMENT_TERMINAL.includes(item.payment.state);
}

function stageSettled(s: StageStatus): boolean {
  return s.state === 'done' || s.state === 'manual';
}

/**
 * True when the payment ended without being captured. Its work is not finished yet: the charity's failed/abandoned
 * record (#120, #162: name, email and optional phone only, never the address) is written through the `recording`
 * stage first. There is no receipt and never a capture retry.
 */
export function paymentUnsuccessful(item: WorkItem): boolean {
  return item.payment.state === 'failed' || item.payment.state === 'cancelled';
}

/**
 * True when the whole workflow needs no more work.
 * - Captured: the recording and the receipt are both settled (done or resolved by the owner).
 * - Failed or cancelled: the unsuccessful record is settled, or there were never any donor details to record
 *   (no payload). Until then the item stays active and its temporary payload is kept (#165 owner direction).
 */
export function workflowComplete(item: WorkItem): boolean {
  if (paymentUnsuccessful(item)) return item.payloadRef === null || stageSettled(item.recording);
  return item.payment.state === 'captured' && stageSettled(item.recording) && stageSettled(item.receipt);
}

/**
 * The temporary payload may be removed only once nothing still needs it: the payment ended, the charity's
 * permanent record was written (or the owner resolved it) and the receipt was sent (or resolved). The charity's
 * permanent Sheet record is a separate thing and is never removed by the workflow (#160 owner reconciliation).
 */
export function payloadRemovable(item: WorkItem): boolean {
  return item.payloadRef !== null && !item.payloadRemoved && workflowComplete(item);
}

/**
 * For work with no retry count of its own: tried freely for an hour after the item last changed, then in the first five
 * minutes of each hour (T-096). So something that can't be settled isn't asked about every minute for ever.
 */
export function inHourlySlot(item: WorkItem, now: number): boolean {
  const age = now - item.updatedAt;
  return age < 3_600_000 || age % 3_600_000 < 300_000;
}

/** The temporary details can go, and this is a time to try. */
export function removalDue(item: WorkItem, now: number): boolean {
  return payloadRemovable(item) && inHourlySlot(item, now);
}

/**
 * Work due now: a stage pending (or retry due), a capture whose outcome must be reconciled, an order to ask for again
 * (T-098), or a checkout to close (T-099). A stage left
 * `in-progress` is also listed (T-091): while its worker holds the lease the processor skips it; once the lease has
 * expired (the worker died), the processor takes it over and looks it up before repeating anything.
 */
export function dueStage(item: WorkItem, now: number): Stage | 'reconcile-capture' | 'reconcile-order' | 'close-checkout' | null {
  if (item.payment.state === 'order-unknown') return orderCheckDue(item, now) ? 'reconcile-order' : null;
  if (item.payment.state === 'capture-unknown' || item.payment.state === 'capture-pending') return 'reconcile-capture';
  if (item.payment.state === 'pending' || item.payment.state === 'order-created') return checkoutExpired(item, now) ? 'close-checkout' : null;
  const unsuccessful = paymentUnsuccessful(item);
  if (item.payment.state !== 'captured' && !unsuccessful) return null;
  for (const stage of ['recording', 'receipt'] as const) {
    const s = item[stage];
    if (stage === 'receipt' && (unsuccessful || !stageSettled(item.recording))) return null; // no receipt for an unpaid donation
    if ((s.state === 'pending' || s.state === 'uncertain') && (s.nextAttemptAt === null || s.nextAttemptAt <= now)) return stage;
    if (s.state === 'in-progress') return stage;
  }
  return null;
}

/**
 * An item is in the recovery (DLQ) view while a stage has failed at least once and is not settled, or while its order
 * is unresolved (T-098). Never discarded.
 */
export function inRecovery(item: WorkItem): boolean {
  return item.payment.state === 'order-unresolved' || (['recording', 'receipt'] as const).some((stage) => item[stage].attempts > 0 && !stageSettled(item[stage]));
}

function withStage(item: WorkItem, stage: Stage, next: Partial<StageStatus>): WorkItem {
  return { ...item, [stage]: { ...item[stage], ...next } };
}

/** After a payment fails or is cancelled: the unsuccessful record becomes due, if there are donor details to record. */
function unsuccessfulRecordDue(item: WorkItem, now: number): WorkItem {
  if (item.payloadRef === null || item.payloadRemoved || item.recording.state !== 'not-started') return item;
  return withStage(item, 'recording', { state: 'pending', nextAttemptAt: now });
}

/** A stage may run for a captured payment (recording, then receipt), or for an unsuccessful one (recording only). */
function stageAllowed(item: WorkItem, stage: Stage): boolean {
  return item.payment.state === 'captured' || (stage === 'recording' && paymentUnsuccessful(item));
}

/**
 * True when the owner may settle `stage` by hand: it may run for this payment, isn't settled, and has started at
 * least once. A stage that is due but was never attempted is refused: settling an untouched recording would let the
 * receipt go out with nothing to show that the permanent record exists.
 */
export function manuallyResolvable(item: WorkItem, stage: Stage): boolean {
  const s = item[stage];
  if (!stageAllowed(item, stage) || stageSettled(s) || s.state === 'not-started') return false;
  return s.state !== 'pending' || s.attempts > 0;
}

/**
 * Applies one event. Returns the same object (unchanged, same version) when the event is already reflected, so a
 * repeated request, retry or webhook replay is a no-op; returns a new item with version + 1 otherwise; throws
 * TransitionError when the event is not allowed from the current state. One exception: each stage-replay-requested is
 * an owner's action, so it always gets an audit entry, even for a stage that is already due.
 */
export function applyEvent(item: WorkItem, event: WorkflowEvent, now: number, actor: AuditEntry['actor'] = 'system'): WorkItem {
  const next = transition(item, event, now);
  if (next === item) return item;
  const entry: AuditEntry = { at: now, event: event.type, actor };
  if (event.type === 'stage-resolved-manually' && event.reason !== undefined) entry.reason = event.reason;
  return { ...next, version: item.version + 1, updatedAt: now, audit: [...item.audit, entry] };
}

function transition(item: WorkItem, event: WorkflowEvent, now: number): WorkItem {
  const p = item.payment;
  const fail = (): never => {
    throw new TransitionError(event.type.startsWith('stage') ? `${'stage' in event ? item[event.stage].state : ''}` : p.state, event.type);
  };
  switch (event.type) {
    case 'order-created':
      if (p.state === 'order-created' && p.orderId === event.orderId) return item;
      if ((p.state !== 'pending' && p.state !== 'order-unknown') || !isOrderId(event.orderId)) return fail();
      return { ...item, payment: { ...p, state: 'order-created', orderId: event.orderId } };
    case 'order-unknown':
      if (p.state === 'order-unknown') return item;
      if (p.state !== 'pending') return fail();
      return { ...item, payment: { ...p, state: 'order-unknown' } };
    case 'order-check-failed':
      if (p.state !== 'order-unknown') return fail();
      return { ...item }; // the same state; the audit entry and the time of the change decide when the next check is due
    case 'order-unresolved':
      if (p.state === 'order-unresolved') return item;
      if (p.state !== 'order-unknown') return fail();
      return { ...item, payment: { ...p, state: 'order-unresolved' } };
    case 'capture-requested':
      if (p.state === 'capture-pending') return item;
      if (p.state !== 'order-created' && p.state !== 'capture-unknown') return fail();
      return { ...item, payment: { ...p, state: 'capture-pending' } };
    case 'capture-unknown':
      if (p.state === 'capture-unknown') return item;
      if (p.state !== 'capture-pending') return fail();
      return { ...item, payment: { ...p, state: 'capture-unknown' } };
    case 'capture-verified': {
      if (!isCaptureId(event.captureId)) return fail(); // never store a malformed or PII-like id
      if (p.state === 'captured') {
        if (p.captureId === event.captureId) return item;
        return fail(); // a second, different capture for one work item must never be accepted silently
      }
      if (p.state !== 'capture-pending' && p.state !== 'capture-unknown' && p.state !== 'order-created') return fail();
      if (event.currency !== item.currency || event.amountPence !== item.amountPence) return fail();
      return {
        ...item,
        payment: { ...p, state: 'captured', captureId: event.captureId },
        recording: { ...item.recording, state: 'pending', nextAttemptAt: now },
      };
    }
    case 'payment-failed':
      if (p.state === 'failed') return item;
      if (PAYMENT_TERMINAL.includes(p.state) || p.state === 'order-unresolved') return fail();
      return unsuccessfulRecordDue({ ...item, payment: { ...p, state: 'failed' } }, now);
    case 'payment-cancelled':
      if (p.state === 'cancelled') return item;
      if (p.state !== 'pending' && p.state !== 'order-created' && p.state !== 'order-unresolved') return fail();
      if (event.detailsHeld === false) {
        if (p.state !== 'pending') return fail(); // an order is only ever created after the details are saved
        return { ...item, payment: { ...p, state: 'cancelled' }, payloadRef: null };
      }
      return unsuccessfulRecordDue({ ...item, payment: { ...p, state: 'cancelled' } }, now);
    case 'stage-started': {
      const s = item[event.stage];
      if (!stageAllowed(item, event.stage)) return fail();
      if (event.stage === 'receipt' && !stageSettled(item.recording)) return fail();
      if (s.state === 'in-progress') return item;
      if (s.state !== 'pending' && s.state !== 'uncertain') return fail();
      return withStage(item, event.stage, { state: 'in-progress' });
    }
    case 'stage-uncertain': {
      const s = item[event.stage];
      if (s.state === 'uncertain') return item;
      if (s.state !== 'in-progress') return fail();
      const attempts = s.attempts + 1;
      return withStage(item, event.stage, { state: 'uncertain', attempts, lastFailure: 'timeout', nextAttemptAt: now + retryDelayMs(attempts) });
    }
    case 'stage-done': {
      if (!isStageRef(event.ref)) return fail(); // never store a malformed or PII-like reference
      const s = item[event.stage];
      if (s.state === 'done') {
        if (s.ref === event.ref) return item;
        return fail();
      }
      if (s.state !== 'in-progress' && s.state !== 'uncertain') return fail();
      const done = withStage(item, event.stage, { state: 'done', ref: event.ref, nextAttemptAt: null });
      if (event.stage === 'recording' && p.state === 'captured' && done.receipt.state === 'not-started')
        return withStage(done, 'receipt', { state: 'pending', nextAttemptAt: now });
      return done;
    }
    case 'stage-failed': {
      const s = item[event.stage];
      if (s.state !== 'in-progress') return fail();
      const attempts = s.attempts + 1;
      return withStage(item, event.stage, { state: 'pending', attempts, lastFailure: event.failure, nextAttemptAt: now + retryDelayMs(attempts) });
    }
    case 'stage-lookup-failed': {
      const s = item[event.stage];
      if (s.state !== 'uncertain' && s.state !== 'in-progress') return fail();
      const attempts = s.attempts + 1;
      return withStage(item, event.stage, { state: 'uncertain', attempts, lastFailure: event.failure, nextAttemptAt: now + retryDelayMs(attempts) });
    }
    case 'stage-replay-requested': {
      const s = item[event.stage];
      if (!stageAllowed(item, event.stage) || (s.state !== 'pending' && s.state !== 'uncertain') || s.attempts < 1) return fail();
      // A step that is already due keeps its time, but the owner's request is still recorded: a new object gets an audit entry.
      const due = s.nextAttemptAt !== null && s.nextAttemptAt <= now;
      return withStage(item, event.stage, due ? {} : { nextAttemptAt: now });
    }
    case 'stage-resolved-manually': {
      if (event.reason !== undefined && !reasonFits(event.reason, event.stage)) return fail();
      const s = item[event.stage];
      if (s.state === 'manual') return item;
      if (!manuallyResolvable(item, event.stage)) return fail();
      const resolved = withStage(item, event.stage, { state: 'manual', nextAttemptAt: null });
      if (event.stage === 'recording' && p.state === 'captured' && resolved.receipt.state === 'not-started') return withStage(resolved, 'receipt', { state: 'pending', nextAttemptAt: now });
      return resolved;
    }
    case 'payload-removed':
      if (item.payloadRemoved) return item;
      if (!payloadRemovable(item)) return fail();
      return { ...item, payloadRemoved: true };
  }
}
