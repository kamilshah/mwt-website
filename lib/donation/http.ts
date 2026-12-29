// T-087 (#161): small HTTP helpers shared by the donation Pages Functions (functions/api/donate/). Server-side only.
// Logs carry fixed labels and status codes only: never a basket, a token, a PayPal body or donor details.
// Relative imports only.

import type { PayPalFetch } from '../paypal/client.ts';
import { type DonationScriptEnv, type DonationScriptFetch, appsScriptLedger } from './appsScriptLedger.ts';
import { type CheckoutDetails, parseCheckoutDetails } from './checkoutDetails.ts';
import { type StoreEnv, donationDetailsStore } from './d1Store.ts';
import type { WorkLedger } from './ledger.ts';
import type { TemporaryStore } from './temporaryStore.ts';

/** Largest request body the donation endpoints read, in UTF-8 bytes as received (#149). */
export const MAX_DONATE_BODY_BYTES = 10_000;

export const UNAVAILABLE = 'Online giving is temporarily unavailable. Please try again later.';

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

/** Only fixed labels and status codes are ever logged. */
export function logEvent(endpoint: string, event: string, status?: number) {
  console.error(`[donate/${endpoint}] ${event}${status === undefined ? '' : ` (status ${status})`}`);
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return Boolean(origin) && origin === new URL(request.url).origin;
}

/** Reads a JSON body of at most `limit` UTF-8 bytes. Throws on anything else (too large, not JSON, unparsable). */
export async function readJsonBody(request: Request, limit = MAX_DONATE_BODY_BYTES): Promise<{ value: unknown; raw: string }> {
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > limit) throw new Error('too-large');
  const type = request.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) throw new Error('unsupported');
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return { value: JSON.parse(raw), raw };
}

type EndpointFetch = DonationScriptFetch | PayPalFetch;

/** Where work items are stored. Null: not configured, and every donation endpoint answers 503. */
export type LedgerFor<E> = (env: E, fetchImpl: EndpointFetch, now: () => number) => WorkLedger | null;

/** The donations Sheet's ledger, once its address and secret are set. No order is created without durable state. */
export const connectedLedger: LedgerFor<DonationScriptEnv> = (env, fetchImpl, now) => {
  const setup = appsScriptLedger(env, fetchImpl as DonationScriptFetch, { now });
  return setup.status === 'on' ? setup.ledger : null;
};

/** Where donor details wait, encrypted, until recorded (d1Store.ts). Null: not configured, so no order and no new payment. */
export type StoreFor<E> = (env: E) => TemporaryStore<CheckoutDetails> | null;

/** The encrypted store, once its database and key are set. Only the scheduled run may remove details, never a checkout. */
export const connectedStore: StoreFor<StoreEnv> = (env) => {
  const setup = donationDetailsStore<CheckoutDetails>(env, { parse: parseCheckoutDetails, gate: async () => 'workflow-incomplete' });
  return setup.status === 'on' ? setup.store : null;
};

/** The platform's fetch, called on its own: Cloudflare refuses it as a method of another object. */
export const platformFetch = ((...args: Parameters<typeof fetch>) => fetch(...args)) as unknown as PayPalFetch;
