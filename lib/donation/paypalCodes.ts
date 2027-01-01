// T-120: PayPal's error codes that may be kept, shared by the server and the trial site's telemetry. Relative imports only.

/**
 * The only PayPal error codes this code passes on (lib/paypal/client.ts, lib/telemetry/). Any other becomes 'paypal-other', and the debug ID
 * still finds it. From PayPal's Orders v2 errors (developer.paypal.com/api/rest/reference/orders/v2/errors) and general
 * responses (developer.paypal.com/api/rest/responses), read 2026-12-31. The lower-case ones are OAuth 2.0's (RFC 6749 and 6750).
 */
export const PAYPAL_ISSUES = [
  'AMOUNT_MISMATCH', 'AUTHENTICATION_FAILURE', 'COMPLIANCE_VIOLATION', 'CONSENT_NEEDED', 'CONTINGENCY_NOT_SUCCESSFUL', 'DECIMAL_PRECISION',
  'DECLINED_DUE_TO_RELATED_TXN', 'DONATION_ITEMS_NOT_SUPPORTED', 'DUPLICATE_INVOICE_ID', 'INSTRUMENT_DECLINED', 'INTERNAL_SERVER_ERROR', 'INVALID_ACCOUNT_STATUS',
  'INVALID_CLIENT', 'INVALID_CURRENCY_CODE', 'INVALID_PARAMETER_SYNTAX', 'INVALID_PARAMETER_VALUE', 'INVALID_REQUEST', 'INVALID_RESOURCE_ID', 'INVALID_STRING_LENGTH',
  'INVALID_TOKEN', 'ITEM_TOTAL_MISMATCH', 'ITEM_TOTAL_REQUIRED', 'MALFORMED_REQUEST_JSON', 'MAX_NUMBER_OF_PAYMENT_ATTEMPTS_EXCEEDED', 'MAX_VALUE_EXCEEDED',
  'MISSING_REQUIRED_PARAMETER', 'NOT_AUTHORIZED', 'NOT_ENABLED_FOR_CARD_PROCESSING', 'NOT_ENABLED_FOR_PAYMENT_SOURCE', 'ORDER_ALREADY_CAPTURED',
  'ORDER_COMPLETION_IN_PROGRESS', 'ORDER_EXPIRED', 'ORDER_NOT_APPROVED', 'PAYEE_ACCOUNT_INVALID', 'PAYEE_ACCOUNT_LOCKED_OR_CLOSED', 'PAYEE_ACCOUNT_NOT_VERIFIED',
  'PAYEE_ACCOUNT_RESTRICTED', 'PAYEE_BLOCKED_TRANSACTION', 'PAYEE_NOT_CONSENTED', 'PAYER_ACCOUNT_LOCKED_OR_CLOSED', 'PAYER_ACCOUNT_RESTRICTED', 'PAYER_ACTION_REQUIRED',
  'PAYER_CANNOT_PAY', 'PAYMENT_DENIED', 'PAYMENT_SOURCE_CANNOT_BE_USED', 'PAYMENT_SOURCE_DECLINED_BY_PROCESSOR', 'PERMISSION_DENIED',
  'PERMISSION_DENIED_FOR_DONATION_ITEMS', 'PREVIOUS_REQUEST_IN_PROGRESS', 'RATE_LIMIT_REACHED', 'REDIRECT_PAYER_FOR_ALTERNATE_FUNDING', 'RESOURCE_CONFLICT',
  'RESOURCE_NOT_FOUND', 'SERVICE_UNAVAILABLE', 'TRANSACTION_BLOCKED_BY_PAYEE', 'TRANSACTION_LIMIT_EXCEEDED', 'TRANSACTION_RECEIVING_LIMIT_EXCEEDED',
  'TRANSACTION_REFUSED', 'UNAUTHORIZED_CLIENT', 'UNPROCESSABLE_ENTITY', 'UNSUPPORTED_GRANT_TYPE', 'invalid_client', 'invalid_request', 'invalid_scope', 'invalid_token',
  'unauthorized_client', 'unsupported_grant_type',
];
/** PayPal's word for what went wrong, as one from the list. */
export const paypalCode = (word: string): string => (PAYPAL_ISSUES.includes(word) ? word : 'paypal-other');
/** PayPal's reference: hexadecimal, with a digit and a letter. A plain word or phone number doesn't fit, but a disguised one could. */
export const DEBUG_ID_RE = /^(?=.*\d)(?=.*[a-f])[0-9a-f]{10,16}$/;
