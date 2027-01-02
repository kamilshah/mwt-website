// T-087 (#161): a minimal PayPal REST client for the donation functions. Server-side only.
// - Environment selection fails closed (#129): the sandbox by default; the live API only when PAYPAL_MODE is
//   "live" AND PAYPAL_LIVE_APPROVED is "true" (an owner-only switch). Any other combination of those two settings is
//   a configuration error, and no call is made to PayPal at all.
// - Credentials and tokens never leave this module: they are not logged, returned or put in error values.
// - Every failure is one of five fixed categories. From PayPal's error body only a listed code is taken (the issue or the
//   error name and the debug ID), and only `onFailure` gets them (T-120). The rest of the body is dropped.
// - fetch is injected, so tests run without a network. Relative imports only.
//
// PayPal REST API references (read 2026-12-06): OAuth 2.0 client credentials (POST /v1/oauth2/token), Orders v2
// (POST /v2/checkout/orders, GET /v2/checkout/orders/{id}, POST /v2/checkout/orders/{id}/capture), and webhook
// verification (POST /v1/notifications/verify-webhook-signature). PayPal-Request-Id makes a repeated create or
// capture return the first result instead of acting twice.

import type { OrderToCreate, PaymentProvider, ProviderResult } from '../donation/paymentProvider.ts';
import { DEBUG_ID_RE, paypalCode } from '../donation/paypalCodes.ts';
import { returnUrls } from '../donation/paypalReturn.ts';
import { penceToValue } from '../donation/pricing.ts';
import { type FailureCategory, isOrderId, paypalRequestId } from '../donation/workflow.ts';
import { assessCapture } from './verify.ts';

export const SANDBOX_BASE_URL = 'https://api-m.sandbox.paypal.com';
export const LIVE_BASE_URL = 'https://api-m.paypal.com';
/**
 * PayPal's page for one order: the address of the `payer-action` link in its answer to a new order (read 2027-01-01). Built here
 * because a repeated submission finds its order in the ledger, where there is no such answer.
 */
export const SANDBOX_APPROVAL_URL = 'https://www.sandbox.paypal.com/checkoutnow?token=';
export const LIVE_APPROVAL_URL = 'https://www.paypal.com/checkoutnow?token=';
export const DEFAULT_TIMEOUT_MS = 10_000;

/** Item name for the optional contribution. It is a gift to the charity, never described as PayPal's fee. */
export const CONTRIBUTION_ITEM_NAME = 'Optional contribution to the charity';

export type PayPalEnv = {
  /** "sandbox" (or unset) for the sandbox; "live" only with PAYPAL_LIVE_APPROVED. */
  PAYPAL_MODE?: string;
  /** Owner-only switch (#129). "true" together with PAYPAL_MODE=live selects the live API. */
  PAYPAL_LIVE_APPROVED?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
};

export type PayPalFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json?: () => Promise<unknown>; headers?: { get(name: string): string | null } }>;

/** One failed call to PayPal, for finding the cause (T-120): fixed words and PayPal's own codes. Nothing about a donor. */
export type PayPalCallFailure = {
  step: 'token' | 'create order' | 'get order' | 'capture' | 'verify webhook';
  failure: FailureCategory;
  /** Null: PayPal didn't answer. */
  status: number | null;
  issue: string | null;
  debugId: string | null;
};
export type PayPalClientOptions = { timeoutMs?: number; onFailure?: (failure: PayPalCallFailure) => void };

export type PayPalResult<T> = ProviderResult<T>;

export type PayPalConfig =
  | { ok: true; mode: 'sandbox' | 'live'; baseUrl: string }
  | { ok: false; failure: 'misconfigured'; reason: 'mode' | 'credentials' };

const blank = (v: string | undefined) => v === undefined || v === '';

/** Which PayPal environment to use, or why none may be used. Never returns a credential. */
export function paypalConfig(env: PayPalEnv): PayPalConfig {
  const mode = env.PAYPAL_MODE;
  const approved = env.PAYPAL_LIVE_APPROVED;
  let selected: 'sandbox' | 'live';
  if ((blank(mode) || mode === 'sandbox') && (blank(approved) || approved === 'false')) selected = 'sandbox';
  else if (mode === 'live' && approved === 'true') selected = 'live';
  else return { ok: false, failure: 'misconfigured', reason: 'mode' };
  if (blank(env.PAYPAL_CLIENT_ID) || blank(env.PAYPAL_CLIENT_SECRET)) return { ok: false, failure: 'misconfigured', reason: 'credentials' };
  return { ok: true, mode: selected, baseUrl: selected === 'live' ? LIVE_BASE_URL : SANDBOX_BASE_URL };
}

