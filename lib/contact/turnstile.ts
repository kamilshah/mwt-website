// Cloudflare Turnstile server-side check, shared by the contact and Gift Aid form functions.
// The visitor's IP address is deliberately not sent. Never throws; never logs.
// No imports, so Node can run it in tests and Cloudflare can run it in the function.

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

type Fetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

/** The token the browser widget added to the submitted form, if it looks like one. */
export function turnstileToken(input: unknown): string | null {
  const token = input && typeof input === 'object' ? (input as Record<string, unknown>).turnstileToken : undefined;
  return typeof token === 'string' && token && token.length <= 2048 ? token : null;
}

export async function verifyTurnstile(secret: string, token: string, fetchImpl: Fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token }).toString(),
    });
    const outcome = (res.ok && res.json ? await res.json() : {}) as { success?: boolean };
    return outcome.success === true;
  } catch {
    return false;
  }
}
