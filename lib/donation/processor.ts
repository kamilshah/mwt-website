// T-091 (#165): the due-work processor. One run lists the work that is due, and for each item takes the lease,
// re-reads it and does exactly the one step that is due (dueStage), recording every change through recordEvent.
//
// Safety rules (#121, #165):
// - A failed or cancelled payment stays active until its failed/abandoned record is written (recordUnsuccessful) or
//   the owner resolves it; only then may its temporary payload be removed.
// - It never charges anyone. It has no capture step: capture reconciliation only asks PayPal what already happened, and
//   an order can't take money until the donor approves it and it is captured.
// - An order whose creation is unknown is asked for again with the same request, only while PayPal still remembers the
//   request's id (T-098). After that the owner closes it.
// - A checkout that never reached an outcome is closed after 24 hours, only once PayPal confirms that nothing was captured
//   or there never was an order (T-099).
// - Only the due stage runs. A recorded donation is never recorded again to repair a failed receipt.
// - An uncertain stage (a timeout, or a worker that died mid-step) is looked up first, and the step runs again only
//   when the lookup says it was not done.
// - Nothing is ever discarded: a stage that keeps failing is retried on the agreed schedule until it succeeds or the
//   owner resolves it (recovery.ts).
// - The summary it returns holds opaque work references and fixed codes only, so it is safe to log.
//
// One scheduled run calls it through run.ts (T-096, docs/DONATION-RECOVERY.md). Pure apart from the injected ledger and steps. Relative imports only.

import { type WorkLedger, recordEvent } from './ledger.ts';
import { type FailureCategory, type Stage, type WorkItem, type WorkflowEvent, TransitionError, dueStage, isCaptureId, isOrderId, isStageRef, lastOrderCheck, orderMaySend } from './workflow.ts';

export type StepOutcome = { status: 'done'; ref: string } | { status: 'failed'; failure: FailureCategory } | { status: 'uncertain' };
/** What a lookup found: the earlier attempt did happen (with its reference), did not happen, or could not be checked. */
export type LookupOutcome = { status: 'done'; ref: string } | { status: 'not-done' } | { status: 'failed'; failure: FailureCategory };
export type ReconcileOutcome =
  | { status: 'captured'; captureId: string; amountPence: number; currency: 'GBP' }
  | { status: 'not-captured' }
  | { status: 'unknown' };

/** What sending the create request again found. `rejected`: PayPal refused it, so there is no order. */
export type OrderOutcome = { status: 'created'; orderId: string } | { status: 'rejected' } | { status: 'unknown' };

/** The side-effecting steps, injected. None of them may charge: reconcileCapture reads the outcome only. */
export type ProcessorSteps = {
  /** Sends the SAME create request again, with the same PayPal-Request-Id (orderRecovery.ts, T-098). */
  resendOrder(item: WorkItem): Promise<OrderOutcome>;
  reconcileCapture(item: WorkItem): Promise<ReconcileOutcome>;
  /** Whether the donor details of a checkout without an order were saved at all (T-099). Reads the temporary store only. */
  detailsHeld(item: WorkItem): Promise<'held' | 'never-saved' | 'unknown'>;
  record(item: WorkItem): Promise<StepOutcome>;
  /**
   * Writes the charity's failed/abandoned record for a payment that failed or was cancelled (#162: name, email and
   * optional phone only, never the address). Idempotent. No receipt, and never a capture or charge.
   */
  recordUnsuccessful(item: WorkItem): Promise<StepOutcome>;
  lookupRecord(item: WorkItem): Promise<LookupOutcome>;
  sendReceipt(item: WorkItem): Promise<StepOutcome>;
  lookupReceipt(item: WorkItem): Promise<LookupOutcome>;
};