/** The fields of PayPal's webhook transmission headers that verification needs. */
export type WebhookHeaders = {
  authAlgo: string;
  certUrl: string;
  transmissionId: string;
  transmissionSig: string;
  transmissionTime: string;
};

/** The first PaymentProvider (T-108), with what only PayPal's own endpoints need. */
export type PayPalClient = PaymentProvider & {
  readonly mode: 'sandbox' | 'live';
  createOrder(workRef: string, order: OrderToCreate, siteOrigin: string): Promise<PayPalResult<{ orderId: string; status: string }>>;
  /** PayPal's page where the donor signs in and pays this order. */
  approvalUrl(orderId: string): string;
  /** True only when PayPal answers SUCCESS. `rawEvent` is the webhook body exactly as received (verified as-is). */
  verifyWebhook(headers: WebhookHeaders, rawEvent: string): Promise<PayPalResult<boolean>>;
};

function categorise(status: number): FailureCategory {
  if (status === 401 || status === 403) return 'misconfigured';
  if (status === 408 || status === 429 || status >= 500) return 'unavailable';
  return 'rejected';
}

/** PayPal's code in an error answer, only as one from the fixed list ('paypal-other' for any other word), and its reference. */
function errorCodes(body: unknown, header: string | null): Pick<PayPalCallFailure, 'issue' | 'debugId'> {
  const { name, error, details, debug_id } = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const issue = Array.isArray(details) ? (details[0] as { issue?: unknown } | null)?.issue : undefined;
  const word = [issue, name, error].find((v): v is string => typeof v === 'string' && v !== '');
  const debugId = [debug_id, header].find((v): v is string => typeof v === 'string' && DEBUG_ID_RE.test(v));
  return { issue: word === undefined ? null : paypalCode(word), debugId: debugId ?? null };
}

