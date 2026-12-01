// T-042: sends one Gift Aid declaration to the Apps Script attached to the private Gift Aid Sheet
// (integrations/google-sheet/GiftAid.gs), signed with HMAC-SHA256 so only this website can add rows.
// The website has no other access to Google Drive. Never throws; never logs; callers log status only.
// Relative imports only, so Node can run it in tests and Cloudflare can run it in the function.

import { type SheetFetch, type SheetResult, postSignedRecord } from '../contact/sheet.ts';
import type { GiftAidValues } from './validate.ts';

export type GiftAidSheetEnv = {
  /** Apps Script web app URL for the Gift Aid Sheet (ends in /exec). The form is unavailable when unset. */
  GIFTAID_SHEETS_WEBHOOK_URL?: string;
  /** Long random value, also stored as WEBHOOK_SECRET in the Gift Aid Apps Script. */
  GIFTAID_SHEETS_WEBHOOK_SECRET?: string;
};

export type GiftAidRecord = GiftAidValues & { declarationVersion: string };

export function giftAidSheetConfigured(env: GiftAidSheetEnv): boolean {
  return Boolean(
    env.GIFTAID_SHEETS_WEBHOOK_URL && env.GIFTAID_SHEETS_WEBHOOK_SECRET && /^https:\/\/script\.google\.com\//.test(env.GIFTAID_SHEETS_WEBHOOK_URL),
  );
}

/** Short reference given to the donor and shown in the Sheet, e.g. GA-1a2b3c4d. */
export function newGiftAidReference(): string {
  return `GA-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

export async function saveDeclaration(
  record: GiftAidRecord,
  env: GiftAidSheetEnv,
  fetchImpl: SheetFetch,
  now: () => number = Date.now,
  makeId: () => string = newGiftAidReference,
): Promise<SheetResult> {
  if (!giftAidSheetConfigured(env)) return { saved: false, status: 'off' };
  // Key order is fixed so the Apps Script recomputes the same JSON for the signature.
  const ordered: GiftAidRecord = {
    title: record.title,
    firstName: record.firstName,
    surname: record.surname,
    houseNameOrNumber: record.houseNameOrNumber,
    street: record.street,
    town: record.town,
    postcode: record.postcode,
    email: record.email,
    declarationVersion: record.declarationVersion,
  };
  return postSignedRecord(env.GIFTAID_SHEETS_WEBHOOK_URL as string, env.GIFTAID_SHEETS_WEBHOOK_SECRET as string, now(), makeId(), ordered, fetchImpl);
}
