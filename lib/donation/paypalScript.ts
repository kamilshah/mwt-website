// T-105 (#197): loads PayPal's button script in the browser. The client ID comes from the site's own server, which gives
// it out only when online payment is on and PayPal's settings are valid. Any problem (no answer, a blocked or slow
// script) gives 'failed', so the page can offer another way to give. No donor details are involved, and nothing here
// is specific to one charity. Relative imports only.

import { deviceHasApplePay } from './applePay.ts';

export const PAYPAL_SDK_URL = 'https://www.paypal.com/sdk/js';
/** For both steps together: the client ID and the script. */
export const SCRIPT_TIMEOUT_MS = 15_000;

/**
 * The only PayPal error codes this code passes on, in the browser (its script) and on the server (lib/paypal/client.ts). Any other becomes 'paypal-other', and the debug ID
 * still finds it. From PayPal's Orders v2 errors (developer.paypal.com/api/rest/reference/orders/v2/errors) and general
 * responses (developer.paypal.com/api/rest/responses), read 2026-12-31. The lower-case ones are OAuth 2.0's (RFC 6749 and 6750).
 */
export const PAYPAL_ISSUES = [
  'AMOUNT_MISMATCH', 'APPLE_PAY_AMOUNT_MISMATCH', 'AUTHENTICATION_FAILURE', 'BILLING_ADDRESS_INVALID', 'COMPLIANCE_VIOLATION', 'CONSENT_NEEDED', 'CONTINGENCY_NOT_SUCCESSFUL', 'DECIMAL_PRECISION',
  'DECLINED_DUE_TO_RELATED_TXN', 'DONATION_ITEMS_NOT_SUPPORTED', 'DUPLICATE_INVOICE_ID', 'INSTRUMENT_DECLINED', 'INTERNAL_SERVER_ERROR', 'INVALID_ACCOUNT_STATUS',
  'INVALID_CLIENT', 'INVALID_CURRENCY_CODE', 'INVALID_PARAMETER_SYNTAX', 'INVALID_PARAMETER_VALUE', 'INVALID_REQUEST', 'INVALID_RESOURCE_ID', 'INVALID_STRING_LENGTH',
  'INVALID_TOKEN', 'ITEM_CATEGORY_NOT_SUPPORTED_BY_PAYMENT_SOURCE', 'ITEM_TOTAL_MISMATCH', 'ITEM_TOTAL_REQUIRED', 'MALFORMED_REQUEST_JSON', 'MAX_NUMBER_OF_PAYMENT_ATTEMPTS_EXCEEDED', 'MAX_VALUE_EXCEEDED',
  'MISSING_REQUIRED_PARAMETER', 'NOT_AUTHORIZED', 'NOT_ENABLED_FOR_APPLE_PAY', 'NOT_ENABLED_FOR_CARD_PROCESSING', 'NOT_ENABLED_FOR_PAYMENT_SOURCE', 'ONLY_ONE_PAYMENT_SOURCE_ALLOWED', 'ORDER_ALREADY_CAPTURED',
  'ORDER_COMPLETION_IN_PROGRESS', 'ORDER_EXPIRED', 'ORDER_IS_PENDING_APPROVAL', 'ORDER_NOT_APPROVED', 'PAYEE_ACCOUNT_INVALID', 'PAYEE_ACCOUNT_LOCKED_OR_CLOSED', 'PAYEE_ACCOUNT_NOT_VERIFIED',
  'PAYEE_ACCOUNT_RESTRICTED', 'PAYEE_BLOCKED_TRANSACTION', 'PAYEE_NOT_CONSENTED', 'PAYER_ACCOUNT_LOCKED_OR_CLOSED', 'PAYER_ACCOUNT_RESTRICTED', 'PAYER_ACTION_REQUIRED',
  'PAYER_CANNOT_PAY', 'PAYMENT_ALREADY_APPROVED', 'PAYMENT_DENIED', 'PAYMENT_SOURCE_CANNOT_BE_USED', 'PAYMENT_SOURCE_DECLINED_BY_PROCESSOR', 'PERMISSION_DENIED',
  'PERMISSION_DENIED_FOR_DONATION_ITEMS', 'PREVIOUS_REQUEST_IN_PROGRESS', 'RATE_LIMIT_REACHED', 'REDIRECT_PAYER_FOR_ALTERNATE_FUNDING', 'RESOURCE_CONFLICT',
  'RESOURCE_NOT_FOUND', 'SERVICE_UNAVAILABLE', 'TRANSACTION_BLOCKED_BY_PAYEE', 'TRANSACTION_LIMIT_EXCEEDED', 'TRANSACTION_RECEIVING_LIMIT_EXCEEDED',
  'TRANSACTION_REFUSED', 'UNAUTHORIZED_CLIENT', 'UNPROCESSABLE_ENTITY', 'UNSUPPORTED_GRANT_TYPE', 'invalid_client', 'invalid_request', 'invalid_scope', 'invalid_token',
  'unauthorized_client', 'unsupported_grant_type',
];
/** PayPal's word for what went wrong, as one from the list. */
export const paypalCode = (word: string): string => (PAYPAL_ISSUES.includes(word) ? word : 'paypal-other');
/** PayPal's reference: hexadecimal, with a digit and a letter. A plain word or phone number doesn't fit, but a disguised one could. */
export const DEBUG_ID_RE = /^(?=.*\d)(?=.*[a-f])[0-9a-f]{10,16}$/;

export type PayPalScriptResult = 'ready' | 'failed';
/** Why it failed, for the trial site's telemetry (T-120). */
export type ScriptFailure = 'config-refused' | 'config-unreachable' | 'config-invalid' | 'script-timeout' | 'script-blocked' | 'script-empty';

const loaded = () => typeof (window as { paypal?: unknown }).paypal === 'object';

export function paypalScriptUrl(clientId: string, currency: string, applePay = false): string {
  return `${PAYPAL_SDK_URL}?${new URLSearchParams({ 'client-id': clientId, currency, intent: 'capture', components: applePay ? 'buttons,applepay' : 'buttons' })}`;
}

/** Asks `configUrl` for the client ID, then adds PayPal's script. Once `signal` is aborted, no script is added. */
export async function loadPayPalScript(configUrl: string, currency: string, signal: AbortSignal, onFailure?: (why: ScriptFailure) => void): Promise<PayPalScriptResult> {
  const failed = (why: ScriptFailure): PayPalScriptResult => {
    if (!signal.aborted) onFailure?.(why);
    return 'failed';
  };
  if (loaded()) return 'ready';
  const startedAt = performance.now();
  let clientId: unknown;
  let applePay: unknown;
  try {
    const res = await fetch(configUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(SCRIPT_TIMEOUT_MS)]) });
    if (!res.ok) return failed('config-refused');
    ({ clientId, applePay } = (await res.json()) as { clientId?: unknown; applePay?: unknown });
  } catch {
    return failed('config-unreachable');
  }
  if (typeof clientId !== 'string' || !clientId || signal.aborted) return failed('config-invalid');
  const src = paypalScriptUrl(clientId, currency, applePay === true && deviceHasApplePay());
  return new Promise((resolve) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(failed('script-timeout')), Math.max(0, SCRIPT_TIMEOUT_MS - (performance.now() - startedAt)));
    let done = false;
    const finish = (result: PayPalScriptResult) => {
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    script.src = src;
    script.async = true;
    script.onload = () => {
      if (!done) finish(loaded() ? 'ready' : failed('script-empty'));
    };
    script.onerror = () => {
      if (!done) finish(failed('script-blocked'));
    };
    document.head.append(script);
  });
}
