// T-086 (#160): the storage contract for donation work items. Cloudflare code depends on this interface only, so
// the store can be the charity's Google Workspace (the Apps Script adapter in appsScriptLedger.ts) in trial and production, an
// in-memory ledger in tests, and something else after platform extraction, without changing the workflow rules.
//
// Guarantees every adapter must give (checked by ledgerContract in tests/unit/donation-ledger.test.mjs):
// - create is idempotent on workRef: a repeated create returns the stored item, never a second one;
// - update is compare-and-set on version: a stale writer gets a conflict, never a lost update;
// - claim gives one worker an exclusive, expiring lease; an expired lease (a crashed worker) can be taken over. Only the
//   ledger's own clock decides when a lease ends, never the caller's (T-103, #195);
// - due lists unfinished items whose next step is due, oldest first, and never drops an item;
// - settled lists finished items whose temporary details still have to be removed (T-096).
// Work items are PII-free (workflow.ts). Relative imports only.

import { type WorkItem, type WorkflowEvent, type AuditEntry, applyEvent, dueStage, removalDue, workflowComplete } from './workflow.ts';

export type UpdateResult = { ok: true; item: WorkItem } | { ok: false; reason: 'conflict' | 'not-found' };
export type ClaimResult = { ok: true; leaseUntil: number } | { ok: false; reason: 'held' | 'not-found' };

export interface WorkLedger {
  /** Stores a new item; if one with the same workRef exists, returns that one unchanged (created: false). */
  create(item: WorkItem): Promise<{ item: WorkItem; created: boolean }>;
  get(workRef: string): Promise<WorkItem | null>;
  /** Replaces the item only if the stored version still equals expectedVersion. */
  update(workRef: string, expectedVersion: number, next: WorkItem): Promise<UpdateResult>;
  /** Exclusive lease for one worker, for leaseMs from now by the ledger's clock. Re-claiming by the same worker extends it. */
  claim(workRef: string, worker: string, leaseMs: number): Promise<ClaimResult>;
  release(workRef: string, worker: string): Promise<void>;
  /**
   * Unfinished items with work due at `now`, oldest first, at most `limit`. `now` is the caller's time because the retry
   * times it is compared with were written by callers. It only lists: the lease decides who may act (T-103).
   * `start` begins the list that many items on, wrapping round to the oldest, so items past the first `limit` can be
   * reached too (T-096).
   */
  due(now: number, limit: number, start?: number): Promise<WorkItem[]>;
  /** Finished items whose temporary details are still to be removed at `now`, oldest first, at most `limit` (T-096). `start` as for due. */
  settled(now: number, limit: number, start?: number): Promise<WorkItem[]>;
  /** Stored items the last `due` skipped because they can't be read (T-100). Absent when a ledger can't have any. */
  readonly unreadable?: number;
}

/** Reference implementation: the semantics every adapter must match. Used in tests and local development only. */
export class MemoryLedger implements WorkLedger {
  private readonly items = new Map<string, WorkItem>();
  private readonly leases = new Map<string, { worker: string; until: number }>();
  private readonly clock: () => number;

  constructor(clock: () => number = Date.now) {
    this.clock = clock;
  }

  async create(item: WorkItem) {
    const existing = this.items.get(item.workRef);
    if (existing) return { item: structuredClone(existing), created: false };
    this.items.set(item.workRef, structuredClone(item));
    return { item: structuredClone(item), created: true };
  }

  async get(workRef: string) {
    const item = this.items.get(workRef);
    return item ? structuredClone(item) : null;
  }

  async update(workRef: string, expectedVersion: number, next: WorkItem): Promise<UpdateResult> {
    const current = this.items.get(workRef);
    if (!current) return { ok: false, reason: 'not-found' };
    if (current.version !== expectedVersion || next.workRef !== workRef) return { ok: false, reason: 'conflict' };
    this.items.set(workRef, structuredClone(next));
    return { ok: true, item: structuredClone(next) };
  }

  async claim(workRef: string, worker: string, leaseMs: number): Promise<ClaimResult> {
    const now = this.clock();
    if (!this.items.has(workRef)) return { ok: false, reason: 'not-found' };
    const lease = this.leases.get(workRef);
    if (lease && lease.worker !== worker && lease.until > now) return { ok: false, reason: 'held' };
    const until = now + leaseMs;
    this.leases.set(workRef, { worker, until });
    return { ok: true, leaseUntil: until };
  }

  async release(workRef: string, worker: string) {
    if (this.leases.get(workRef)?.worker === worker) this.leases.delete(workRef);
  }

  async due(now: number, limit: number, start = 0) {
    return this.list((item) => !workflowComplete(item) && dueStage(item, now) !== null, limit, start);
  }

  async settled(now: number, limit: number, start = 0) {
    return this.list((item) => removalDue(item, now), limit, start);
  }

  private list(wanted: (item: WorkItem) => boolean, limit: number, start: number) {
    const all = [...this.items.values()].filter(wanted).sort((a, b) => a.createdAt - b.createdAt || a.workRef.localeCompare(b.workRef));
    const from = all.length ? start % all.length : 0;
    return [...all.slice(from), ...all.slice(0, from)].slice(0, limit).map((item) => structuredClone(item));
  }
}

export type RecordResult = { ok: true; item: WorkItem; changed: boolean } | { ok: false; reason: 'not-found' | 'conflict' };

/**
 * Applies an event and stores the result atomically: read, apply, compare-and-set, re-reading on a conflict
 * (at most `attempts` times). An event already reflected is a no-op (changed: false). A transition the workflow
 * refuses throws TransitionError, so callers never store an impossible state.
 */
export async function recordEvent(
  ledger: WorkLedger,
  workRef: string,
  event: WorkflowEvent,
  now: number,
  actor: AuditEntry['actor'] = 'system',
  attempts = 5,
): Promise<RecordResult> {
  for (let i = 0; i < attempts; i++) {
    const current = await ledger.get(workRef);
    if (!current) return { ok: false, reason: 'not-found' };
    const next = applyEvent(current, event, now, actor);
    if (next === current) return { ok: true, item: current, changed: false };
    const stored = await ledger.update(workRef, current.version, next);
    if (stored.ok) return { ok: true, item: stored.item, changed: true };
    if (stored.reason === 'not-found') return { ok: false, reason: 'not-found' };
  }
  return { ok: false, reason: 'conflict' };
}
