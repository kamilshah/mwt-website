// T-086 (#160): the WorkLedger adapter for the charity's own donations Sheet. Each operation is one HMAC-signed
// POST to the Apps Script web app in integrations/google-sheet/Donations.gs (the same scheme as the Gift Aid
// Sheet: lib/contact/sheet.ts signRecord, 5-minute freshness). The script runs every operation under its script
// lock, which gives the compare-and-set and leases a single writer.
//
// Not configured → { status: 'off' }, so callers fail closed. Any transport or script failure throws a
// DonationScriptError with a fixed failure category and whether the call may have taken effect (`uncertain`),
// so the workflow looks up before repeating. Nothing here logs, and errors never carry a request or response body.
// Relative imports only, so Node can run it in tests and Cloudflare can run it in a function.

import { signRecord } from '../contact/sheet.ts';
import type { AlertBackup } from './alertRouting.ts';
import type { ClaimResult, UpdateResult, WorkLedger } from './ledger.ts';
import type { FailureCategory, WorkItem } from './workflow.ts';

export type DonationScriptEnv = {
  /** Apps Script web app URL for the donations Sheet (https://script.google.com/…/exec). Off when unset. */
  DONATION_LEDGER_URL?: string;
  /** Long random value, also stored as WEBHOOK_SECRET in the donations Apps Script. */
  DONATION_LEDGER_SECRET?: string;
};

export type DonationScriptFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string; redirect: 'follow'; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export type DonationScriptOptions = {
  now?: () => number;
  /** Abort a call after this long (default DEFAULT_TIMEOUT_MS, 25 s); an aborted call is uncertain. */
  timeoutMs?: number;
  requestId?: () => string;
};

/** A failed call to the donations script. `uncertain`: it may have taken effect, so look up before repeating. */
export class DonationScriptError extends Error {
  readonly failure: FailureCategory;
  readonly uncertain: boolean;
  constructor(failure: FailureCategory, uncertain: boolean) {
    super(`donations script call failed: ${failure}`);
    this.name = 'DonationScriptError';
    this.failure = failure;
    this.uncertain = uncertain;
  }
}