export type ProcessOutcome =
  | 'done' // the step ran and succeeded
  | 'found-done' // the lookup found the earlier attempt had succeeded; nothing repeated
  | 'failed' // the step failed; retried on the schedule
  | 'uncertain' // the step may have happened; looked up next time
  | 'lookup-failed' // the lookup could not tell; looked up again next time
  | 'order-found' // the order's creation is settled: it exists, and nobody has been charged for it (T-098)
  | 'order-refused' // PayPal refused the order: the payment is marked failed, nobody was charged
  | 'order-unknown' // still can't tell; asked again at the next check
  | 'order-unresolved' // no more checks may be made: left for the owner
  | 'captured' // reconciliation found a verified capture
  | 'not-captured' // reconciliation found no capture: the payment is marked failed, nobody was charged
  | 'capture-unknown' // reconciliation could not tell yet; asked again on the next run
  | 'checkout-closed' // nothing was captured within the time limit: cancelled, nobody was charged (T-099)
  | 'checkout-unknown' // can't be closed yet; tried again within the hour
  | 'capture-wait' // a capture may still be in flight; not reconciled yet
  | 'needs-owner' // the stored state refused the outcome (for example a capture that does not match): left for the owner
  | 'skipped-held' // another worker holds the lease
  | 'not-due' // no longer due when re-read
  | 'error'; // the ledger could not store the change; tried again on the next run

export type ProcessSummary = {
  /** This run's random lease-holder id: opaque, safe to log. */
  worker: string;
  counts: Partial<Record<ProcessOutcome, number>>;
  results: { workRef: string; step: ReturnType<typeof dueStage>; outcome: ProcessOutcome }[];
  /** Stored items the ledger skipped because it can't read them: the count for an integration alert (T-100). */
  unreadable: number;
};

export type ProcessOptions = {
  ledger: WorkLedger;
  now: number;
  /**
   * Tests only: makes the lease-holder id. Leave it out in production. Each call of processDue takes a new random
   * id (`W-` plus 32 hex characters) and never accepts one from its caller or the scheduler, because the ledger
   * lets a lease holder renew its own lease (WorkLedger.claim): two overlapping runs sharing an id could both hold
   * the same item. A unique id per run makes the lease exclusive between runs.
   */
  newWorkerId?: () => string;
  /** Lease length. Must be longer than the slowest step (including its timeout), or another worker may take over. */
  leaseMs: number;
  /** At most this many items per run, to stay inside the scheduler's time limit. */
  limit: number;
  steps: ProcessorSteps;
  /**
   * A capture may still be in flight for this long after its last change; reconcile only after it, so a capture
   * that is still completing is never marked failed. Default 5 minutes, owner decision of 22 Dec 2026 (a Pages Function request ends long
   * before that).
   */
  captureGraceMs?: number;
};

export const DEFAULT_CAPTURE_GRACE_MS = 300_000;

/** A new, unguessable lease-holder id for one processor run. */
export function newWorkerId(): string {
  return `W-${crypto.randomUUID().replace(/-/g, '')}`;
}

const FAILURES: readonly FailureCategory[] = ['timeout', 'unavailable', 'rejected', 'invalid-response', 'misconfigured'];
const isFailure = (v: unknown): v is FailureCategory => FAILURES.includes(v as FailureCategory);

// Every answer from a step is untrusted. References must be opaque identifiers (isStageRef, isCaptureId in
// workflow.ts); free text, an email-like value or anything else that could hold donor data is never stored or
// logged. A malformed "done" or "captured" may still mean the work happened, so it counts as uncertain: never as
// confirmed success, and never as "not done" (which would repeat the step).

/** A step's answer, checked. A malformed "done" counts as uncertain. */
function checkStep(o: unknown): StepOutcome {
  const r = o as { status?: unknown; ref?: unknown; failure?: unknown } | null;
  if (r?.status === 'done') return isStageRef(r.ref) ? { status: 'done', ref: r.ref } : { status: 'uncertain' };
  if (r?.status === 'failed') return { status: 'failed', failure: isFailure(r.failure) ? r.failure : 'invalid-response' };
  return { status: 'uncertain' };
}

function checkLookup(o: unknown): LookupOutcome {
  const r = o as { status?: unknown; ref?: unknown; failure?: unknown } | null;
  if (r?.status === 'done') return isStageRef(r.ref) ? { status: 'done', ref: r.ref } : { status: 'failed', failure: 'invalid-response' };
  if (r?.status === 'not-done') return { status: 'not-done' };
  return { status: 'failed', failure: r?.status === 'failed' && isFailure(r.failure) ? r.failure : 'invalid-response' };
}

