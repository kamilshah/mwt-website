// T-089 (#163, T-054): the donation receipt. An accessible HTML email with a plain-text alternative, sent from the
// charity's own connected mailbox through the NotificationSender (lib/notify/sender.ts, T-085). HTML only: no
// PDF, no attachment, no link to a PDF, no remote image or script (owner decision, #126 and #163).
//
// - Every donor-controlled and fund-derived value is HTML-escaped; the copy is fixed.
// - The charity's name, website, registration, contact address, colours and fund names are passed in (`charity`, T-108).
//   This site's own are DONATION_RECEIPT in lib/notify/brand.ts.
// - sendReceipt is the workflow's receipt step (lib/donation/workflow.ts, T-086). It reads the work item but
//   never changes it, and never touches the payment: it returns an outcome that the caller records as a receipt
//   event (receiptEvent). Its idempotency reference is derived from the work reference.
// - Trial restriction: unless RECEIPT_MODE is exactly "live", receipts go only to the addresses listed in
//   RECEIPT_TEST_RECIPIENTS; any other recipient is refused without sending. Live sending needs the owner's
//   approval, so the default is restricted.
// - Never logs. The donor payload (name, email, lines) is passed in and is never logged or stored here.
// Relative imports only, so Node tests and the Pages Functions can load it.

import { TEST_SUBJECT_PREFIX } from '../contact/environment.ts';
import type { EmailBrand } from '../notify/brand.ts';
import type { NotificationMessage, NotificationSender } from '../notify/sender.ts';
import { escapeHtml, singleLine } from '../notify/text.ts';
import type { DeclarationState } from './recording.ts';
import { type DailyRate, validDailyRate } from './pricing.ts';
import { type FailureCategory, type StageState, type WorkItem, type WorkflowEvent, isWorkRef } from './workflow.ts';

/** The charity's side of a receipt (T-108): passed in, so nothing here belongs to one charity. */
export type ReceiptCharity = {
  readonly brand: EmailBrand;
  /** e.g. for the language, the amounts and the date. */
  readonly locale: string;
  readonly timeZone: string;
  /** The payment provider's name, for the payment reference's label. */
  readonly paymentProvider: string;
  /** Fund names by slug. A donation to a fund that isn't here gets no receipt. */
  readonly fundNames: ReadonlyMap<string, string>;
};

/** One fund line of a donation, in pence, with the daily rate and days it was priced at, if it has them (T-111). */
export type ReceiptLine = { fundSlug: string; amountPence: number } & DailyRate;

/**
 * The donor's details for the receipt: held only in the encrypted temporary store (OD-3,
 * docs/DONATION-WORKFLOW.md), passed in by the caller, never logged.
 */
export type ReceiptPayload = {
  name: string;
  email: string;
  lines: readonly ReceiptLine[];
  /** The donor's optional contribution to processing costs, in pence (0 when they didn't add one). */
  contributionPence: number;
  /** The Gift Aid declaration reference, when the donor made one. */
  giftAidRef: string | null;
};

export type ReceiptInput = {
  workRef: string;
  donorName: string;
  lines: readonly ReceiptLine[];
  contributionPence: number;
  /** When the payment was captured. */
  date: Date;
  /** PayPal capture reference. */
  captureId: string;
  giftAidRef: string | null;
};

export type RenderedReceipt = { subject: string; html: string; text: string; totalPence: number };

export class ReceiptInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReceiptInputError';
  }
}

/** Thrown when the step is called for a work item whose receipt is not due: a caller error, not a send outcome. */
export class ReceiptStepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReceiptStepError';
  }
}

export const receiptSubject = (brand: EmailBrand): string => `Your donation receipt from ${brand.name}`;
export const CONTRIBUTION_LABEL = 'Your contribution to processing costs';

/** The receipt's idempotency reference: the same work item always uses the same one. */
export function receiptKey(workRef: string): string {
  if (!isWorkRef(workRef)) throw new TypeError('invalid work reference');
  return `${workRef}-receipt`;
}

export function fundName(slug: string, fundNames: ReceiptCharity['fundNames']): string {
  const name = fundNames.get(slug);
  if (!name) throw new ReceiptInputError('unknown fund');
  return name;
}

const pence = (value: number, min: number) => Number.isInteger(value) && value >= min && value <= 99_999_999;

export function formatAmount(amountPence: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'GBP' }).format(amountPence / 100);
}

