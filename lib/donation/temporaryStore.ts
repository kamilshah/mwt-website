// T-102 (#194, OD-3): the contract for the short-lived store of donor details, and the rules for deleting from it.
// Donation code depends on this interface only, so the store can be Cloudflare D1 (d1Store.ts) here and something
// else after platform extraction. The charity's own Sheets stay the only permanent record.
//
// Rules every adapter must follow (owner decisions, #150, 23 and 28 December 2026):
// - save stores once and never overwrites; removed details are never stored again under the same reference.
// - remove asks the settlement gate first, and refuses until nothing still needs the details.
// - Passing the expiry date never deletes anything. It puts the details on the overdue list, for the owner.
// - Results hold opaque references and fixed codes only. Nothing here logs.
// Relative imports only, so Node can run it in tests and Cloudflare can run it in a function.

import { type WorkLedger, recordEvent } from './ledger.ts';
import type { LookupOutcome } from './processor.ts';
import { type WorkItem, isWorkRef, workflowComplete } from './workflow.ts';

/** The date to settle by: 30 days after the details were saved (owner, 28 December 2026). A reminder, not a deletion. */
export const SETTLE_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;

/** The two opaque references that name one stored record. Both must match. */
export type DetailsRef = { workRef: string; payloadRef: string };

const PAYLOAD_REF_RE = /^DP-[0-9a-f]{16}$/;

/** A new opaque reference for stored details, e.g. DP-1a2b3c4d5e6f7a8b. */
export function newPayloadRef(): string {
  return `DP-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function isDetailsRef(ref: DetailsRef): boolean {
  return isWorkRef(ref.workRef) && typeof ref.payloadRef === 'string' && PAYLOAD_REF_RE.test(ref.payloadRef);
}

export type SaveResult =
  | { status: 'saved' }
  /** Already held under these references. The first contents are kept, and may differ from the ones just offered. */
  | { status: 'exists' }
  | { status: 'refused'; reason: 'removed' | 'conflict' | 'invalid' }
  /** The store didn't answer, so the details may or may not be held. Read them back before going on. */
  | { status: 'uncertain' };

export type ReadResult<T> =
  | { status: 'found'; contents: T }
  | { status: 'missing' }
  | { status: 'removed' }
  /** unreadable: the key is wrong or gone, or the record was altered or moved to another reference. */
  | { status: 'failed'; reason: 'unavailable' | 'unreadable' };

/** Why details may not be removed yet. */
export type KeepReason = 'no-work-item' | 'workflow-incomplete' | 'not-recorded' | 'not-confirmed';
export type RemoveResult = { status: 'removed' } | { status: 'kept'; reason: KeepReason | 'not-found' | 'unavailable' };

export type OverdueDetails = DetailsRef & { expiresAt: number };

export interface TemporaryStore<T> {
  save(ref: DetailsRef, contents: T, now: number): Promise<SaveResult>;
  read(ref: DetailsRef): Promise<ReadResult<T>>;
  /** Removes the details for good, only when the settlement gate allows it. Safe to repeat. */
  remove(ref: DetailsRef, now: number): Promise<RemoveResult>;
  /** Details still held past their date, oldest first. References and dates only. Throws if the store can't answer. */
  overdue(now: number, limit: number): Promise<OverdueDetails[]>;
}

/** Decides whether nothing needs the details any more: null when they may go, or why they must stay. */
export type SettlementGate = (ref: DetailsRef) => Promise<KeepReason | null>;

/** The number of stages the owner settled by hand must not exceed the owner's own entries in the audit. */
function manualStagesAudited(item: WorkItem): boolean {
  const manual = [item.recording, item.receipt].filter((s) => s.state === 'manual').length;
  return item.audit.filter((a) => a.event === 'stage-resolved-manually' && a.actor === 'owner').length >= manual;
}

/**
 * The gate for a donation. It reads the stored work item afresh and allows removal only when:
 * - the work item names these details, and its workflow is complete (for a paid donation, the recording and the
 *   receipt are both settled; for a failed or cancelled payment, its record is);
 * - the permanent record is confirmed by looking it up in the charity's Sheet, every line of it, or the owner
 *   settled the recording by hand and the audit shows it.
 * A lookup that can't tell keeps the details.
 */
export function donationSettlementGate(deps: {
  ledger: Pick<WorkLedger, 'get'>;
  lookupRecord: (item: WorkItem) => Promise<LookupOutcome>;
}): SettlementGate {
  return async (ref) => {
    const item = await deps.ledger.get(ref.workRef);
    if (!item || item.payloadRef !== ref.payloadRef) return 'no-work-item';
    if (!workflowComplete(item) || !manualStagesAudited(item)) return 'workflow-incomplete';
    if (item.recording.state === 'manual') return null;
    const recorded = await deps.lookupRecord(item);
    if (recorded.status === 'done') return null;
    return recorded.status === 'not-done' ? 'not-recorded' : 'not-confirmed';
  };
}

/**
 * Removes one donation's details and then notes it on the work item. The order matters: if the note fails, the
 * details are already gone, and repeating this adds the note.
 */
export async function removeSettledDetails<T>(args: {
  store: Pick<TemporaryStore<T>, 'remove'>;
  ledger: WorkLedger;
  ref: DetailsRef;
  now: number;
}): Promise<RemoveResult> {
  const { store, ledger, ref, now } = args;
  const removed = await store.remove(ref, now);
  if (removed.status === 'removed') await recordEvent(ledger, ref.workRef, { type: 'payload-removed' }, now);
  return removed;
}

export type OverdueReport = OverdueDetails & { result: RemoveResult };

/**
 * The clean-up step: goes through details held past their date. Settled ones are removed. The rest are kept and
 * reported by reference, so the owner can settle them; they are never removed just because of their age.
 */
export async function reviewOverdueDetails<T>(args: {
  store: Pick<TemporaryStore<T>, 'remove' | 'overdue'>;
  ledger: WorkLedger;
  now: number;
  limit: number;
}): Promise<OverdueReport[]> {
  const { store, ledger, now, limit } = args;
  const reports: OverdueReport[] = [];
  for (const { workRef, payloadRef, expiresAt } of await store.overdue(now, limit)) {
    let result: RemoveResult;
    try {
      result = await removeSettledDetails({ store, ledger, ref: { workRef, payloadRef }, now });
    } catch {
      result = { status: 'kept', reason: 'unavailable' }; // reported again on the next run
    }
    reports.push({ workRef, payloadRef, expiresAt, result });
  }
  return reports;
}
