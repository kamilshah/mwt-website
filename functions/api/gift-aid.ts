// Cloudflare Pages Function: POST /api/gift-aid (T-042, specs/05-gift-aid.md).
// 1. Same-origin request, Turnstile spam check (required: this form sends email to an address the visitor types).
// 2. Server-side validation, including the declaration tick. On test hosts, only approved test addresses (T-113).
// 3. Saves the declaration to the private Gift Aid Sheet (decides success: the Sheet is the record).
// 4. Emails a confirmation to the donor and a notice to GIFTAID_NOTIFY_EMAIL, through the Gmail API as
//    CONTACT_FROM_EMAIL (the info@ mailbox), best effort.
// Logs contain status codes and fixed labels only, never anything the donor typed.

import { isListedAddress, isTestHost, subjectFor } from '../../lib/contact/environment.ts';
import { type GmailEnv, GmailError, gmailConfigured, sendWithGmail } from '../../lib/contact/gmail.ts';
import { TURNSTILE_ACTIONS, turnstileToken, verifyTurnstile } from '../../lib/contact/turnstile.ts';
import { DECLARATION_VERSION } from '../../lib/giftaid/declaration.ts';
import { DONOR_SUBJECT, internalSubject, renderDonorConfirmation, renderInternalNotice } from '../../lib/giftaid/emailTemplate.ts';
import { reportFailure } from '../../lib/contact/opsEvent.ts';
import type { SheetEnv } from '../../lib/contact/sheet.ts';
import { type GiftAidSheetEnv, giftAidSheetConfigured, saveDeclaration } from '../../lib/giftaid/sheet.ts';
import { declared, normaliseGiftAid, validateGiftAid } from '../../lib/giftaid/validate.ts';
import { CONTACT_EMAIL } from '../../lib/site.ts';
import { type Observer, type TelemetryEnv, observed } from '../../lib/telemetry/store.ts';

export type GiftAidEnv = GmailEnv &
  TelemetryEnv &
  GiftAidSheetEnv &
  /** The failure-events webhook (T-035); never used for declarations. */
  SheetEnv & {
    /** The Workspace mailbox that sends (the info@ mailbox the Gmail refresh token belongs to). */
    CONTACT_FROM_EMAIL?: string;
    /** Internal mailbox that receives a copy of each declaration. Kept in Cloudflare only, never in the code or on the site. */
    GIFTAID_NOTIFY_EMAIL?: string;
    /** Required: the form is unavailable without the spam check. */
    TURNSTILE_SECRET_KEY?: string;
    /** Comma-separated approved test addresses: the only ones a test host accepts (T-113). Also limits donation receipts. */
    RECEIPT_TEST_RECIPIENTS?: string;
  };

type Fetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string; redirect?: 'follow' },
) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

const MAX_BODY_BYTES = 10_000;
const UNAVAILABLE = 'Our online Gift Aid form is temporarily unavailable.';
const TEST_ADDRESS_ONLY = 'This is a test version of the website. Please use one of the approved test email addresses.';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Only status codes and fixed labels are ever logged. */
function writeLog(event: string, status?: number) {
  console.error(`[gift-aid] ${event}${status === undefined ? '' : ` (status ${status})`}`);
}

async function readBody(request: Request): Promise<unknown> {
  // The limit is in bytes as received (#149): String.length counts UTF-16 code units, so a multibyte body could
  // pass a length check while being several times larger in UTF-8.
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BODY_BYTES) throw new Error('too-large');
  const raw = new TextDecoder().decode(bytes);
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/json')) return JSON.parse(raw);
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  throw new Error('unsupported');
}

export function giftAidConfigured(env: GiftAidEnv): boolean {
  return Boolean(env.TURNSTILE_SECRET_KEY && env.CONTACT_FROM_EMAIL && env.GIFTAID_NOTIFY_EMAIL && gmailConfigured(env) && giftAidSheetConfigured(env));
}

