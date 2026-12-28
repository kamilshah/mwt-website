// T-087 (#161): small HTTP helpers shared by the donation Pages Functions (functions/api/donate/). Server-side only.
// Logs carry fixed labels and status codes only: never a basket, a token, a PayPal body or donor details.
// Relative imports only.

import type { CheckoutDetails } from './checkoutDetails.ts';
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

/**
 * Where work items are stored. The production adapter (lib/donation/appsScriptLedger.ts) is not connected yet (#164), so by
 * default there is no ledger and every donation endpoint answers 503: no order is created without durable state.
 */
export type LedgerFor<E> = (env: E) => WorkLedger | null;
export const noLedger = (): WorkLedger | null => null;

/** Where donor details wait, encrypted, until recorded (d1Store.ts). Not connected yet (#164): no store, no order. */
export type StoreFor<E> = (env: E) => TemporaryStore<CheckoutDetails> | null;
export const noStore = (): TemporaryStore<CheckoutDetails> | null => null;
