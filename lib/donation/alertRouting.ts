// T-100 (#192): sends donation alerts to the right mailboxes, once, through the NotificationSender.
//
// - Which mailboxes: ALERT_ROUTES below is the only place that decides it (owner, 22 Dec 2026, #150).
// - When: the policy in alerts.ts (after 3 failed attempts, then at most once a day).
// - Once: an alert is claimed in the stored history BEFORE it is sent, so a restart or two runs at once can't repeat
//   it. A definite failure gives the claim back and the next run tries again; an uncertain send keeps it, so it isn't
//   repeated until the next daily alert.
// - What: only the ALERT_KEYS fields for a donation; for an integration problem, the part, a fixed failure category
//   and counts. Never a donor detail, an amount, an address or a message from another service.
// Nothing here is specific to one charity: names, mailboxes and the sender are passed in. Relative imports only.

import type { NotificationSender, SendResult } from '../notify/sender.ts';
import { type Alert, type AlertPolicy, DEFAULT_ALERT_POLICY, alertsToSend, formatAlertEmail } from './alerts.ts';
import type { FailureCategory, Stage, WorkItem } from './workflow.ts';

export type AlertCategory = 'donation' | 'integration';
/** A part the donation work depends on. */
export type Part = 'paypal' | 'ledger' | 'details-store' | 'mail-sender';

export type AlertRoutes = Record<Stage | Part, AlertCategory>;

/** The one mapping from what is failing to who is told. sendAlerts reads it for every alert. */
export const ALERT_ROUTES: AlertRoutes = {
  recording: 'donation',
  receipt: 'donation',
  paypal: 'integration',
  ledger: 'integration',
  'details-store': 'integration',
  'mail-sender': 'integration',
};

/** The setting that lists each category's mailboxes (comma-separated). */
export const ALERT_SETTINGS: Record<AlertCategory, string> = {
  donation: 'DONATION_ALERT_TO',
  integration: 'DONATION_INTEGRATION_ALERT_TO',
};

/** A part that failed in this run. `corrupt-rows`: work items the ledger skipped because it can't read them. */
export type PartProblem = { part: Part; failure: FailureCategory } | { part: 'ledger'; failure: 'corrupt-rows'; rows: number };

export type AlertKey = { subject: string; step: Stage | Part | 'corrupt-rows'; mailbox: string };
export type AlertClaim = { key: AlertKey; sentAt: number };

/** Where sent alerts are remembered (d1AlertHistory.ts). Every method may throw when the storage can't be reached. */
export interface AlertHistory {
  /** What was sent to this mailbox after `since`. Lets a run skip those without trying to claim each one. */
  sentSince(mailbox: string, since: number): Promise<Omit<AlertKey, 'mailbox'>[]>;
  /** Marks the alert as sent at `now`, unless it was sent less than `repeatEveryMs` ago. True when this call claimed it. */
  claim(key: AlertKey, now: number, repeatEveryMs: number): Promise<boolean>;
  /** Undoes a claim after a send that definitely failed. */
  release(claim: AlertClaim): Promise<void>;
  /** Adds one to each failing part and clears the others. Returns the failures in a row for each failing part. */
  countFailures(failing: readonly Part[]): Promise<Map<Part, number>>;
}

/**
 * A second place that remembers one thing: when each mailbox was last told that the history can't be reached. It must
 * not depend on the history's storage (appsScriptAlertBackup uses the donations script). Every method may throw.
 */
export interface AlertBackup {
  /** True at most once in `repeatEveryMs` for a mailbox (its one-way hash), across every running copy of the server. */
  claim(mailbox: string, claimId: string, repeatEveryMs: number): Promise<boolean>;
  /** Undoes that claim, and no other, even if the claim arrives later. */
  release(mailbox: string, claimId: string): Promise<void>;
}

type IntegrationAlert = { step: Part | 'corrupt-rows'; part: Part; failure: FailureCategory | 'corrupt-rows' | 'alert-history'; count: number };

export type AlertRunOptions = {
  items: readonly WorkItem[];
  problems: readonly PartProblem[];
  history: AlertHistory;
  sender: NotificationSender;
  env: Record<string, string | undefined>;
  /** Shown before the subject, for example the charity's short name. */
  label: string;
  replyTo: string;
  now: number;
  /** Asked before the daily alert that the history can't be reached. Null: that problem is only logged. */
  backup: AlertBackup | null;
  policy?: AlertPolicy;
  routes?: AlertRoutes;
  /** Fixed labels only. */
  log: (label: string) => void;
};

export type AlertRunSummary = { sent: number; failed: number; uncertain: number };

/** Claims in one run, so a long list can't use up a request's storage calls. The rest go out in the next run. */
export const MAX_CLAIMS_PER_RUN = 20;

/** The most mailboxes in one list. A longer list counts as malformed: the backup's limit holds for lists up to this long. */
export const MAX_MAILBOXES = 20;

const MAILBOX_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** A category's mailboxes. Null when the list is missing or too long, or any entry isn't a plain address. */
export function alertMailboxes(env: Record<string, string | undefined>, category: AlertCategory): string[] | null {
  const list = (env[ALERT_SETTINGS[category]] ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const unique = [...new Set(list)];
  if (unique.length === 0 || unique.length > MAX_MAILBOXES || unique.some((v) => !MAILBOX_RE.test(v))) return null;
  return unique;
}

/** What the history stores instead of the address. */
export async function mailboxKey(address: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address.toLowerCase()));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