/** " (30 days at £7.00 a day)": the days and rate stored at checkout. Empty for a fund without a daily rate. */
function dailyNote({ dailyRatePence, days }: DailyRate, locale: string): string {
  return days === null ? '' : ` (${days} ${days === 1 ? 'day' : 'days'} at ${formatAmount(dailyRatePence, locale)} a day)`;
}

export function formatReceiptDate(date: Date, { locale, timeZone }: Pick<ReceiptCharity, 'locale' | 'timeZone'>): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(date);
}

/**
 * Renders the receipt. Throws ReceiptInputError on an unknown fund, a bad amount or a bad date. `resolveFund`
 * gives each line's fund name (the charity's own by default; tests pass hostile names to check escaping).
 */
export function renderReceipt(input: ReceiptInput, charity: ReceiptCharity, resolveFund: (slug: string) => string = (slug) => fundName(slug, charity.fundNames)): RenderedReceipt {
  const { brand: B, locale } = charity;
  const C = B.colours;
  const subject = receiptSubject(B);
  if (input.lines.length === 0) throw new ReceiptInputError('no fund lines');
  for (const line of input.lines) {
    if (!pence(line.amountPence, 1)) throw new ReceiptInputError('invalid amount');
    if (!validDailyRate(line)) throw new ReceiptInputError('invalid daily rate');
  }
  if (!pence(input.contributionPence, 0)) throw new ReceiptInputError('invalid contribution');
  if (Number.isNaN(input.date.getTime())) throw new ReceiptInputError('invalid date');

  const rows: [string, string][] = input.lines.map((line) => [resolveFund(line.fundSlug) + dailyNote(line, locale), formatAmount(line.amountPence, locale)]);
  if (input.contributionPence > 0) rows.push([CONTRIBUTION_LABEL, formatAmount(input.contributionPence, locale)]);
  const totalPence = input.lines.reduce((sum, line) => sum + line.amountPence, 0) + input.contributionPence;
  const total = formatAmount(totalPence, locale);

  const details: [string, string][] = [
    ['Date', formatReceiptDate(input.date, charity)],
    [`${charity.paymentProvider} reference`, singleLine(input.captureId)],
    ...(input.giftAidRef ? [['Gift Aid reference', singleLine(input.giftAidRef)] as [string, string]] : []),
    ['Receipt reference', input.workRef],
  ];

  const name = singleLine(input.donorName);
  const greeting = name ? `Dear ${name},` : '';
  const thanks = `Thank you for your donation to ${B.name}. This email is your receipt.`;
  const questions = `If you have a question about this donation, reply to this email or write to ${B.contactEmail}.`;
  const footer = `${B.footerLine} ${B.url}`;
  const heading = `${B.name}: donation receipt`;

  const cell = 'padding:8px 0;border-bottom:1px solid ' + C.surfaceTint + ';';
  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.surfaceTint};font-family:system-ui,sans-serif;color:${C.text};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surfaceTint};padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${C.surface};border-radius:8px;overflow:hidden;">
        <tr><td style="background:${C.primary};color:${C.onPrimary};padding:16px 24px;"><h1 style="margin:0;font-size:20px;font-weight:700;">${escapeHtml(heading)}</h1></td></tr>
        <tr><td style="padding:24px;">
${greeting ? `          <p style="margin:0 0 16px;">${escapeHtml(greeting)}</p>\n` : ''}          <p style="margin:0 0 16px;">${escapeHtml(thanks)}</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 24px;">
            <caption style="text-align:left;font-size:16px;font-weight:700;color:${C.primary};padding:0 0 8px;">Your donation</caption>
            <thead><tr><th scope="col" align="left" style="${cell}">Fund</th><th scope="col" align="right" style="${cell}">Amount</th></tr></thead>
            <tbody>
${rows.map(([label, amount]) => `              <tr><td style="${cell}">${escapeHtml(label)}</td><td align="right" style="${cell}">${escapeHtml(amount)}</td></tr>`).join('\n')}
            </tbody>
            <tfoot><tr><th scope="row" align="left" style="padding:8px 0;">Total</th><td align="right" style="padding:8px 0;font-weight:700;">${escapeHtml(total)}</td></tr></tfoot>
          </table>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <caption style="text-align:left;font-size:16px;font-weight:700;color:${C.primary};padding:0 0 8px;">Details</caption>
            <tbody>