function checkReconcile(o: unknown): ReconcileOutcome {
  const r = o as { status?: unknown; captureId?: unknown; amountPence?: unknown; currency?: unknown } | null;
  if (r?.status === 'captured' && isCaptureId(r.captureId) && Number.isInteger(r.amountPence) && r.currency === 'GBP')
    return { status: 'captured', captureId: r.captureId, amountPence: r.amountPence as number, currency: 'GBP' };
  if (r?.status === 'not-captured') return { status: 'not-captured' };
  return { status: 'unknown' };
}

/** Anything but a well-formed answer means it still isn't known. */
function checkOrder(o: unknown): OrderOutcome {
  const r = o as { status?: unknown; orderId?: unknown } | null;
  if (r?.status === 'created' && isOrderId(r.orderId)) return { status: 'created', orderId: r.orderId };
  return { status: r?.status === 'rejected' ? 'rejected' : 'unknown' };
}

/** Runs a step; a thrown error counts as the service being unavailable (never its message, which may hold data). */
async function attempt<T>(run: () => Promise<T>, onThrow: T): Promise<T> {
  try {
    return await run();
  } catch {
    return onThrow;
  }
}

class StoreError extends Error {}

export async function processDue(options: ProcessOptions): Promise<ProcessSummary> {
  const { ledger, now, leaseMs, limit, steps } = options;
  const worker = (options.newWorkerId ?? newWorkerId)();
  if (typeof worker !== 'string' || worker.length === 0) throw new TypeError('invalid worker id');
  const grace = options.captureGraceMs ?? DEFAULT_CAPTURE_GRACE_MS;
  const summary: ProcessSummary = { worker, counts: {}, results: [], unreadable: 0 };
  const note = (workRef: string, step: ProcessSummary['results'][number]['step'], outcome: ProcessOutcome) => {
    summary.counts[outcome] = (summary.counts[outcome] ?? 0) + 1;
    summary.results.push({ workRef, step, outcome });
  };

  const listedItems = await ledger.due(now, limit);
  summary.unreadable = ledger.unreadable ?? 0;
  for (const listed of listedItems) {
    const workRef = listed.workRef;
    const claim = await ledger.claim(workRef, worker, leaseMs);
    if (!claim.ok) {
      note(workRef, null, claim.reason === 'held' ? 'skipped-held' : 'not-due');
      continue;
    }
    let step: ReturnType<typeof dueStage> = null;
    try {
      const item = await ledger.get(workRef);
      step = item ? dueStage(item, now) : null;
      if (!item || step === null) {
        note(workRef, step, 'not-due');
        continue;
      }
      const record = async (event: WorkflowEvent): Promise<WorkItem> => {
        const r = await recordEvent(ledger, workRef, event, now);
        if (!r.ok) throw new StoreError(r.reason);
        return r.item;
      };
      const outcome =
        step === 'reconcile-order'
          ? await reconcileOrder(item, steps, now, record)
          : step === 'reconcile-capture'
            ? await reconcile(item, steps, now, grace, record)
            : step === 'close-checkout'
              ? await closeCheckout(item, steps, record)
              : await runStage(item, step, steps, record);
      note(workRef, step, outcome);
    } catch (error) {
      if (error instanceof StoreError) note(workRef, step, 'error');
      else if (error instanceof TransitionError) note(workRef, step, 'needs-owner');
      else throw error;
    } finally {
      await ledger.release(workRef, worker);
    }
  }
  return summary;
}

async function reconcileOrder(item: WorkItem, steps: ProcessorSteps, now: number, record: (e: WorkflowEvent) => Promise<WorkItem>): Promise<ProcessOutcome> {
  // PayPal may have forgotten the request's id: sending it again could create a second order. Ask nothing.
  const found = orderMaySend(item, now) ? checkOrder(await attempt(() => steps.resendOrder(item), { status: 'unknown' })) : ({ status: 'unknown' } as const);
  if (found.status === 'created') {
    await record({ type: 'order-created', orderId: found.orderId });
    return 'order-found';
  }
  if (found.status === 'rejected') {
    await record({ type: 'payment-failed' });
    return 'order-refused';
  }
  const last = lastOrderCheck(item, now);
  await record({ type: last ? 'order-unresolved' : 'order-check-failed' });
  return last ? 'order-unresolved' : 'order-unknown';
}

