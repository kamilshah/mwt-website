// T-120: keeps what happens on the trial site's server, because Cloudflare doesn't store Pages Functions logs, and emails
// an alert when something fails (docs/TELEMETRY.md). Server-side only.
// - Off unless TELEMETRY_DB is set, and always off outside a test address: keeping events for real donors needs the
//   owner's decision first.
// - It keeps the same fixed labels and status codes that the functions log, PayPal's own codes, and donation references,
//   which can be linked to a donor through the donations Sheet (owner's decision, docs/TELEMETRY.md).
// - It runs after the answer is ready and never throws, so it can't delay or break a donation.
// - Limits: rows an hour for each source, alerts a day for each source, and 29 days (removeExpired). Relative imports only.

import { TEST_SUBJECT_PREFIX, isTestHost } from '../contact/environment.ts';
import { type GmailEnv, type GmailFetch, gmailConfigured } from '../contact/gmail.ts';
import { createGmailSender } from '../notify/sender.ts';
import { DEBUG_ID_RE, paypalCode } from '../donation/paypalScript.ts';
import type { PayPalCallFailure } from '../paypal/client.ts';
import { describeDevice } from './device.ts';

/** The part of Cloudflare's D1 API used here. */
export interface TelemetryDb {
  prepare(sql: string): TelemetryStatement;
}
export interface TelemetryStatement {
  bind(...values: (string | number | null)[]): TelemetryStatement;
  run(): Promise<{ meta: { changes?: number } }>;
}

export type TelemetryEnv = GmailEnv & {
  TELEMETRY_DB?: TelemetryDb;
  /** Who gets the alerts: one address, or several separated by commas. Empty: events are kept and nobody is told. */
  TELEMETRY_ALERT_TO?: string;
  /** The mailbox that sends them, the same as for the contact form. */
  CONTACT_FROM_EMAIL?: string;
};