/** PayPal purchase-unit body: one line per fund (sku = the Treasurer's fund code) plus the contribution line. */
export function orderBody(workRef: string, order: OrderToCreate, siteOrigin: string) {
  const money = (pence: number) => ({ currency_code: order.currency, value: penceToValue(pence) });
  const items = order.lines.map((l) => ({ name: l.name.slice(0, 127), sku: l.code, quantity: '1', category: 'DONATION', unit_amount: money(l.amountPence) }));
  if (order.contributionPence > 0) items.push({ name: CONTRIBUTION_ITEM_NAME, sku: 'CONTRIBUTION', quantity: '1', category: 'DONATION', unit_amount: money(order.contributionPence) });
  return {
    intent: 'CAPTURE',
    // A donation has no delivery. Unless told so, PayPal uses the delivery address on the payer's account (T-122, #267).
    // The donor pays on PayPal's page in the same tab and comes back (T-134). PAY_NOW: nothing is left to confirm here.
    payment_source: { paypal: { experience_context: { shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW', ...returnUrls(siteOrigin, workRef) } } },
    purchase_units: [
      {
        reference_id: workRef,
        custom_id: workRef,
        // Shown to the donor in PayPal's emails and history, and to the charity, so either can quote it (T-125).
        invoice_id: workRef,
        amount: { ...money(order.totalPence), breakdown: { item_total: money(order.totalPence) } },
        items,
      },
    ],
  };
}

export function createPayPalClient(env: PayPalEnv, fetchImpl: PayPalFetch, { timeoutMs = DEFAULT_TIMEOUT_MS, onFailure }: PayPalClientOptions = {}): PayPalResult<PayPalClient> {
  const config = paypalConfig(env);
  if (!config.ok) return { ok: false, failure: 'misconfigured' };
  const { baseUrl, mode } = config;
  const basic = btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`);

  async function call(step: PayPalCallFailure['step'], path: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<PayPalResult<unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let status: number | null = null;
    let debugHeader: string | null = null;
    const failed = (failure: FailureCategory, body?: unknown) => {
      onFailure?.({ step, failure, status, ...errorCodes(body, debugHeader) });
      return { ok: false as const, failure };
    };
    try {
      const res = await fetchImpl(`${baseUrl}${path}`, { ...init, signal: controller.signal });
      status = res.status;
      debugHeader = res.headers?.get('paypal-debug-id') ?? null;
      if (!res.ok) {
        // Read only for the codes, and only when someone wants them. An unreadable body changes nothing.
        const body = onFailure && res.json ? await res.json().catch(() => undefined) : undefined;
        return { ...failed(categorise(res.status), body), ...(res.status === 404 && { notFound: true as const }) };
      }
      try {
        const data = res.json ? await res.json() : undefined;
        return data && typeof data === 'object' ? { ok: true, value: data } : failed('invalid-response');
      } catch {
        return failed('invalid-response');
      }
    } catch (error) {
      const name = error && typeof error === 'object' && 'name' in error ? (error as { name: unknown }).name : '';
      return failed(controller.signal.aborted || name === 'AbortError' || name === 'TimeoutError' ? 'timeout' : 'unavailable');
    } finally {
      clearTimeout(timer);
    }
  }

  async function token(): Promise<PayPalResult<string>> {
    const reply = await call('token', '/v1/oauth2/token', {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: 'grant_type=client_credentials',
    });
    if (!reply.ok) return reply;
    const access = (reply.value as Record<string, unknown>).access_token;
    return typeof access === 'string' && access ? { ok: true, value: access } : { ok: false, failure: 'invalid-response' };
  }

  async function authed(step: PayPalCallFailure['step'], path: string, method: string, extra: Record<string, string>, body?: string): Promise<PayPalResult<unknown>> {
    const t = await token();
    if (!t.ok) return { ok: false, failure: t.failure };
    const reply = await call(step, path, { method, headers: { Authorization: `Bearer ${t.value}`, 'Content-Type': 'application/json', Accept: 'application/json', ...extra }, body });
    return reply.ok || method === 'GET' ? reply : { ok: false, failure: reply.failure };
  }

  return {
    ok: true,
    value: {
      mode,
      assess: assessCapture,
      approvalUrl: (orderId) => `${mode === 'live' ? LIVE_APPROVAL_URL : SANDBOX_APPROVAL_URL}${encodeURIComponent(orderId)}`,
      async createOrder(workRef, order, siteOrigin) {
        const reply = await authed('create order', '/v2/checkout/orders', 'POST', { 'PayPal-Request-Id': paypalRequestId(workRef, 'create') }, JSON.stringify(orderBody(workRef, order, siteOrigin)));
        if (!reply.ok) return reply;
        const { id, status } = reply.value as Record<string, unknown>;
        if (!isOrderId(id) || typeof status !== 'string') return { ok: false, failure: 'invalid-response' };
        return { ok: true, value: { orderId: id, status } };
      },
      async getOrder(orderId) {
        if (!isOrderId(orderId)) return { ok: false, failure: 'rejected' };
        return authed('get order', `/v2/checkout/orders/${orderId}`, 'GET', {});
      },
      async captureOrder(workRef, orderId) {
        if (!isOrderId(orderId)) return { ok: false, failure: 'rejected' };
        return authed(
          'capture',
          `/v2/checkout/orders/${orderId}/capture`,
          'POST',
          { 'PayPal-Request-Id': paypalRequestId(workRef, 'capture'), Prefer: 'return=representation' },
          '{}',
        );
      },
      async verifyWebhook(headers, rawEvent) {
        if (blank(env.PAYPAL_WEBHOOK_ID)) return { ok: false, failure: 'misconfigured' };
        // The event goes back to PayPal byte for byte: re-serialising parsed JSON can change it and fail verification.
        const envelope = JSON.stringify({
          auth_algo: headers.authAlgo,
          cert_url: headers.certUrl,
          transmission_id: headers.transmissionId,
          transmission_sig: headers.transmissionSig,
          transmission_time: headers.transmissionTime,
          webhook_id: env.PAYPAL_WEBHOOK_ID,
        });
        const body = `${envelope.slice(0, -1)},"webhook_event":${rawEvent}}`;
        const reply = await authed('verify webhook', '/v1/notifications/verify-webhook-signature', 'POST', {}, body);
        if (!reply.ok) return reply;
        const status = (reply.value as Record<string, unknown>).verification_status;
        if (status !== 'SUCCESS' && status !== 'FAILURE') return { ok: false, failure: 'invalid-response' };
        return { ok: true, value: status === 'SUCCESS' };
      },
    },
  };
}
