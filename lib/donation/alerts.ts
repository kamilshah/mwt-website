// T-091 (#165): operational alerts for donation work that keeps failing.
//
// Alert content is privacy-minimised by construction: an opaque work reference, the stage, a fixed failure category,
// the attempt count and ISO timestamps. Nothing else, ever: no donor name, email, phone, address, declaration,
// amount, or message from an external service.
//
// The recipient is not in the code or the repository: it is read from the DONATION_ALERT_TO environment variable
// (the owner-approved operational recipient recorded in #121 and #150). Without it, nothing is sent.
//
// When to alert: the owner decided alerts go on "repeated failures". The exact threshold and the coalescing interval
// are NOT decided. PROPOSED_ALERT_POLICY below is a proposal that needs the owner's confirmation before it becomes
// authoritative. Pure functions only; sending is the caller's job. Relative imports only.

import type { FailureCategory, Stage, WorkItem } from './workflow.ts';

export type AlertPolicy = {
  /** Alert once a stage has failed this many times and is still unsettled. */
  threshold: number;
  /** While unresolved, at most one repeat alert per work item and stage in this interval. */
  repeatEveryMs: number;
};

/**
 * PROPOSED, awaiting the owner's confirmation (#165): alert when a stage reaches 3 failed attempts (still failing
 * after the 15-minute retry), then at most one repeat alert per work item every 6 hours while it is unresolved.
 */
export const PROPOSED_ALERT_POLICY: AlertPolicy = { threshold: 3, repeatEveryMs: 21_600_000 };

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
 * The alerts due now. A stage alerts when its payment is captured, it is unsettled and it has failed at least
 * `threshold` times; it is not alerted again until `repeatEveryMs` after the last alert for that item and stage.
 * A settled stage (done, or resolved by the owner) never alerts.
 */
export function alertsToSend(items: readonly WorkItem[], history: readonly AlertRecord[], now: number, policy: AlertPolicy = PROPOSED_ALERT_POLICY): Alert[] {
  checkPolicy(policy);
  const lastSent = new Map<string, number>();
  for (const h of history) {
    const key = `${h.workRef}|${h.stage}`;
    lastSent.set(key, Math.max(lastSent.get(key) ?? -Infinity, h.sentAt));
  }
  const alerts: Alert[] = [];
  for (const item of items) {
    if (item.payment.state !== 'captured') continue;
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
      'These donation work items are still failing after repeated retries. Retries continue automatically.',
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
