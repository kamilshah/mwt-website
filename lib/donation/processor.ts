// T-091 (#165): the due-work processor. One run lists the work that is due, and for each item takes the lease,
// re-reads it and does exactly the one step that is due (dueStage), recording every change through recordEvent.
//
// Safety rules (#121, #165):
// - It never charges anyone. It has no capture step: capture reconciliation only asks PayPal what already happened.
// - Only the due stage runs. A recorded donation is never recorded again to repair a failed receipt.
// - An uncertain stage (a timeout, or a worker that died mid-step) is looked up first, and the step runs again only
//   when the lookup says it was not done.
// - Nothing is ever discarded: a stage that keeps failing is retried on the agreed schedule until it succeeds or the
//   owner resolves it (recovery.ts).
// - The summary it returns holds opaque work references and fixed codes only, so it is safe to log.
//
// The scheduler that calls it (an Apps Script time-driven trigger, or a Pages Function it invokes) is planned: see
// docs/DONATION-RECOVERY.md. Pure apart from the injected ledger and steps. Relative imports only.

import { type WorkLedger, recordEvent } from './ledger.ts';
import { type FailureCategory, type Stage, type WorkItem, type WorkflowEvent, TransitionError, dueStage } from './workflow.ts';

export type StepOutcome = { status: 'done'; ref: string } | { status: 'failed'; failure: FailureCategory } | { status: 'uncertain' };
/** What a lookup found: the earlier attempt did happen (with its reference), did not happen, or could not be checked. */
export type LookupOutcome = { status: 'done'; ref: string } | { status: 'not-done' } | { status: 'failed'; failure: FailureCategory };
export type ReconcileOutcome =
  | { status: 'captured'; captureId: string; amountPence: number; currency: 'GBP' }
  | { status: 'not-captured' }
  | { status: 'unknown' };

/** The side-effecting steps, injected. None of them may charge: reconcileCapture reads the outcome only. */
export type ProcessorSteps = {
  reconcileCapture(item: WorkItem): Promise<ReconcileOutcome>;
  record(item: WorkItem): Promise<StepOutcome>;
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
  | 'captured' // reconciliation found a verified capture
  | 'not-captured' // reconciliation found no capture: the payment is marked failed, nobody was charged
  | 'capture-unknown' // reconciliation could not tell yet; asked again on the next run
  | 'capture-wait' // a capture may still be in flight; not reconciled yet
  | 'needs-owner' // the stored state refused the outcome (for example a capture that does not match): left for the owner
  | 'skipped-held' // another worker holds the lease
  | 'not-due' // no longer due when re-read
  | 'error'; // the ledger could not store the change; tried again on the next run

export type ProcessSummary = {
  counts: Partial<Record<ProcessOutcome, number>>;
  results: { workRef: string; step: Stage | 'reconcile-capture' | null; outcome: ProcessOutcome }[];
};

export type ProcessOptions = {
  ledger: WorkLedger;
  now: number;
  /** Opaque name of this run (for the lease); never personal data. */
  worker: string;
  /** Lease length. Must be longer than the slowest step (including its timeout), or another worker may take over. */
  leaseMs: number;
  /** At most this many items per run, to stay inside the scheduler's time limit. */
  limit: number;
  steps: ProcessorSteps;
  /**
   * A capture may still be in flight for this long after its last change; reconcile only after it, so a capture
   * that is still completing is never marked failed. PROPOSED default 5 minutes (a Pages Function request ends long
   * before that).
   */
  captureGraceMs?: number;
};

export const DEFAULT_CAPTURE_GRACE_MS = 300_000;

const FAILURES: readonly FailureCategory[] = ['timeout', 'unavailable', 'rejected', 'invalid-response', 'misconfigured'];
const isRef = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const isFailure = (v: unknown): v is FailureCategory => FAILURES.includes(v as FailureCategory);

/** A step's answer, checked. A malformed "done" may still mean the work happened, so it counts as uncertain. */
function checkStep(o: unknown): StepOutcome {
  const r = o as { status?: unknown; ref?: unknown; failure?: unknown } | null;
  if (r?.status === 'done') return isRef(r.ref) ? { status: 'done', ref: r.ref } : { status: 'uncertain' };
  if (r?.status === 'failed') return { status: 'failed', failure: isFailure(r.failure) ? r.failure : 'invalid-response' };
  return { status: 'uncertain' };
}

function checkLookup(o: unknown): LookupOutcome {
  const r = o as { status?: unknown; ref?: unknown; failure?: unknown } | null;
  if (r?.status === 'done' && isRef(r.ref)) return { status: 'done', ref: r.ref };
  if (r?.status === 'not-done') return { status: 'not-done' };
  return { status: 'failed', failure: r?.status === 'failed' && isFailure(r.failure) ? r.failure : 'invalid-response' };
}

function checkReconcile(o: unknown): ReconcileOutcome {
  const r = o as { status?: unknown; captureId?: unknown; amountPence?: unknown; currency?: unknown } | null;
  if (r?.status === 'captured' && isRef(r.captureId) && Number.isInteger(r.amountPence) && r.currency === 'GBP')
    return { status: 'captured', captureId: r.captureId, amountPence: r.amountPence as number, currency: 'GBP' };
  if (r?.status === 'not-captured') return { status: 'not-captured' };
  return { status: 'unknown' };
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
  const { ledger, now, worker, leaseMs, limit, steps } = options;
  const grace = options.captureGraceMs ?? DEFAULT_CAPTURE_GRACE_MS;
  const summary: ProcessSummary = { counts: {}, results: [] };
  const note = (workRef: string, step: ProcessSummary['results'][number]['step'], outcome: ProcessOutcome) => {
    summary.counts[outcome] = (summary.counts[outcome] ?? 0) + 1;
    summary.results.push({ workRef, step, outcome });
  };

  for (const listed of await ledger.due(now, limit)) {
    const workRef = listed.workRef;
    const claim = await ledger.claim(workRef, worker, leaseMs, now);
    if (!claim.ok) {
      note(workRef, null, claim.reason === 'held' ? 'skipped-held' : 'not-due');
      continue;
    }
    let step: Stage | 'reconcile-capture' | null = null;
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
      const outcome = step === 'reconcile-capture' ? await reconcile(item, steps, now, grace, record) : await runStage(item, step, steps, record);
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

async function runStage(item: WorkItem, stage: Stage, steps: ProcessorSteps, record: (e: WorkflowEvent) => Promise<WorkItem>): Promise<ProcessOutcome> {
  const run = stage === 'recording' ? steps.record.bind(steps) : steps.sendReceipt.bind(steps);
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
