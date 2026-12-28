// Cloudflare Turnstile server-side check, shared by the contact, Gift Aid and donation functions (T-045, T-087).
// The widget in the browser proves nothing on its own: every submission's token is checked here, with
// Cloudflare, before anything is processed. The visitor's IP address is deliberately not sent (it is optional).
// Never throws; never logs; never returns the token or the secret. No imports, so Node can run it in tests and
// Cloudflare can run it in the function.
// Source for the rules below: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
// (read 2026-12-05): tokens last 300 seconds, are single use, are at most 2048 characters, and a retry with the
// same idempotency_key is safe.

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const MAX_TOKEN_LENGTH = 2048;

type Fetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

/**
 * - `passed`: Cloudflare accepted the token for this form.
 * - `rejected`: the visitor must do the check again (missing, invalid, expired or reused token, or a token made
 *   for another form). Answer 403.
 * - `unavailable`: Cloudflare couldn't be reached or failed. Nothing was processed; answer 503 so the visitor
 *   retries later.
 * - `misconfigured`: the secret key is missing or wrong. Answer 503 and fix the Cloudflare settings.
 */
export type TurnstileOutcome = 'passed' | 'rejected' | 'unavailable' | 'misconfigured';
export type TurnstileResult = { readonly outcome: TurnstileOutcome; readonly reason: string };

/** Turnstile `action` names, one per form, so a token made for one form can't be used on another. */
export const TURNSTILE_ACTIONS = { contact: 'contact', giftAid: 'gift-aid', donate: 'donate' } as const;

const REJECTING = new Set(['missing-input-response', 'invalid-input-response', 'timeout-or-duplicate', 'bad-request']);
const MISCONFIGURED = new Set(['missing-input-secret', 'invalid-input-secret']);

/** The token the browser widget added to the submitted form, if it looks like one. */
export function turnstileToken(input: unknown): string | null {
  const token = input && typeof input === 'object' ? (input as Record<string, unknown>).turnstileToken : undefined;
  return typeof token === 'string' && token && token.length <= MAX_TOKEN_LENGTH ? token : null;
}

/** A Cloudflare error code reduced to a fixed, non-personal label that is safe to log. */
function reasonFor(codes: readonly unknown[]): string {
  const known = codes.find((c): c is string => typeof c === 'string' && (REJECTING.has(c) || MISCONFIGURED.has(c) || c === 'internal-error'));
  return known ?? 'not-accepted';
}

async function siteverify(fetchImpl: Fetch, body: string): Promise<{ status: number; data: Record<string, unknown> } | null> {
  try {
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = res.json ? await res.json().catch(() => ({})) : {};
    return { status: res.status, data: data && typeof data === 'object' ? (data as Record<string, unknown>) : {} };
  } catch {
    return null;
  }
}

const failedHard = (reply: { status: number; data: Record<string, unknown> } | null) =>
  !reply || reply.status >= 500 || (Array.isArray(reply.data['error-codes']) && reply.data['error-codes'].includes('internal-error'));

/**
 * Checks a token with Cloudflare. `action` is the form's expected action: a token whose response names a
 * different action is rejected. (Cloudflare's test keys return no action, so a missing action is accepted.)
 * Retries once, with the same idempotency key, when Cloudflare can't be reached or fails.
 */
export async function verifyTurnstile(
  secret: string,
  token: string,
  fetchImpl: Fetch,
  { action, idempotencyKey = crypto.randomUUID() }: { action?: string; idempotencyKey?: string } = {},
): Promise<TurnstileResult> {
  if (!secret) return { outcome: 'misconfigured', reason: 'missing-input-secret' };
  if (!token || token.length > MAX_TOKEN_LENGTH) return { outcome: 'rejected', reason: 'missing-input-response' };
  const body = new URLSearchParams({ secret, response: token, idempotency_key: idempotencyKey }).toString();

  let reply = await siteverify(fetchImpl, body);
  if (failedHard(reply)) reply = await siteverify(fetchImpl, body);
  if (!reply || reply.status >= 500) return { outcome: 'unavailable', reason: reply ? `http-${reply.status}` : 'unreachable' };

  if (reply.data.success === true) {
    const got = reply.data.action;
    if (action && typeof got === 'string' && got !== '' && got !== action) return { outcome: 'rejected', reason: 'wrong-action' };
    return { outcome: 'passed', reason: 'ok' };
  }
  const reason = reasonFor(Array.isArray(reply.data['error-codes']) ? reply.data['error-codes'] : []);
  if (MISCONFIGURED.has(reason)) return { outcome: 'misconfigured', reason };
  if (reason === 'internal-error') return { outcome: 'unavailable', reason };
  return { outcome: 'rejected', reason };
}