async function reconcile(
  item: WorkItem,
  steps: ProcessorSteps,
  now: number,
  grace: number,
  record: (e: WorkflowEvent) => Promise<WorkItem>,
): Promise<ProcessOutcome> {
  if (now - item.updatedAt < grace) return 'capture-wait';
  const found = checkReconcile(await attempt(() => steps.reconcileCapture(item), { status: 'unknown' }));
  if (found.status === 'unknown') return 'capture-unknown';
  if (found.status === 'not-captured') {
    await record({ type: 'payment-failed' });
    return 'not-captured';
  }
  // A capture whose amount, currency or id does not match is refused by the workflow (TransitionError): needs-owner.
  await record({ type: 'capture-verified', captureId: found.captureId, amountPence: found.amountPence, currency: found.currency });
  return 'captured';
}

async function closeCheckout(item: WorkItem, steps: ProcessorSteps, record: (e: WorkflowEvent) => Promise<WorkItem>): Promise<ProcessOutcome> {
  if (!item.payment.orderId) {
    // No order id was ever stored, so none reached the donor and nothing can have been charged. There is nothing to ask PayPal about.
    const held = item.payloadRef === null ? 'never-saved' : await attempt(() => steps.detailsHeld(item), 'unknown');
    if (held !== 'held' && held !== 'never-saved') return 'checkout-unknown';
    await record(held === 'held' ? { type: 'payment-cancelled' } : { type: 'payment-cancelled', detailsHeld: false });
    return 'checkout-closed';
  }
  const found = checkReconcile(await attempt(() => steps.reconcileCapture(item), { status: 'unknown' }));
  if (found.status === 'unknown') return 'checkout-unknown';
  if (found.status === 'not-captured') {
    await record({ type: 'payment-cancelled' });
    return 'checkout-closed';
  }
  await record({ type: 'capture-verified', captureId: found.captureId, amountPence: found.amountPence, currency: found.currency });
  return 'captured';
}

async function runStage(item: WorkItem, stage: Stage, steps: ProcessorSteps, record: (e: WorkflowEvent) => Promise<WorkItem>): Promise<ProcessOutcome> {
  // A failed or cancelled payment's recording stage writes the unsuccessful record instead (never a receipt).
  const record_ = item.payment.state === 'captured' ? steps.record.bind(steps) : steps.recordUnsuccessful.bind(steps);
  const run = stage === 'recording' ? record_ : steps.sendReceipt.bind(steps);
  const lookup = stage === 'recording' ? steps.lookupRecord.bind(steps) : steps.lookupReceipt.bind(steps);
  let current = item;

  // Uncertain, or abandoned in-progress by a worker whose lease expired: look it up before repeating anything.
  if (current[stage].state === 'uncertain' || current[stage].state === 'in-progress') {
    const found = checkLookup(await attempt(() => lookup(current), { status: 'failed', failure: 'unavailable' } as LookupOutcome));
    if (found.status === 'done') {
      await record({ type: 'stage-done', stage, ref: found.ref });
      return 'found-done';
    }
    if (found.status === 'failed') {
      await record({ type: 'stage-lookup-failed', stage, failure: found.failure });
      return 'lookup-failed';
    }
  }

  current = await record({ type: 'stage-started', stage });
  const result = checkStep(await attempt(() => run(current), { status: 'failed', failure: 'unavailable' } as StepOutcome));
  if (result.status === 'done') {
    await record({ type: 'stage-done', stage, ref: result.ref });
    return 'done';
  }
  if (result.status === 'failed') {
    await record({ type: 'stage-failed', stage, failure: result.failure });
    return 'failed';
  }
  await record({ type: 'stage-uncertain', stage });
  return 'uncertain';
}
