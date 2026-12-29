// Cloudflare Pages Function: POST /api/contact (REQ-CORE-INFO-001).
// Validates server-side and sends an internal email to CONTACT_TO_EMAIL through the notification interface
// (lib/notify/sender.ts, T-085): the Gmail API (Google Workspace), as the mailbox CONTACT_FROM_EMAIL, with a
// send-only OAuth token.
// The inbox is the only record of an enquiry: it is never written to a Sheet or anywhere else (#133).
// When the visitor ticks "Email me a copy" and copies are enabled, they get a copy (T-012).
// Logs contain status codes only, never anything the visitor typed.

import { COPY_SUBJECT, emailSubject, renderContactEmail, renderCopyEmail } from '../../lib/contact/emailTemplate.ts';
import { subjectFor } from '../../lib/contact/environment.ts';
import { type GmailEnv, gmailConfigured } from '../../lib/contact/gmail.ts';
import { reportFailure } from '../../lib/contact/opsEvent.ts';
import type { SheetEnv } from '../../lib/contact/sheet.ts';
import { TURNSTILE_ACTIONS, turnstileToken, verifyTurnstile } from '../../lib/contact/turnstile.ts';
import { normaliseContact, validateContact, wantsCopy } from '../../lib/contact/validate.ts';
import { createGmailSender, diagnosticStatus } from '../../lib/notify/sender.ts';
import { type RateLimitEnv, checkRateLimit } from '../../lib/security/rateLimit.ts';
import { CONTACT_EMAIL } from '../../lib/site.ts';

export type ContactEnv = GmailEnv & SheetEnv & RateLimitEnv & {
  /** "true" allows "Email me a copy" (also needs Turnstile and the rate limit, so the form cannot be used to send spam). */
  CONTACT_COPY_ENABLED?: string;
  /** Inbox that receives enquiries. */
  CONTACT_TO_EMAIL?: string;
  /** The Workspace mailbox the refresh token belongs to (or one of its verified "send as" aliases). */
  CONTACT_FROM_EMAIL?: string;
  /** Cloudflare Turnstile secret key. Required: without it the form refuses every submission (T-045). */
  TURNSTILE_SECRET_KEY?: string;
};

type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

const MAX_BODY_BYTES = 20_000;
/** Fixed visitor messages: they never include anything internal (T-045). */
const VERIFY_AGAIN = 'The verification check expired or did not work. Please complete it again and resend.';
const UNAVAILABLE = 'Our contact form is temporarily unavailable. Please try again later.';
const LIMITED = 'Too many messages have been sent just now. Please try again later.';

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

