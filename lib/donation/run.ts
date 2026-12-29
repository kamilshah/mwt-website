// T-096 (#188): one scheduled run. It does one piece of work and says whether there may be more, so the scheduler can call
// again. One, because a call has a fixed budget of outgoing requests (docs/DONATION-RECOVERY.md, "The scheduler").
// The item is picked at random, and each list starts at a random position, so items that keep failing can't hold up the
// rest, however many of them there are.
// The result holds opaque references and fixed codes only, so it is safe to log. Relative imports only.

import type { WorkLedger } from './ledger.ts';
import { type ProcessOutcome, type ProcessorSteps, DEFAULT_CAPTURE_GRACE_MS, processDue } from './processor.ts';
import { type WorkItem, dueStage, inHourlySlot } from './workflow.ts';

/** Waiting items looked at in one run: the most the ledger lists at once. */
export const RUN_LIST_LIMIT = 50;
/** Longer than the slowest item: at most 11 calls to the scripts, each stopped after 25 seconds. */
export const RUN_LEASE_MS = 300_000;

export type RunResult = {
  /** Null when nothing was waiting. */
  did: { workRef: string; step: string; outcome: ProcessOutcome | 'removed' | 'kept' } | null;
  /** Stored items the ledger can't read (for an integration alert, T-100). */
  unreadable: number;
  /** True when this run moved something on, or something else is or may be waiting. */
  more: boolean;
};

export type RunOptions = {
  ledger: WorkLedger;
  steps: ProcessorSteps;
  /** Removes a finished item's temporary details, through the store's own guard. True when they are gone. */
  removeDetails: (item: WorkItem) => Promise<boolean>;
  now: number;
  /** From 0 up to, not including, 1. */
  random: () => number;
};

/** Outcomes that can leave the same item with a next step due at once. */
const MOVED_ON: readonly ProcessOutcome[] = ['done', 'found-done', 'captured', 'not-captured', 'order-refused', 'checkout-closed'];

/** A capture check has no retry time of its own: it waits for the grace period, then, after an hour, is tried only in the first five minutes of each hour. */
function ready(item: WorkItem, now: number): boolean {
  if (dueStage(item, now) !== 'reconcile-capture') return true;
  return now - item.updatedAt >= DEFAULT_CAPTURE_GRACE_MS && inHourlySlot(item, now);
}

export async function runOnce(options: RunOptions): Promise<RunResult> {
  const { ledger, steps, now } = options;
  const start = Math.floor(options.random() * 2 ** 31);
  const dueList = await ledger.due(now, RUN_LIST_LIMIT, start);
  const due = dueList.filter((item) => ready(item, now));
  const unreadable = ledger.unreadable ?? 0;
  const settled = await ledger.settled(now, RUN_LIST_LIMIT, start);
  const full = dueList.length >= RUN_LIST_LIMIT || settled.length >= RUN_LIST_LIMIT; // so there may be more than was listed
  const waiting = due.length + settled.length;
  if (waiting === 0) return { did: null, unreadable, more: full };
  const at = Math.min(Math.floor(options.random() * waiting), waiting - 1);

  if (at >= due.length) {
    const item = settled[at - due.length];
    const gone = await options.removeDetails(item);
    return { did: { workRef: item.workRef, step: 'details', outcome: gone ? 'removed' : 'kept' }, unreadable, more: gone || waiting > 1 || full };
  }

  const item = due[at];
  const only: WorkLedger = {
    create: (i) => ledger.create(i),
    get: (ref) => ledger.get(ref),
    update: (ref, version, next) => ledger.update(ref, version, next),
    claim: (...args) => ledger.claim(...args),
    release: (ref, worker) => ledger.release(ref, worker),
    settled: (t, limit, from) => ledger.settled(t, limit, from),
    due: async () => [item],
  };
  const { results } = await processDue({ ledger: only, now, leaseMs: RUN_LEASE_MS, limit: 1, steps });
  const { step, outcome } = results[0];
  return { did: { workRef: item.workRef, step: step ?? 'none', outcome }, unreadable, more: MOVED_ON.includes(outcome) || waiting > 1 || full };
}
