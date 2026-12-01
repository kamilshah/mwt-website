// Cloudflare Pages Function: POST /api/contact (REQ-CORE-INFO-001).
// Validates server-side and sends an internal email to CONTACT_TO_EMAIL through an HTTP email API
// (Resend-compatible JSON: { from, to, reply_to, subject, html, text } with a Bearer key).
// Nothing is stored. Logs contain status codes only, never anything the visitor typed.

import { emailSubject, renderContactEmail } from '../../lib/contact/emailTemplate.ts';
import { normaliseContact, validateContact } from '../../lib/contact/validate.ts';

export type ContactEnv = {
  CONTACT_TO_EMAIL?: string;
  CONTACT_FROM_EMAIL?: string;
  EMAIL_API_KEY?: string;
  /** Defaults to Resend's endpoint; provider choice is [TBD]. */
  EMAIL_API_URL?: string;
  /** When set, a valid Cloudflare Turnstile token is required (spam protection). */
  TURNSTILE_SECRET_KEY?: string;
};

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

const DEFAULT_EMAIL_API_URL = 'https://api.resend.com/emails';
const MAX_BODY_BYTES = 20_000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Only status codes and fixed labels are ever logged. */
function logEvent(event: string, status?: number) {
  console.error(`[contact] ${event}${status === undefined ? '' : ` (status ${status})`}`);
}

async function readBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new Error('too-large');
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

  if (env.TURNSTILE_SECRET_KEY) {
    const token = input && typeof input === 'object' ? (input as Record<string, unknown>).turnstileToken : undefined;
    if (typeof token !== 'string' || !token || token.length > 2048) {
      logEvent('rejected: missing verification', 403);
      return json(403, { ok: false, error: 'Please complete the verification check and try again.' });
    }
    // The visitor's IP address is deliberately not sent.
    let passed = false;
    try {
      const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token }).toString(),
      });
      const outcome = (res.ok && res.json ? await res.json() : {}) as { success?: boolean };
      passed = outcome.success === true;
    } catch {
      passed = false;
    }
    if (!passed) {
      logEvent('rejected: verification failed', 403);
      return json(403, { ok: false, error: 'Please complete the verification check and try again.' });
    }
  }

  const values = normaliseContact(input);
  const errors = validateContact(values);
  if (Object.keys(errors).length > 0) {
    logEvent('rejected: validation', 422);
    return json(422, { ok: false, errors });
  }

  if (!env.CONTACT_TO_EMAIL || !env.CONTACT_FROM_EMAIL || !env.EMAIL_API_KEY) {
    logEvent('not configured', 503);
    return json(503, { ok: false, error: 'Our contact form is temporarily unavailable.' });
  }

  const { html, text } = renderContactEmail(values);
  try {
    const res = await fetchImpl(env.EMAIL_API_URL || DEFAULT_EMAIL_API_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.EMAIL_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.CONTACT_FROM_EMAIL,
        to: [env.CONTACT_TO_EMAIL],
        reply_to: values.email.trim(),
        subject: emailSubject(values),
        html,
        text,
      }),
    });
    if (!res.ok) {
      logEvent('email API error', res.status);
      return json(502, { ok: false, error: 'We could not send your message right now.' });
    }
  } catch {
    logEvent('email API unreachable', 502);
    return json(502, { ok: false, error: 'We could not send your message right now.' });
  }

  return json(200, { ok: true });
}

export const onRequestPost = ({ request, env }: { request: Request; env: ContactEnv }) => handleContact(request, env);
