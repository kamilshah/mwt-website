// Signed requests from the website to an Apps Script web app, HMAC-SHA256 so only this website can use it.
// SHEETS_WEBHOOK_* carries the forms' failure events (lib/contact/opsEvent.ts) and nothing else: contact enquiries
// are never stored (#133). The Gift Aid Sheet uses the same signing with its own settings (lib/giftaid/sheet.ts).
// The website has no other access to Google Drive. Never throws; never logs; callers log status only.
// No imports, so Node can run it in tests and Cloudflare can run it in the function.

export type SheetEnv = {
  /** The failure-events Apps Script web app URL (ends in /exec). Failure alerts are off when unset. */
  SHEETS_WEBHOOK_URL?: string;
  /** Long random value, also stored as WEBHOOK_SECRET in the Apps Script. */
  SHEETS_WEBHOOK_SECRET?: string;
};

export type SheetFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string; redirect?: 'follow' },
) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown> }>;

export type SheetResult = { saved: boolean; status: number | 'off' | 'unreachable'; id?: string };

export function sheetConfigured(env: SheetEnv): boolean {
  return Boolean(env.SHEETS_WEBHOOK_URL && env.SHEETS_WEBHOOK_SECRET && /^https:\/\/script\.google\.com\//.test(env.SHEETS_WEBHOOK_URL));
}

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Signature over "<ts>.<id>.<record JSON>", matching expectedSignature_ in Code.gs. */
export async function signRecord(secret: string, ts: number, id: string, record: object): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${id}.${JSON.stringify(record)}`)));
}

/**
 * Posts one signed record to an Apps Script web app (also used by the Gift Aid Sheet, lib/giftaid/sheet.ts).
 * The record's key order must be fixed by the caller so the Apps Script recomputes the same JSON.
 */
export async function postSignedRecord(url: string, secret: string, ts: number, id: string, record: object, fetchImpl: SheetFetch): Promise<SheetResult> {
  try {
    const sig = await signRecord(secret, ts, id, record);
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ v: 1, ts, id, record, sig }),
      redirect: 'follow',
    });
    const data = (res.ok && res.json ? await res.json().catch(() => ({})) : {}) as { ok?: boolean };
    return { saved: res.ok && data.ok === true, status: res.status, id };
  } catch {
    return { saved: false, status: 'unreachable' };
  }
}
