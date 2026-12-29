// T-091 (#165): owner-controlled recovery for donation work items that keep failing.
//
// - resolveManually settles one unsettled stage by hand (a captured payment's recording or receipt, or an unsuccessful
//   payment's failed/abandoned record), with a reason from a fixed list of
//   codes (no free text, so no personal data can enter the audit). It closes the delivery work item's stage only:
//   it never deletes the item, never changes the payment, and never touches the charity's permanent Sheet record.
// - replayStage makes a failed, unsettled stage due now instead of at its scheduled retry. Only that stage; never
//   the payment, and never a stage that is already done.
// - closeUnresolvedOrder ends an item whose PayPal order could never be confirmed (T-098). Nobody can have been charged:
//   the donor never got an order to approve.
// - recoveryView lists the items in the recovery (DLQ) view as PII-free rows.
//
// Both actions take the item's lease under a new random id each time, so they cannot run while the processor or
// another owner action is working on the same item. Who the
// owner is (authentication of the recovery view) is decided by the caller; these functions refuse any other actor.
// Relative imports only.

import { type WorkLedger, recordEvent } from './ledger.ts';
import {
  type FailureCategory,
  type ResolutionReason,
  type Stage,
  type StageState,
  type WorkItem,
  TransitionError,
  inRecovery,
  isResolutionReason,
  manuallyResolvable,
  reasonFits,
} from './workflow.ts';

export { RESOLUTION_REASONS, type ResolutionReason } from './workflow.ts';

export type RecoveryResult =
  | { ok: true; item: WorkItem }
  | { ok: false; reason: 'not-owner' | 'invalid-stage' | 'invalid-reason' | 'not-found' | 'busy' | 'not-allowed' | 'conflict' };

type ItemInput = { ledger: WorkLedger; workRef: string; actor: unknown; now: number; leaseMs?: number };
type ActionInput = ItemInput & { stage: unknown };

const DEFAULT_LEASE_MS = 60_000;
const isStage = (v: unknown): v is Stage => v === 'recording' || v === 'receipt';

/**
 * A new, unguessable lease holder for each action. The ledger lets a holder renew its own lease, so two overlapping
 * actions sharing an id could both work on one item. It says nothing about who is asking: `actor` is checked first.
 */
function newLeaseHolder(): string {
  return `R-${crypto.randomUUID().replace(/-/g, '')}`;
}

async function underLease(input: ActionInput, act: (stage: Stage) => Promise<RecoveryResult>): Promise<RecoveryResult> {
  if (input.actor !== 'owner') return { ok: false, reason: 'not-owner' };
  if (!isStage(input.stage)) return { ok: false, reason: 'invalid-stage' };
  const stage = input.stage;
  return withLease(input, () => act(stage));
}

async function withLease(input: ItemInput, act: () => Promise<RecoveryResult>): Promise<RecoveryResult> {
  const holder = newLeaseHolder();
  const claim = await input.ledger.claim(input.workRef, holder, input.leaseMs ?? DEFAULT_LEASE_MS);
  if (!claim.ok) return { ok: false, reason: claim.reason === 'held' ? 'busy' : 'not-found' };
  try {
    return await act();
  } catch (error) {
    if (error instanceof TransitionError) return { ok: false, reason: 'not-allowed' };
    throw error;
  } finally {
    await input.ledger.release(input.workRef, holder);
  }
}

/**
 * Settles `stage` by hand. Owner only; needs a captured payment (or, for the recording, a failed or cancelled one), an
 * unsettled stage that has started at least once (a stage that is due but never attempted is refused), and a reason
 * code that fits the stage (for example `receipt-sent-manually` only for the receipt).
 */
export async function resolveManually(input: ActionInput & { reason: unknown }): Promise<RecoveryResult> {
  if (input.actor !== 'owner') return { ok: false, reason: 'not-owner' };
  if (!isResolutionReason(input.reason)) return { ok: false, reason: 'invalid-reason' };
  if (isStage(input.stage) && !reasonFits(input.reason, input.stage)) return { ok: false, reason: 'invalid-reason' };
  const reason: ResolutionReason = input.reason;
  return underLease(input, async (stage) => {
    const current = await input.ledger.get(input.workRef);
    if (!current) return { ok: false, reason: 'not-found' };
    if (!manuallyResolvable(current, stage)) return { ok: false, reason: 'not-allowed' };
    const r = await recordEvent(input.ledger, input.workRef, { type: 'stage-resolved-manually', stage, reason }, input.now, 'owner');
    return r.ok ? { ok: true, item: r.item } : { ok: false, reason: r.reason };
  });
}

/** Makes a failed, unsettled stage due now. Owner only, and always audited, also when the stage was already due. The payment and any settled stage are never touched. */
export async function replayStage(input: ActionInput): Promise<RecoveryResult> {
  return underLease(input, async (stage) => {
    const r = await recordEvent(input.ledger, input.workRef, { type: 'stage-replay-requested', stage }, input.now, 'owner');
    return r.ok ? { ok: true, item: r.item } : { ok: false, reason: r.reason };
  });
}

/** Closes an item whose order stayed unknown. Owner only. It becomes a cancelled payment, so its abandoned record is due. */
export async function closeUnresolvedOrder(input: ItemInput): Promise<RecoveryResult> {
  if (input.actor !== 'owner') return { ok: false, reason: 'not-owner' };
  return withLease(input, async () => {
    const current = await input.ledger.get(input.workRef);
    if (!current) return { ok: false, reason: 'not-found' };
    if (current.payment.state !== 'order-unresolved') return { ok: false, reason: 'not-allowed' };
    const r = await recordEvent(input.ledger, input.workRef, { type: 'payment-cancelled' }, input.now, 'owner');
    return r.ok ? { ok: true, item: r.item } : { ok: false, reason: r.reason };
  });
}

export type RecoveryRow = {
  workRef: string;
  /** `order`: the PayPal order could not be confirmed (T-098). */
  stage: Stage | 'order';
  state: StageState | 'order-unresolved';
  failure: FailureCategory | null;
  attempts: number;
  /** ISO timestamps. */
  nextAttemptAt: string | null;
  updatedAt: string;
};

/** PII-free rows for the recovery (DLQ) view: every failed, unsettled stage, oldest item first. */
export function recoveryView(items: readonly WorkItem[]): RecoveryRow[] {
  const rows: RecoveryRow[] = [];
  for (const item of [...items].sort((a, b) => a.createdAt - b.createdAt || a.workRef.localeCompare(b.workRef))) {
    if (!inRecovery(item)) continue;
    if (item.payment.state === 'order-unresolved') {
      const attempts = item.audit.filter((e) => e.event === 'order-check-failed' || e.event === 'order-unresolved').length;
      rows.push({ workRef: item.workRef, stage: 'order', state: 'order-unresolved', failure: null, attempts, nextAttemptAt: null, updatedAt: new Date(item.updatedAt).toISOString() });
    }
    for (const stage of ['recording', 'receipt'] as const) {
      const s = item[stage];
      if (s.attempts === 0 || s.state === 'done' || s.state === 'manual') continue;
      rows.push({
        workRef: item.workRef,
        stage,
        state: s.state,
        failure: s.lastFailure,
        attempts: s.attempts,
        nextAttemptAt: s.nextAttemptAt === null ? null : new Date(s.nextAttemptAt).toISOString(),
        updatedAt: new Date(item.updatedAt).toISOString(),
      });
    }
  }
  return rows;
}