/** Only status codes and fixed labels are ever logged. */
function logEvent(event: string, status?: number) {
  console.error(`[contact] ${event}${status === undefined ? '' : ` (status ${status})`}`);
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

export async function handleContact(request: Request, env: ContactEnv, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<Response> {
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed.' });

  // Same-origin only: the form on this site may post here; other sites may not.
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) {
    logEvent('rejected: cross-origin', 403);
    return json(403, { ok: false, error: 'This form can only be sent from the Mercy Welfare Trust website.' });
  }

  let input: unknown;
  try {
    input = await readBody(request);
  } catch {
    logEvent('rejected: unreadable body', 400);
    return json(400, { ok: false, error: 'We could not read your message. Please try again.' });
  }

  // A form that isn't fully set up refuses at once, before using the visitor's verification token.
  if (!env.CONTACT_TO_EMAIL || !env.CONTACT_FROM_EMAIL || !gmailConfigured(env)) {
    logEvent('not configured', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  // Spam protection is mandatory (T-045): nothing is processed until Cloudflare has accepted this form's token.
  if (!env.TURNSTILE_SECRET_KEY) {
    logEvent('not configured: verification', 503);
    return json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }
  const token = turnstileToken(input);
  if (!token) {
    logEvent('rejected: verification (missing-input-response)', 403);
    return json(403, { ok: false, code: 'verification', error: VERIFY_AGAIN });
  }
  const check = await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, fetchImpl, { action: TURNSTILE_ACTIONS.contact });
  if (check.outcome !== 'passed') {
    const status = check.outcome === 'rejected' ? 403 : 503;
    logEvent(`${check.outcome === 'rejected' ? 'rejected' : 'unavailable'}: verification (${check.reason})`, status);
    // Monitoring (T-035): Cloudflare failing or a wrong key is a server-side problem; a rejected visitor is not.
    if (check.outcome !== 'rejected') {
      await reportFailure('contact', check.outcome === 'misconfigured' ? 'verification-misconfigured' : 'verification-unavailable', check.reason, env, fetchImpl);
    }
    return status === 403
      ? json(403, { ok: false, code: 'verification', error: VERIFY_AGAIN })
      : json(503, { ok: false, code: 'unavailable', error: UNAVAILABLE });
  }

  const values = normaliseContact(input);
  const errors = validateContact(values);
  if (Object.keys(errors).length > 0) {
    logEvent('rejected: validation', 422);
    return json(422, { ok: false, errors });
  }

  // How often the form can be used (T-112). If the counter is missing or failing, the message still goes, because
  // Turnstile has passed, but no copy is sent to an address the visitor typed.
  const rate = await checkRateLimit(request, env, 'contact');
  if (rate.status === 'limited') {
    logEvent('rejected: rate limit', 429);
    return json(429, { ok: false, code: 'limited', error: LIMITED }, { 'Retry-After': String(rate.retryAfterSeconds) });
  }
  if (rate.status === 'unavailable') logEvent('rate limit unavailable');

  const copyRequested = wantsCopy(input);
  const visitor = values.email.trim();

  // The charity's own mailbox for this environment sends (T-085): callers never choose the sender.
  const sender = createGmailSender({ from: env.CONTACT_FROM_EMAIL, env, fetch: fetchImpl });

  // 1. Internal email to the charity inbox (decides success). It is sent once and never retried here. An
  // uncertain send (Gmail may have accepted it: a 408 or 5xx answer, or no answer after the request went out) is
  // handled like a failure for the visitor, because delivery is not confirmed and no copy is kept anywhere else
  // (#133), but it is logged as "uncertain" so the inbox owner checks the inbox before treating it as lost.
  let emailed = false;
  let emailStatus: number | string = 'unreachable';
  const { html, text } = renderContactEmail(values);
  const sent = await sender.send({ to: env.CONTACT_TO_EMAIL, replyTo: visitor, subject: subjectFor(request.url, emailSubject(values)), html, text });
  if (sent.status === 'sent') emailed = true;
  else {
    const status = diagnosticStatus(sent);
    if (sent.status === 'uncertain') logEvent('gmail send uncertain', status ?? undefined);
    else if (status !== null) logEvent(`gmail ${sent.diagnostic.stage} error`, status);
    else logEvent('gmail unreachable', 502);
    if (status !== null) emailStatus = status;
  }

  if (!emailed) {
    await reportFailure('contact', 'email-failed', emailStatus, env, fetchImpl);
    return json(502, { ok: false, error: 'We could not send your message right now.' });
  }

  // 2. Copy to the visitor: only when asked, enabled, and both the spam check and the rate limit passed above.
  let copySent = false;
  if (copyRequested && env.CONTACT_COPY_ENABLED === 'true' && rate.status === 'allowed') {
    // The visitor only ever sees the public address (AGENTS.md rule 2), whatever CONTACT_TO_EMAIL is.
    const copy = renderCopyEmail(values, CONTACT_EMAIL);
    const copyResult = await sender.send({ to: visitor, replyTo: CONTACT_EMAIL, subject: subjectFor(request.url, COPY_SUBJECT), html: copy.html, text: copy.text });
    if (copyResult.status === 'sent') copySent = true;
    else if (copyResult.status === 'uncertain') logEvent('copy uncertain', diagnosticStatus(copyResult) ?? undefined);
    else logEvent('copy error', diagnosticStatus(copyResult) ?? 502);
  }

  return json(200, copySent ? { ok: true, copySent: true } : { ok: true });
}

export const onRequestPost = ({ request, env }: { request: Request; env: ContactEnv }) => handleContact(request, env);
