// Sends the contact-form notification through the Gmail API (Google Workspace) over HTTPS.
// Uses an OAuth refresh token limited to the gmail.send scope: it can send mail but cannot read
// the mailbox. No imports, so Node can run it in tests and Cloudflare can run it in the function.
// Never logs anything: callers log status codes only.

export type GmailEnv = {
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
};

export type GmailFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

export type OutgoingEmail = {
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
};

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

export class GmailError extends Error {
  readonly stage: 'token' | 'send';
  readonly status: number;
  constructor(stage: 'token' | 'send', status: number) {
    super(`gmail ${stage} failed (status ${status})`);
    this.stage = stage;
    this.status = status;
  }
}

export function gmailConfigured(env: GmailEnv): boolean {
  return Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
}

function utf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** base64url without padding, as the Gmail API expects for `raw`. */
export function base64Url(value: string): string {
  return utf8Base64(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** One header line: CR/LF removed so no value can add headers; non-ASCII encoded (RFC 2047). */
export function headerValue(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${utf8Base64(clean)}?=`;
}

/** Plain email addresses only (already validated by the form); anything else is rejected. */
function address(value: string): string {
  const clean = value.trim();
  if (!/^[^\s<>()",;:\\@]+@[^\s<>()",;:\\@]+\.[^\s<>()",;:\\@]+$/.test(clean)) throw new Error('invalid address');
  return clean;
}

function wrap(base64: string): string {
  return base64.replace(/.{1,76}/g, '$&\r\n').trimEnd();
}

/** RFC 5322 message with plain-text and HTML parts, both base64-encoded UTF-8. */
export function buildMimeMessage(email: OutgoingEmail, boundary = `mwt-${crypto.randomUUID()}`): string {
  const lines = [
    `From: ${address(email.from)}`,
    `To: ${address(email.to)}`,
    `Reply-To: ${address(email.replyTo)}`,
    `Subject: ${headerValue(email.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(utf8Base64(email.text)),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(utf8Base64(email.html)),
    `--${boundary}--`,
    '',
  ];
  return lines.join('\r\n');
}

async function accessToken(env: GmailEnv, fetchImpl: GmailFetch): Promise<string> {
  const res = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID ?? '',
      client_secret: env.GMAIL_CLIENT_SECRET ?? '',
      refresh_token: env.GMAIL_REFRESH_TOKEN ?? '',
      grant_type: 'refresh_token',
    }).toString(),
  });
  const data = (res.ok && res.json ? await res.json() : {}) as { access_token?: unknown };
  if (!res.ok || typeof data.access_token !== 'string' || !data.access_token) throw new GmailError('token', res.status);
  return data.access_token;
}

/** Exchanges the refresh token for an access token, then sends the message as the signed-in mailbox. */
export async function sendWithGmail(email: OutgoingEmail, env: GmailEnv, fetchImpl: GmailFetch): Promise<void> {
  const token = await accessToken(env, fetchImpl);
  const res = await fetchImpl(GMAIL_SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: base64Url(buildMimeMessage(email)) }),
  });
  if (!res.ok) throw new GmailError('send', res.status);
}