function integrationEmail(alerts: readonly IntegrationAlert[]): { subject: string; body: string } {
  return {
    subject: `Donation system needs attention: ${alerts.length} problem${alerts.length === 1 ? '' : 's'}`,
    body: [
      'A part that donations depend on is failing. Donation work is kept and tried again automatically.',
      'See docs/DONATION-RECOVERY.md for what to check.',
      '',
      ...alerts.map((a) => `${a.part} | ${a.failure} | ${a.failure === 'corrupt-rows' ? 'rows' : 'failed runs'} ${a.count}`),
    ].join('\n'),
  };
}

const notSent = (category: AlertCategory) => `${category} alerts not sent: ${ALERT_SETTINGS[category]} is missing or not a list of 1 to ${MAX_MAILBOXES} addresses`;

const escapeHtml = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c);

/** Sends the alerts that are due. It never throws, so a problem with alerts can't stop donation work. */
export async function sendAlerts(options: AlertRunOptions): Promise<AlertRunSummary> {
  const { items, problems, history, now, log } = options;
  const policy = options.policy ?? DEFAULT_ALERT_POLICY;
  const routes = options.routes ?? ALERT_ROUTES;
  const summary: AlertRunSummary = { sent: 0, failed: 0, uncertain: 0 };

  const deliver = async (to: string, email: { subject: string; body: string }): Promise<SendResult['status']> => {
    const result = await options.sender
      .send({ to, replyTo: options.replyTo, subject: `${options.label}: ${email.subject}`, text: email.body, html: `<pre>${escapeHtml(email.body)}</pre>` })
      .catch(() => ({ status: 'uncertain' as const }));
    summary[result.status] += 1;
    if (result.status !== 'sent') log(`alert email ${result.status}`);
    return result.status;
  };

  // The daily limit comes from the stored history, for each mailbox, so every alert past its threshold starts here.
  const donation = alertsToSend(items, [], now, policy);
  let claimsLeft = MAX_CLAIMS_PER_RUN;

  const sendCategory = async <T>(category: AlertCategory, due: readonly T[], keyOf: (a: T) => Omit<AlertKey, 'mailbox'>, format: (a: readonly T[]) => { subject: string; body: string }) => {
    if (due.length === 0) return;
    const mailboxes = alertMailboxes(options.env, category);
    if (!mailboxes) return log(notSent(category));
    for (const to of mailboxes) {
      const mailbox = await mailboxKey(to);
      const claimed: { alert: T; claim: AlertClaim }[] = [];
      const giveBack = async () => {
        for (const { claim } of claimed) await history.release(claim).catch(() => log('alert history: a claim was not given back'));
      };
      try {
        const recent = new Set((await history.sentSince(mailbox, now - policy.repeatEveryMs)).map((k) => `${k.subject}|${k.step}`));
        for (const alert of due) {
          const key = { ...keyOf(alert), mailbox };
          if (recent.has(`${key.subject}|${key.step}`)) continue;
          if (claimsLeft === 0) break;
          claimsLeft -= 1;
          if (await history.claim(key, now, policy.repeatEveryMs)) claimed.push({ alert, claim: { key, sentAt: now } });
        }
      } catch (error) {
        await giveBack();
        throw error;
      }
      if (claimed.length === 0) continue;
      if ((await deliver(to, format(claimed.map((c) => c.alert)))) === 'failed') await giveBack();
    }
  };

  const sendHistoryAlert = async () => {
    const category = routes['details-store'];
    const mailboxes = alertMailboxes(options.env, category);
    if (!mailboxes) return log(notSent(category));
    const { backup } = options;
    if (!backup) return log('alert backup not configured');
    for (const to of mailboxes) {
      const mailbox = await mailboxKey(to);
      const claimId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      const giveBack = () => backup.release(mailbox, claimId).catch(() => log('alert backup: a claim was not given back'));
      let claimed: boolean;
      try {
        claimed = await backup.claim(mailbox, claimId, policy.repeatEveryMs);
      } catch {
        // The claim may have been stored although its answer was lost. Give it back, so the next run can send.
        log('alert backup unavailable');
        await giveBack();
        continue;
      }
      if (!claimed) continue;
      if ((await deliver(to, integrationEmail([{ step: 'details-store', part: 'details-store', failure: 'alert-history', count: 1 }]))) === 'failed') await giveBack();
    }
  };

  try {
    const failing = [...new Set(problems.filter((p) => p.failure !== 'corrupt-rows').map((p) => p.part))];
    const counts = await history.countFailures(failing);
    const integration: IntegrationAlert[] = [];
    for (const p of problems) {
      if (p.failure === 'corrupt-rows') {
        // Trying again won't mend a row, so there is no point in waiting for a third failure.
        if (p.rows > 0) integration.push({ step: 'corrupt-rows', part: p.part, failure: p.failure, count: p.rows });
        continue;
      }
      const count = counts.get(p.part) ?? 0;
      if (count >= policy.threshold && !integration.some((a) => a.step === p.part)) integration.push({ step: p.part, part: p.part, failure: p.failure, count });
    }
    // Integration first: a failing part usually explains the donations behind it.
    const categories = Object.keys(ALERT_SETTINGS) as AlertCategory[];
    for (const c of categories) await sendCategory(c, integration.filter((a) => routes[a.part] === c), (a) => ({ subject: 'system', step: a.step }), integrationEmail);
    for (const c of categories) await sendCategory<Alert>(c, donation.filter((a) => routes[a.stage] === c), (a) => ({ subject: a.workRef, step: a.stage }), formatAlertEmail);
  } catch {
    // Without the history a repeat can't be ruled out, so the donation alerts wait. One alert a day says so, and the
    // backup, not the time of day, decides whether this run sends it.
    log('alert history unavailable');
    await sendHistoryAlert();
  }
  return summary;
}
