// Failure events for monitoring (T-035). Pages Functions logs are not kept, so when a submission fails on the
// server side the function also sends a small signed event to the failure-events Apps Script, which counts them and
// emails the maintainers when failures repeat (integrations/google-sheet/Code.gs, checkOpsAlerts).
// An event holds only three fixed-vocabulary fields: which form, what failed, and a status code. Never a name,
// email, message, token or anything the visitor typed. Only server-side failures are reported (not rejected
// visitors), and each kind of failure at most once a minute per function instance, so the events can't be used
// to flood the Sheet. Off unless SHEETS_WEBHOOK_* is set. Enquiries never go there (#133). Never throws. Relative imports only (specs/01).
import { type SheetEnv, type SheetFetch, postSignedRecord, sheetConfigured } from './sheet.ts';

export const OPS_KINDS = ['contact', 'gift-aid'] as const;
export const OPS_OUTCOMES = ['email-failed', 'sheet-failed', 'verification-unavailable', 'verification-misconfigured'] as const;
export type OpsKind = (typeof OPS_KINDS)[number];
export type OpsOutcome = (typeof OPS_OUTCOMES)[number];
export type OpsEvent = { readonly kind: OpsKind; readonly outcome: OpsOutcome; readonly status: string };

const THROTTLE_MS = 60_000;
const lastSent = new Map<string, number>();

/** For tests: forget which events were sent recently. */
export function resetOpsThrottle(): void {
  lastSent.clear();
}

/** Event reference, e.g. E-1a2b3c4d (Code.gs accepts only this shape for events). */
export const newEventId = (): string => `E-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;

/** Reports one server-side failure. Resolves to whether an event was sent. */
export async function reportFailure(
  kind: OpsKind,
  outcome: OpsOutcome,
  status: number | string,
  env: SheetEnv,
  fetchImpl: SheetFetch,
  now: () => number = Date.now,
): Promise<boolean> {
  try {
    if (!sheetConfigured(env) || !OPS_KINDS.includes(kind) || !OPS_OUTCOMES.includes(outcome)) return false;
    const key = `${kind}:${outcome}`;
    const ts = now();
    if (ts - (lastSent.get(key) ?? -Infinity) < THROTTLE_MS) return false;
    lastSent.set(key, ts);
    // Key order is fixed so the Apps Script recomputes the same JSON for the signature.
    const event: OpsEvent = { kind, outcome, status: /^[a-z0-9-]{1,20}$/.test(String(status)) ? String(status) : 'other' };
    const result = await postSignedRecord(env.SHEETS_WEBHOOK_URL as string, env.SHEETS_WEBHOOK_SECRET as string, ts, newEventId(), event, fetchImpl);
    return result.saved;
  } catch {
    return false;
  }
}
