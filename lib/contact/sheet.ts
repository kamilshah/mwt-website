// T-011 (specs/03 REQ-DATA-001): sends one contact query to the Apps Script attached to the queries Sheet
// (integrations/google-sheet/Code.gs), signed with HMAC-SHA256 so only this website can add rows.
// The website has no other access to Google Drive. Never throws; never logs; callers log status only.
// No imports, so Node can run it in tests and Cloudflare can run it in the function.

export type SheetEnv = {
  /** The Apps Script web app URL (ends in /exec). Feature is off when unset. */
  SHEETS_WEBHOOK_URL?: string;
  /** Long random value, also stored as WEBHOOK_SECRET in the Apps Script. */
  SHEETS_WEBHOOK_SECRET?: string;
};

export type SheetRecord = {
  title: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  copyRequested: boolean;
  /** T-035: false when the notification email to the inbox failed, so the weekly report can flag it. */
  emailed: boolean;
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

/** Short reference shown in the Sheet, e.g. Q-1a2b3c4d. */
export function newReference(): string {
  return `Q-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

export async function saveToSheet(
  record: SheetRecord,
  env: SheetEnv,
  fetchImpl: SheetFetch,
  now: () => number = Date.now,
  makeId: () => string = newReference,
): Promise<SheetResult> {
  if (!sheetConfigured(env)) return { saved: false, status: 'off' };
  const ts = now();
  const id = makeId();
  // Key order is fixed so the Apps Script recomputes the same JSON.
  const ordered: SheetRecord = {
    title: record.title,
    name: record.name,
    email: record.email,
    subject: record.subject,
    message: record.message,
    copyRequested: record.copyRequested,
    emailed: record.emailed,
  };
  return postSignedRecord(env.SHEETS_WEBHOOK_URL as string, env.SHEETS_WEBHOOK_SECRET as string, ts, id, ordered, fetchImpl);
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