export type SiteEvent = {
  source: 'server' | 'browser';
  area: string;
  event: string;
  problem: boolean;
  status?: number | null;
  code?: string | null;
  debugId?: string | null;
  workRef?: string | null;
  page?: string | null;
  /** From describeDevice only. */
  device?: string | null;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A day under the 30 allowed, because the scheduled clean-up runs only twice a day. If it stops, rows stay longer. */
export const KEEP_MS = 29 * DAY;
/** Rows kept an hour. A browser can be made to send anything, so its limit never uses up the server's. */
export const HOURLY_ROWS = { server: 1_000, browser: 300 } as const;
export const DAILY_ALERTS = 10;
const MAX_RECIPIENTS = 5;
const MAIL_TIMEOUT_MS = 20_000;

export const telemetryOn = (requestUrl: string, env: TelemetryEnv): boolean => Boolean(env.TELEMETRY_DB) && isTestHost(requestUrl);
export const alertRecipients = (env: TelemetryEnv): string[] => (env.TELEMETRY_ALERT_TO ?? '').split(',').map((a) => a.trim()).filter(Boolean).slice(0, MAX_RECIPIENTS);

/**
 * Whether a server label means that something is wrong, rather than a visitor being refused. A refused signature counts:
 * it usually means that PayPal's webhook or the donations script has the wrong setting.
 */
export function isProblem(label: string, status?: number): boolean {
  return (status ?? 0) >= 500 || /\berror\b|\buncertain\b|unreadable rows|rejected: signature|: (failed|order-refused|order-unresolved|needs-owner)\b/.test(label);
}

type Deps = { fetch: GmailFetch; now: () => number };
const defaults: Deps = { fetch: ((...args: Parameters<typeof fetch>) => fetch(...args)) as unknown as GmailFetch, now: Date.now };

/**
 * Removes what is past its time. It runs before events are stored, and twice a day from
 * .github/workflows/expire-trial-telemetry.yml, so records also go while the site is quiet.
 */
export async function removeExpired(db: TelemetryDb, at: number): Promise<void> {
  for (const source of Object.keys(HOURLY_ROWS)) {
    await db.prepare('DELETE FROM site_events WHERE source = ? AND at <= ?').bind(source, at - KEEP_MS).run();
  }
  await db.prepare('DELETE FROM site_alerts WHERE hour <= ?').bind(Math.floor((at - KEEP_MS) / HOUR)).run();
}

/** Stores the events, then alerts on the problems among them. Resolves to whether they were stored. */
export async function saveEvents(requestUrl: string, env: TelemetryEnv, events: readonly SiteEvent[], overrides: Partial<Deps> = {}): Promise<boolean> {
  const { fetch: fetchImpl, now } = { ...defaults, ...overrides };
  const db = env.TELEMETRY_DB;
  if (!db || !telemetryOn(requestUrl, env) || events.length === 0) return false;
  const at = now();
  const kept: SiteEvent[] = [];
  try {
    await removeExpired(db, at);
    for (const e of events) {
      const { meta } = await db
        .prepare(
          `INSERT INTO site_events (at, source, area, event, problem, status, code, debug_id, work_ref, page, device)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           WHERE (SELECT COUNT(*) FROM site_events WHERE source = ? AND at > ?) < ?`,
        )
        .bind(at, e.source, e.area, e.event, e.problem ? 1 : 0, e.status ?? null, e.code ?? null, e.debugId ?? null, e.workRef ?? null, e.page ?? null, e.device ?? null, e.source, at - HOUR, HOURLY_ROWS[e.source])
        .run();
      if (meta.changes === 1) kept.push(e);
    }
  } catch {
    // The database's own message is never logged.
    console.error('[telemetry] events not stored');
    return false;
  }
  try {
    const seen = new Set<string>();
    for (const e of kept.filter((k) => k.problem)) {
      const subject = [e.area, e.event, e.code].filter(Boolean).join(' ');
      if (seen.has(subject)) continue;
      seen.add(subject);
      await alert(db, env, e, subject, at, fetchImpl);
    }
  } catch {
    console.error('[telemetry] alert not sent');
  }
  return kept.length === events.length;
}

async function alert(db: TelemetryDb, env: TelemetryEnv, e: SiteEvent, subject: string, at: number, fetchImpl: GmailFetch): Promise<void> {
  const to = alertRecipients(env);
  if (to.length === 0 || !env.CONTACT_FROM_EMAIL || !gmailConfigured(env)) return;
  const hour = Math.floor(at / HOUR);
  // One statement, so two failures at once send one email.
  const { meta } = await db
    .prepare(
      `INSERT INTO site_alerts (source, subject, hour) SELECT ?, ?, ?
       WHERE (SELECT COUNT(*) FROM site_alerts WHERE source = ? AND hour > ?) < ? ON CONFLICT DO NOTHING`,
    )
    .bind(e.source, subject, hour, e.source, hour - 24, DAILY_ALERTS)
    .run();
  if (meta.changes !== 1) return;

  // Never the donation's reference: an email travels further than the database and lasts longer.
  const facts: [string, string | number | null | undefined][] = [
    ['Where', e.source === 'server' ? `the server (${e.area})` : 'a visitor’s browser'],
    ['What', e.event],
    ['Status', e.status],
    ['Code', e.code],
    ['PayPal debug ID', e.debugId],
    ['Page', e.page],
    ['Time', `${new Date(at).toISOString().slice(0, 19).replace('T', ' ')} UTC`],
  ];
  const lines = facts.filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k}: ${v}`);
  const intro = 'Something went wrong on the test website.';
  const outro = 'The same problem sends at most one email an hour. Every event is in the telemetry database: docs/TELEMETRY.md says how to read it.';
  const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const sender = createGmailSender({ from: env.CONTACT_FROM_EMAIL, env, fetch: fetchImpl, timeoutMs: MAIL_TIMEOUT_MS });
  for (const address of to) {
    const result = await sender.send({
      to: address,
      replyTo: env.CONTACT_FROM_EMAIL,
      subject: `${TEST_SUBJECT_PREFIX}Website problem: ${subject}`,
      text: [intro, '', ...lines, '', outro].join('\n'),
      html: `<p>${intro}</p><ul>${lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ul><p>${outro}</p>`,
    });
    if (result.status !== 'sent') console.error('[telemetry] alert not sent');
  }
}

/** What an endpoint tells telemetry while it handles one request. */
export type Observer = {
  /** The same fixed label and status that the endpoint logs. */
  log(label: string, status?: number): void;
  paypal(failure: PayPalCallFailure): void;
  /** The donation this request is about. */
  donation(workRef: string): void;
};

const REF_RE = /\s*\bDW-[0-9a-f]{16}\b/;
/** PayPal's answers when a donor's card was refused or the order wasn't approved: nothing is broken. */
const DONOR_CODES = new Set(['INSTRUMENT_DECLINED', 'ORDER_NOT_APPROVED', 'PAYER_ACTION_REQUIRED', 'TRANSACTION_REFUSED']);

/** Called by PayPal and by the donations script, never by a visitor's browser. */
const NOT_VISITORS = new Set(['webhook', 'run']);

type Context<E> = { request: Request; env: E; waitUntil?: (work: Promise<unknown>) => void };

/** Runs an endpoint and keeps what it reports, once its answer is ready. The answer and any error pass through unchanged. */
export async function observed<E extends TelemetryEnv>(area: string, context: Context<E>, handle: (observe: Observer) => Promise<Response>, deps: Partial<Deps> = {}): Promise<Response> {
  const { request, env } = context;
  const events: SiteEvent[] = [];
  let donation: string | null = null;
  const observe: Observer = {
    log(label, status) {
      const workRef = REF_RE.exec(label)?.[0].trim();
      const event = label.replace(REF_RE, '').replace(/[^\w :(),.-]/g, '?').slice(0, 100);
      events.push({ source: 'server', area, event, problem: isProblem(label, status), status, workRef });
    },
    paypal({ step, failure, status, issue, debugId }) {
      events.push({ source: 'server', area: 'paypal', event: `${step} ${failure}`, problem: !DONOR_CODES.has(issue ?? ''), status, code: issue === null ? null : paypalCode(issue), debugId: debugId !== null && DEBUG_ID_RE.test(debugId) ? debugId : null });
    },
    donation(workRef) {
      donation = workRef;
    },
  };
  try {
    return await handle(observe);
  } catch (error) {
    observe.log('crashed', 500);
    throw error;
  } finally {
    if (events.length > 0 && telemetryOn(request.url, env)) {
      const device = NOT_VISITORS.has(area) ? null : describeDevice(request.headers.get('User-Agent'));
      const saving = saveEvents(request.url, env, events.map((e) => ({ ...e, workRef: e.workRef ?? donation, device })), deps);
      if (context.waitUntil) context.waitUntil(saving);
      else await saving;
    }
  }
}