export async function handleGiftAid(
  request: Request,
  env: GiftAidEnv,
  fetchImpl: Fetch = fetch as unknown as Fetch,
  now: () => Date = () => new Date(),
  observe?: Observer,
): Promise<Response> {
  const logEvent = (event: string, status?: number) => {
    writeLog(event, status);
    observe?.log(event, status); // T-120
  };
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed.' });

  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) {
    logEvent('rejected: cross-origin', 403);
    return json(403, { ok: false, error: 'This form can only be sent from the Mercy Welfare Trust website.' });
  }

  if (!giftAidConfigured(env)) {
    logEvent('not configured', 503);
    return json(503, { ok: false, error: UNAVAILABLE });
  }

  let input: unknown;
  try {
    input = await readBody(request);
  } catch {
    logEvent('rejected: unreadable body', 400);
    return json(400, { ok: false, error: 'We could not read your declaration. Please try again.' });
  }

  // Spam protection is mandatory (T-045): nothing is processed until Cloudflare has accepted this form's token.
  const token = turnstileToken(input);
  const check = token
    ? await verifyTurnstile(env.TURNSTILE_SECRET_KEY as string, token, fetchImpl, { action: TURNSTILE_ACTIONS.giftAid })
    : { outcome: 'rejected' as const, reason: 'missing-input-response' };
  if (check.outcome !== 'passed') {
    const rejected = check.outcome === 'rejected';
    logEvent(`${rejected ? 'rejected' : 'unavailable'}: verification (${check.reason})`, rejected ? 403 : 503);
    // Monitoring (T-035): only server-side problems are reported, never a rejected visitor.
    if (!rejected) {
      await reportFailure('gift-aid', check.outcome === 'misconfigured' ? 'verification-misconfigured' : 'verification-unavailable', check.reason, env, fetchImpl);
    }
    return rejected
      ? json(403, { ok: false, code: 'verification', error: 'The verification check expired or did not work. Please complete it again and resend.' })
      : json(503, { ok: false, code: 'unavailable', error: 'The online Gift Aid form is temporarily unavailable. Please try again later.' });
  }

  const values = normaliseGiftAid(input);
  const errors = validateGiftAid(values, declared(input));
  if (Object.keys(errors).length > 0) {
    logEvent('rejected: validation', 422);
    return json(422, { ok: false, errors });
  }

  // On the trial site and other test hosts, only approved test addresses may be used (T-113, #132): the page is open to
  // anyone with the link, and nobody else's details may be saved or emailed. The live domain has no such limit.
  if (isTestHost(request.url) && !isListedAddress(values.email, env.RECEIPT_TEST_RECIPIENTS)) {
    logEvent('rejected: not a test address', 422);
    return json(422, { ok: false, errors: { email: TEST_ADDRESS_ONLY } });
  }

  // The Sheet is the record of the declaration: nothing is emailed unless it was saved.
  const saved = await saveDeclaration({ ...values, declarationVersion: DECLARATION_VERSION }, env, fetchImpl, () => now().getTime());
  if (!saved.saved || !saved.id) {
    logEvent('sheet error', typeof saved.status === 'number' ? saved.status : 502);
    await reportFailure('gift-aid', 'sheet-failed', saved.status, env, fetchImpl);
    return json(502, { ok: false, error: 'We could not save your declaration just now. Please try again later.' });
  }

  const declaration = { values, reference: saved.id, date: now() };
  const from = env.CONTACT_FROM_EMAIL as string;

  // Donor confirmation: replies go to the public address only (AGENTS.md rule 2).
  let confirmationSent = false;
  const donor = renderDonorConfirmation(declaration);
  try {
    await sendWithGmail({ from, to: values.email, replyTo: CONTACT_EMAIL, subject: subjectFor(request.url, DONOR_SUBJECT), ...donor }, env, fetchImpl);
    confirmationSent = true;
  } catch (error) {
    logEvent('confirmation error', error instanceof GmailError ? error.status : 502);
    await reportFailure('gift-aid', 'email-failed', error instanceof GmailError ? error.status : 'unreachable', env, fetchImpl);
  }

  const notice = renderInternalNotice(declaration);
  try {
    await sendWithGmail(
      { from, to: env.GIFTAID_NOTIFY_EMAIL as string, replyTo: values.email, subject: subjectFor(request.url, internalSubject(saved.id)), ...notice },
      env,
      fetchImpl,
    );
  } catch (error) {
    logEvent('notice error', error instanceof GmailError ? error.status : 502);
    await reportFailure('gift-aid', 'email-failed', error instanceof GmailError ? error.status : 'unreachable', env, fetchImpl);
  }

  return json(200, { ok: true, reference: saved.id, confirmationSent });
}

export const onRequestPost = (context: { request: Request; env: GiftAidEnv }) => observed('gift-aid', context, (observe) => handleGiftAid(context.request, context.env, undefined, undefined, observe));