${details.map(([label, value]) => `              <tr><th scope="row" align="left" style="padding:4px 12px 4px 0;color:${C.primary};width:170px;vertical-align:top;">${escapeHtml(label)}</th><td style="padding:4px 0;">${escapeHtml(value)}</td></tr>`).join('\n')}
            </tbody>
          </table>
          <p style="margin:24px 0 0;">${escapeHtml(questions)}</p>
        </td></tr>
        <tr><td style="padding:16px 24px;font-size:12px;color:${C.mutedText};border-top:1px solid ${C.surfaceTint};">${escapeHtml(footer)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    heading,
    '',
    ...(greeting ? [greeting, ''] : []),
    thanks,
    '',
    'Your donation:',
    ...rows.map(([label, amount]) => `${label}: ${amount}`),
    `Total: ${total}`,
    '',
    'Details:',
    ...details.map(([label, value]) => `${label}: ${value}`),
    '',
    questions,
    '',
    footer,
  ].join('\n');

  return { subject, html, text, totalPence };
}

/** Receipt settings for this environment (Cloudflare variables). Names only appear in docs; values never logged. */
export type ReceiptEnv = {
  /** "live" sends to any donor. Anything else, or unset, is restricted to RECEIPT_TEST_RECIPIENTS. */
  RECEIPT_MODE?: string;
  /** Comma-separated controlled internal test addresses allowed while restricted. */
  RECEIPT_TEST_RECIPIENTS?: string;
};

export function receiptLive(env: ReceiptEnv): boolean {
  return env.RECEIPT_MODE === 'live';
}

/** Server-side trial restriction: in restricted mode only listed test addresses may receive a receipt. */
export function recipientAllowed(recipient: string, env: ReceiptEnv): boolean {
  if (receiptLive(env)) return true;
  const allowed = (env.RECEIPT_TEST_RECIPIENTS ?? '')
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(recipient.trim().toLowerCase());
}

/**
 * What the receipt step reports; the caller records it with receiptEvent.
 * `not-ready` means the step refused to run because the donation's permanent record is not settled (recording
 * `done` or `manual`): nothing was attempted, so there is no receipt event to record. It is deliberately not a
 * `failed` outcome, which the workflow counts as a failed delivery attempt (attempts + 1, retry backoff, recovery
 * view), and not `uncertain`, which would claim a receipt may have gone out.
 */
export type ReceiptOutcome =
  | { status: 'done'; ref: string }
  | { status: 'failed'; failure: FailureCategory }
  | { status: 'uncertain' }
  | { status: 'not-ready' };

/** The settled recording states (lib/donation/workflow.ts): recorded, or resolved by the owner. */
const RECORDING_SETTLED: readonly StageState[] = ['done', 'manual'];

/**
 * True only when the work item's recording stage is settled. Anything else, including a missing or malformed
 * recording stage, is not settled.
 */
export function recordingSettled(item: WorkItem): boolean {
  const recording: unknown = (item as { recording?: unknown } | null)?.recording;
  if (!recording || typeof recording !== 'object') return false;
  const state = (recording as { state?: unknown }).state;
  return typeof state === 'string' && RECORDING_SETTLED.includes(state as StageState);
}

/**
 * The workflow event for an outcome, or null for `not-ready` (nothing happened, so nothing is recorded). Only
 * receipt-stage events: the payment state is never part of it.
 */
export function receiptEvent(outcome: ReceiptOutcome): WorkflowEvent | null {
  if (outcome.status === 'not-ready') return null;
  if (outcome.status === 'done') return { type: 'stage-done', stage: 'receipt', ref: outcome.ref };
  if (outcome.status === 'failed') return { type: 'stage-failed', stage: 'receipt', failure: outcome.failure };
  return { type: 'stage-uncertain', stage: 'receipt' };
}

/** When the payment was verified as captured: the receipt's date. */
function capturedAt(item: WorkItem): Date {
  const entry = [...item.audit].reverse().find((e) => e.event === 'capture-verified');
  if (!entry) throw new ReceiptStepError('no verified capture');
  return new Date(entry.at);
}

