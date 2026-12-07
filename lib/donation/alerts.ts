// T-091 (#165): operational alerts for donation work that keeps failing.
//
// Alert content is privacy-minimised by construction: an opaque work reference, the stage, a fixed failure category,
// the attempt count and ISO timestamps. Nothing else, ever: no donor name, email, phone, address, declaration,
// amount, or message from an external service.
//
// The recipient is not in the code or the repository: it is read from the DONATION_ALERT_TO environment variable
// (the owner-approved operational recipient recorded in #121 and #150). Without it, nothing is sent.
//
// When to alert (#121, #165): two separate things.
// - DLQ entry: a work item enters the recovery (DLQ) view as soon as a stage has failed once and is unsettled
//   (inRecovery in workflow.ts). The recorded requirement is to alert when a record enters the DLQ (#121; #165
//   acceptance criteria), so the default threshold is 1 failed attempt. It is configurable (AlertPolicy.threshold);
//   a different threshold is the owner's call, and the owner has said 3 would also be an acceptable tunable default.
// - Coalescing: while an item stays unresolved, at most one repeat alert per work item and stage per interval. The
//   6-hour interval is a PROPOSED default awaiting the owner's acceptance (#121 says not to invent it as settled).
// Neither value is presented as an owner approval. Pure functions only; sending is the caller's job. Relative
// imports only.

import type { FailureCategory, Stage, WorkItem } from './workflow.ts';

export type AlertPolicy = {
  /** Alert once a stage has failed this many times and is still unsettled. */
  threshold: number;
  /** While unresolved, at most one repeat alert per work item and stage in this interval. */
  repeatEveryMs: number;
};

/**
 * The default policy. threshold 1: alert when a stage enters the DLQ (its first failed attempt), per the recorded
 * requirement in #121 and #165. repeatEveryMs 6 h: PROPOSED coalescing default, awaiting the owner's acceptance.
 * Both are tunable by passing another policy; neither is an owner-approved policy value.
 */
export const DEFAULT_ALERT_POLICY: AlertPolicy = { threshold: 1, repeatEveryMs: 21_600_000 };

/** One sent alert, kept so repeats can be suppressed and the owner can see what was sent. PII-free. */
export type AlertRecord = { workRef: string; stage: Stage; sentAt: number };

/** The only fields an alert may carry. */
export const ALERT_KEYS = ['workRef', 'stage', 'failure', 'attempts', 'lastChangeAt', 'nextAttemptAt', 'alertedAt'] as const;

export type Alert = {
  workRef: string;
  stage: Stage;
  failure: FailureCategory | null;
  attempts: number;
  /** ISO timestamps. */
  lastChangeAt: string;
  nextAttemptAt: string | null;
  alertedAt: string;
};

const iso = (ms: number) => new Date(ms).toISOString();

function checkPolicy(policy: AlertPolicy): void {
  if (!Number.isInteger(policy.threshold) || policy.threshold < 1) throw new RangeError('threshold must be a positive integer');
  if (!Number.isFinite(policy.repeatEveryMs) || policy.repeatEveryMs <= 0) throw new RangeError('repeatEveryMs must be positive');
}

const UNSETTLED = new Set(['pending', 'uncertain', 'in-progress']);

/**
 * The alerts due now. A stage alerts when it is unsettled (a captured payment's recording or receipt, or an
 * unsuccessful payment's failed/abandoned record), it is unsettled and it has failed at least
 * `threshold` times; it is not alerted again until `repeatEveryMs` after the last alert for that item and stage.
 * A settled stage (done, or resolved by the owner) never alerts.
 */
export function alertsToSend(items: readonly WorkItem[], history: readonly AlertRecord[], now: number, policy: AlertPolicy = DEFAULT_ALERT_POLICY): Alert[] {
  checkPolicy(policy);
  const lastSent = new Map<string, number>();
  for (const h of history) {
    const key = `${h.workRef}|${h.stage}`;
    lastSent.set(key, Math.max(lastSent.get(key) ?? -Infinity, h.sentAt));
  }
  const alerts: Alert[] = [];
  for (const item of items) {
    for (const stage of ['recording', 'receipt'] as const) {
      const s = item[stage];
      if (!UNSETTLED.has(s.state) || s.attempts < policy.threshold) continue;
      const last = lastSent.get(`${item.workRef}|${stage}`);
      if (last !== undefined && now - last < policy.repeatEveryMs) continue;
      alerts.push({
        workRef: item.workRef,
        stage,
        failure: s.lastFailure,
        attempts: s.attempts,
        lastChangeAt: iso(item.updatedAt),
        nextAttemptAt: s.nextAttemptAt === null ? null : iso(s.nextAttemptAt),
        alertedAt: iso(now),
      });
    }
  }
  return alerts;
}

/** The history after sending `alerts` at `now`. Records are never removed here, so the history stays visible. */
export function recordAlerts(history: readonly AlertRecord[], alerts: readonly Alert[], now: number): AlertRecord[] {
  return [...history, ...alerts.map((a) => ({ workRef: a.workRef, stage: a.stage, sentAt: now }))];
}

/** Plain-text email content for a batch of alerts: one line per alert, built only from the allowed fields. */
export function formatAlertEmail(alerts: readonly Alert[]): { subject: string; body: string } {
  const lines = alerts.map(
    (a) =>
      `${a.workRef} | ${a.stage} | ${a.failure ?? 'unknown'} | attempts ${a.attempts} | last change ${a.lastChangeAt} | next attempt ${a.nextAttemptAt ?? 'none'}`,
  );
  return {
    subject: `Donation delivery needs attention: ${alerts.length} item${alerts.length === 1 ? '' : 's'}`,
    body: [
      'These donation work items have failed and are in the recovery (DLQ) view. Retries continue automatically.',
      'See docs/DONATION-RECOVERY.md for triage, replay and manual resolution.',
      '',
      ...lines,
    ].join('\n'),
  };
}

const RECIPIENT_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** The alert recipient from DONATION_ALERT_TO, or null when it is missing or not a single address. */
export function alertRecipient(env: Record<string, string | undefined>): string | null {
  const value = env.DONATION_ALERT_TO?.trim();
  return value && RECIPIENT_RE.test(value) ? value : null;
}