export function donationScriptConfigured(env: DonationScriptEnv): boolean {
  return Boolean(env.DONATION_LEDGER_URL && env.DONATION_LEDGER_SECRET && /^https:\/\/script\.google\.com\//.test(env.DONATION_LEDGER_URL));
}

// Decided technical defaults (owner direction 2026-12-07, #168; rationale in docs/DONATION-WORKFLOW.md).
/**
 * Call timeout. Longer than the script's 10 s lock wait plus one Sheet read and write, so a busy script answers
 * "busy" (certain: nothing ran) before the adapter gives up; short enough that a request is not held open for
 * long. A timeout is treated as uncertain, so the workflow looks up before repeating: no harm if it fires.
 */
export const DEFAULT_TIMEOUT_MS = 25_000;
/**
 * Request-id prefix. Different from work references (DW-) and from the Gift Aid script's ids (GA-, the only
 * form GiftAid.gs accepts), so a request id can't be mistaken for a stored reference, and a donations request
 * sent to the wrong script is refused even before its signature is checked. The id carries 64 random bits and
 * is covered by the signature; replay protection comes from the 5-minute window and idempotent operations.
 */
export const REQUEST_ID_PREFIX = 'DR-';

/** Request id for one signed call, e.g. DR-1a2b3c4d5e6f7a8b (Donations.gs accepts only this form). */
export function newRequestId(): string {
  return `${REQUEST_ID_PREFIX}${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

// The script's fixed errors, and what each means for the caller.
const SCRIPT_ERRORS: Record<string, { failure: FailureCategory; uncertain: boolean }> = {
  busy: { failure: 'unavailable', uncertain: false }, // the lock was not taken: nothing ran
  'bad-request': { failure: 'rejected', uncertain: false },
  'bad-signature': { failure: 'misconfigured', uncertain: false },
  stale: { failure: 'misconfigured', uncertain: false },
  'not-configured': { failure: 'misconfigured', uncertain: false },
  // The stored row failed the script's checks before anything was written: nothing ran, and repeating won't help.
  // The item stays in the recovery view for manual resolution (#165).
  'corrupt-row': { failure: 'invalid-response', uncertain: false },
  error: { failure: 'unavailable', uncertain: true }, // the script failed part-way: it may have written
};

export type DonationScriptCall = (record: Record<string, unknown>) => Promise<unknown>;

/**
 * A signed caller for the donations script, or null when not configured. Returns the script's `result` for
 * `{ ok: true, result }`; throws DonationScriptError otherwise. The record's key order is the caller's, and the
 * script re-serialises the parsed record to check the signature, so records hold plain JSON values only.
 */
export function donationScriptCaller(env: DonationScriptEnv, fetchImpl: DonationScriptFetch, options: DonationScriptOptions = {}): DonationScriptCall | null {
  if (!donationScriptConfigured(env)) return null;
  const url = env.DONATION_LEDGER_URL as string;
  const secret = env.DONATION_LEDGER_SECRET as string;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const makeId = options.requestId ?? newRequestId;
  return async (record) => {
    const ts = now();
    const id = makeId();
    const sig = await signRecord(secret, ts, id, record);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let text: string;
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ v: 1, ts, id, record, sig }),
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!res.ok) throw new DonationScriptError('unavailable', true);
      text = await res.text();
    } catch (err) {
      if (err instanceof DonationScriptError) throw err;
      const aborted = controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      throw new DonationScriptError(aborted ? 'timeout' : 'unavailable', true);
    } finally {
      clearTimeout(timer);
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new DonationScriptError('invalid-response', true);
    }
    if (!isObject(data)) throw new DonationScriptError('invalid-response', true);
    if (data.ok === true && 'result' in data) return data.result;
    const known = typeof data.error === 'string' && Object.hasOwn(SCRIPT_ERRORS, data.error) ? SCRIPT_ERRORS[data.error] : null;
    if (data.ok === false && known) throw new DonationScriptError(known.failure, known.uncertain);
    throw new DonationScriptError('invalid-response', true);
  };
}

// ---- Response checks: a work item exactly as workflow.ts defines it ---------------------------------------

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

const isCount = (v: unknown, min = 0) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
const isRefOrNull = (v: unknown) => v === null || (typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v));
const hasKeys = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const PAYMENT_STATES = ['pending', 'order-unknown', 'order-unresolved', 'order-created', 'capture-pending', 'capture-unknown', 'captured', 'failed', 'cancelled'];
const STAGE_STATES = ['not-started', 'pending', 'in-progress', 'uncertain', 'done', 'manual'];
const FAILURES = ['timeout', 'unavailable', 'rejected', 'invalid-response', 'misconfigured'];

function isStage(v: unknown): boolean {
  return (
    isObject(v) &&
    hasKeys(v, ['state', 'attempts', 'nextAttemptAt', 'lastFailure', 'ref']) &&
    STAGE_STATES.includes(v.state as string) &&
    isCount(v.attempts) &&
    (v.nextAttemptAt === null || isCount(v.nextAttemptAt)) &&
    (v.lastFailure === null || FAILURES.includes(v.lastFailure as string)) &&
    isRefOrNull(v.ref)
  );
}

/** True when a value read back from the Sheet is a well-formed work item (same rules as validItem_ in Donations.gs). */
export function isWorkItem(v: unknown): v is WorkItem {
  if (!isObject(v)) return false;
  const keys = ['workRef', 'schema', 'version', 'createdAt', 'updatedAt', 'amountPence', 'currency', 'payment', 'recording', 'receipt', 'payloadRef', 'payloadRemoved', 'audit'];
  if (!hasKeys(v, keys)) return false;
  const p = v.payment;
  return (
    typeof v.workRef === 'string' &&
    /^DW-[0-9a-f]{16}$/.test(v.workRef) &&
    v.schema === 1 &&
    isCount(v.version, 1) &&
    isCount(v.createdAt) &&
    isCount(v.updatedAt) &&
    isCount(v.amountPence, 1) &&
    v.currency === 'GBP' &&
    isObject(p) &&
    hasKeys(p, ['state', 'orderId', 'captureId']) &&
    PAYMENT_STATES.includes(p.state as string) &&
    isRefOrNull(p.orderId) &&
    isRefOrNull(p.captureId) &&
    isStage(v.recording) &&
    isStage(v.receipt) &&
    isRefOrNull(v.payloadRef) &&
    typeof v.payloadRemoved === 'boolean' &&
    Array.isArray(v.audit) &&
    v.audit.every(
      (a) =>
        isObject(a) &&
        (hasKeys(a, ['at', 'event', 'actor']) || (hasKeys(a, ['at', 'event', 'actor', 'reason']) && typeof a.reason === 'string')) &&
        isCount(a.at) &&
        typeof a.event === 'string' &&
        (a.actor === 'system' || a.actor === 'owner'),
    )
  );
}

/** Matches MAX_DUE in Donations.gs (tested): the adapter clamps larger asks, and a processor asks again for the rest. */
export const MAX_DUE = 50;

const invalid = () => new DonationScriptError('invalid-response', true);

/** WorkLedger backed by the donations Sheet. Same semantics as MemoryLedger (tests/helpers/ledger-contract.mjs). */
export class AppsScriptLedger implements WorkLedger {
  private readonly call: DonationScriptCall;
  unreadable = 0;

  constructor(call: DonationScriptCall) {
    this.call = call;
  }

  async create(item: WorkItem) {
    const r = await this.call({ op: 'ledger.create', item });
    if (isObject(r) && r.created === true) return { item: structuredClone(item), created: true };
    if (isObject(r) && r.created === false && isWorkItem(r.item)) return { item: r.item, created: false };
    throw invalid();
  }

  async get(workRef: string) {
    const r = await this.call({ op: 'ledger.get', workRef });
    if (isObject(r) && r.item === null) return null;
    if (isObject(r) && isWorkItem(r.item)) return r.item;
    throw invalid();
  }

  async update(workRef: string, expectedVersion: number, next: WorkItem): Promise<UpdateResult> {
    const r = await this.call({ op: 'ledger.update', workRef, expectedVersion, item: next });
    if (isObject(r) && r.ok === true) return { ok: true, item: structuredClone(next) };
    if (isObject(r) && r.ok === false && (r.reason === 'conflict' || r.reason === 'not-found')) return { ok: false, reason: r.reason };
    throw invalid();
  }

  async claim(workRef: string, worker: string, leaseMs: number): Promise<ClaimResult> {
    const r = await this.call({ op: 'ledger.claim', workRef, worker, leaseMs });
    if (isObject(r) && r.ok === true && isCount(r.leaseUntil)) return { ok: true, leaseUntil: r.leaseUntil as number };
    if (isObject(r) && r.ok === false && (r.reason === 'held' || r.reason === 'not-found')) return { ok: false, reason: r.reason };
    throw invalid();
  }

  async release(workRef: string, worker: string) {
    const r = await this.call({ op: 'ledger.release', workRef, worker });
    if (!isObject(r)) throw invalid();
  }

  async due(now: number, limit: number, start = 0) {
    // The script returns at most MAX_DUE (50) items per call; a processor asks again for the rest.
    if (!Number.isSafeInteger(limit) || limit < 1) return [];
    const r = await this.call({ op: 'ledger.due', now, limit: Math.min(limit, MAX_DUE), start });
    if (isObject(r) && Array.isArray(r.items) && r.items.every(isWorkItem) && isCount(r.unreadable)) {
      this.unreadable = r.unreadable as number;
      return r.items as WorkItem[];
    }
    throw invalid();
  }

  async settled(now: number, limit: number, start = 0) {
    if (!Number.isSafeInteger(limit) || limit < 1) return [];
    const r = await this.call({ op: 'ledger.settled', now, limit: Math.min(limit, MAX_DUE), start });
    if (isObject(r) && Array.isArray(r.items) && r.items.every(isWorkItem)) return r.items as WorkItem[];
    throw invalid();
  }
}

/**
 * The backup for the alert history (T-100): the donations script remembers the claim, apart from Cloudflare's database.
 * Null when the script isn't configured.
 */
export function appsScriptAlertBackup(env: DonationScriptEnv, fetchImpl: DonationScriptFetch, options: DonationScriptOptions = {}): AlertBackup | null {
  const call = donationScriptCaller(env, fetchImpl, options);
  if (!call) return null;
  return {
    async claim(mailbox, claimId, repeatEveryMs) {
      const r = await call({ op: 'alert.claim', mailbox, claimId, repeatEveryMs });
      if (isObject(r) && typeof r.claimed === 'boolean') return r.claimed;
      throw invalid();
    },
    async release(mailbox, claimId) {
      await call({ op: 'alert.release', mailbox, claimId });
    },
  };
}

export type LedgerSetup = { status: 'on'; ledger: WorkLedger } | { status: 'off' };

/** The donations-Sheet ledger, or { status: 'off' } when DONATION_LEDGER_URL/SECRET are missing or not a script.google.com URL. */
export function appsScriptLedger(env: DonationScriptEnv, fetchImpl: DonationScriptFetch, options: DonationScriptOptions = {}): LedgerSetup {
  const call = donationScriptCaller(env, fetchImpl, options);
  return call ? { status: 'on', ledger: new AppsScriptLedger(call) } : { status: 'off' };
}