/**
 * The workflow's receipt step. Call it for a work item whose payment is captured, whose recording is settled and
 * whose receipt is due (`pending`, or `in-progress` once the caller has recorded stage-started).
 * - Recording not settled (`not-started`, `pending` including a retry after failures, `in-progress`, `uncertain`,
 *   or a missing or malformed recording stage): `not-ready`, nothing sent, nothing to record. Checked here as well
 *   as by the workflow (dueStage, stage-started), so no caller can send a receipt for a donation that has no
 *   permanent record.
 * - Already sent (`done`): returns the stored reference without sending again.
 * - `uncertain` (an earlier send may have gone out): returns uncertain without sending, so no duplicate receipt
 *   is sent automatically; the owner looks it up in the Sent folder by its reference and resolves it (#165).
 * - Restricted mode and a recipient not on the test list: `rejected`, nothing sent.
 * - Fund lines that don't add up to the verified total, or an unknown fund: `rejected`, nothing sent.
 * Never changes `item` and never throws for a send problem; a sender that throws counts as uncertain.
 */
export async function sendReceipt(args: { item: WorkItem; payload: ReceiptPayload; sender: NotificationSender; env: ReceiptEnv; charity: ReceiptCharity }): Promise<ReceiptOutcome> {
  const { item, payload, sender, env, charity } = args;
  const key = receiptKey(item.workRef);
  if (item.payment.state !== 'captured' || !item.payment.captureId) throw new ReceiptStepError('payment is not captured');
  if (!recordingSettled(item)) return { status: 'not-ready' };
  const stage = item.receipt;
  if (stage.state === 'done' && stage.ref) return { status: 'done', ref: stage.ref };
  if (stage.state === 'uncertain') return { status: 'uncertain' };
  if (stage.state !== 'pending' && stage.state !== 'in-progress') throw new ReceiptStepError('receipt is not due');

  if (!recipientAllowed(payload.email, env)) return { status: 'failed', failure: 'rejected' };

  let receipt: RenderedReceipt;
  try {
    receipt = renderReceipt({
      workRef: item.workRef,
      donorName: payload.name,
      lines: payload.lines,
      contributionPence: payload.contributionPence,
      date: capturedAt(item),
      captureId: item.payment.captureId,
      giftAidRef: payload.giftAidRef,
    }, charity);
  } catch {
    return { status: 'failed', failure: 'rejected' };
  }
  if (receipt.totalPence !== item.amountPence) return { status: 'failed', failure: 'rejected' };

  let result;
  try {
    result = await sender.send({
      to: payload.email.trim(),
      replyTo: charity.brand.contactEmail,
      subject: receiptLive(env) ? receipt.subject : `${TEST_SUBJECT_PREFIX}${receipt.subject}`,
      html: receipt.html,
      text: receipt.text,
      reference: key,
    });
  } catch {
    return { status: 'uncertain' };
  }
  if (result.status === 'sent') return { status: 'done', ref: result.id ?? key };
  if (result.status === 'failed') return { status: 'failed', failure: result.failure };
  return { status: 'uncertain' };
}

// ---- The confirmation of a Gift Aid declaration made at checkout (T-110, #225) ------------------------------
// Sent in this step, before the receipt. The email itself is given by the caller (for MWT, the Gift Aid form's own).
// It goes out at most once:
// - a definite failure fails the step before the receipt is sent, so the usual retries cover both emails;
// - once it may have gone out, that is noted in the Gift Aid Sheet, and a retry sends the receipt alone;
// - if it can't be noted and the receipt then fails, the step is uncertain: the owner looks, and nothing is sent again.

export type ConfirmationSteps = {
  /** What the Gift Aid Sheet holds: the donation's reference, and whether the confirmation is still to be sent. */
  state: () => Promise<DeclarationState>;
  /** The confirmation email, or null when there is none to send. */
  message: () => NotificationMessage | null;
  sender: NotificationSender;
  /** Notes that it went out. False when that isn't certain. */
  confirmed: () => Promise<boolean>;
  /** Sends the receipt, with the donation's Gift Aid reference. */
  receipt: (giftAidRef: string | null) => Promise<ReceiptOutcome>;
};

export async function confirmThenReceipt(steps: ConfirmationSteps): Promise<ReceiptOutcome> {
  const found = await steps.state();
  if (found.status === 'failed') return found;
  const message = found.confirmationOwed ? steps.message() : null;
  let noted = true;
  if (message) {
    const sent = await steps.sender.send(message).catch(() => ({ status: 'uncertain' as const }));
    if (sent.status === 'failed') return { status: 'failed', failure: sent.failure };
    noted = await steps.confirmed();
  }
  const receipt = await steps.receipt(found.reference);
  return receipt.status === 'failed' && !noted ? { status: 'uncertain' } : receipt;
}
