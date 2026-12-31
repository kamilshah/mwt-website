// T-120: what a browser may report from the trial site (docs/TELEMETRY.md). Shared by the page, which builds a report,
// and functions/api/telemetry.ts, which accepts nothing else. Anyone can send a made-up report, so every word in one is
// from a list here: never an error's own text, or anything else that could hold a name. Relative imports only.

const SCRIPT_CODES = ['config-unreachable', 'config-invalid', 'config-refused', 'script-timeout', 'script-blocked', 'script-empty'];
const ERROR_TYPES = ['Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'AbortError', 'NotAllowedError', 'SecurityError', 'QuotaExceededError', 'NetworkError', 'ChunkLoadError'];
const ERROR_CODES = ['window-blocked', 'window-closed', 'timeout', 'network', 'unrecognised', ...ERROR_TYPES];
/** PayPal's issue codes that a page may name. Any other is sent as 'paypal-other', and the debug ID still finds it. */
const PAYPAL_ISSUES = [
  'COMPLIANCE_VIOLATION', 'DUPLICATE_INVOICE_ID', 'INSTRUMENT_DECLINED', 'INTERNAL_SERVER_ERROR', 'INVALID_RESOURCE_ID', 'MAX_NUMBER_OF_PAYMENT_ATTEMPTS_EXCEEDED',
  'ORDER_ALREADY_CAPTURED', 'ORDER_NOT_APPROVED', 'PAYEE_ACCOUNT_INVALID', 'PAYEE_ACCOUNT_LOCKED_OR_CLOSED', 'PAYEE_ACCOUNT_RESTRICTED', 'PAYER_ACCOUNT_LOCKED_OR_CLOSED',
  'PAYER_ACCOUNT_RESTRICTED', 'PAYER_ACTION_REQUIRED', 'PAYER_CANNOT_PAY', 'PERMISSION_DENIED', 'TRANSACTION_REFUSED',
];
const PAYPAL_CODES = ['paypal-other', ...PAYPAL_ISSUES, ...ERROR_CODES];
const RULES = ['script-src', 'script-src-elem', 'script-src-attr', 'style-src', 'style-src-elem', 'style-src-attr', 'img-src', 'font-src', 'connect-src', 'frame-src', 'media-src', 'form-action', 'other'];
// cspell:ignore paypalobjects
export const BLOCKED_HOSTS = ['paypal.com', 'paypalobjects.com', 'cloudflare.com'];
const BLOCKED_CODES = RULES.flatMap((rule) => [...BLOCKED_HOSTS, 'inline', 'eval', 'other'].map((what) => `${rule}:${what}`));

type Rule = { problem: boolean; codes?: readonly string[]; debugId?: true; workRef?: true };
/** Each event a browser may report, whether it is a fault to alert on, and what else it may carry. */
export const BROWSER_EVENTS = {
  'paypal-script-failed': { problem: true, codes: SCRIPT_CODES },
  'paypal-opened': { problem: false, workRef: true }, // the donor pressed a PayPal button
  'paypal-approved': { problem: false, workRef: true },
  'paypal-cancelled': { problem: false, workRef: true }, // closed or cancelled. A fault shown inside PayPal's window also ends here
  'paypal-error': { problem: true, codes: PAYPAL_CODES, debugId: true, workRef: true },
  'order-unavailable': { problem: true },
  'capture-unclear': { problem: true, workRef: true }, // the page has stopped asking by itself whether a payment went through
  'script-error': { problem: true, codes: ERROR_CODES },
  'promise-error': { problem: true, codes: ERROR_CODES },
  'blocked-by-policy': { problem: true, codes: BLOCKED_CODES }, // the site's security policy stopped something from loading
} as const satisfies Record<string, Rule>;
export type BrowserEvent = keyof typeof BROWSER_EVENTS;

export type BrowserReport = { event: BrowserEvent; page: string; code?: string; debugId?: string; workRef?: string };

/** The page's address as sent. The server keeps it only if it is a real page (functions/api/telemetry.ts). */
const PAGE_RE = /^\/[a-z0-9/_-]{0,100}$/;
/** PayPal's reference: hexadecimal, with a digit and a letter. A plain word or phone number doesn't fit, but a disguised one could. */
const DEBUG_ID_RE = /^(?=.*\d)(?=.*[a-f])[0-9a-f]{10,16}$/;
const WORK_REF_RE = /^DW-[0-9a-f]{16}$/;

/** Whether this event may carry this value in this field. */
export function allowed(event: BrowserEvent, field: string, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const rule: Rule = BROWSER_EVENTS[event];
  if (field === 'page') return PAGE_RE.test(value);
  if (field === 'code') return rule.codes?.includes(value) === true;
  if (field === 'debugId') return rule.debugId === true && DEBUG_ID_RE.test(value);
  return field === 'workRef' && rule.workRef === true && WORK_REF_RE.test(value);
}

/** The report, or null when anything in it isn't exactly what a page sends. */
export function parseReport(value: unknown): BrowserReport | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { event, ...rest } = value as Record<string, unknown>;
  if (typeof event !== 'string' || !Object.hasOwn(BROWSER_EVENTS, event) || !('page' in rest)) return null;
  for (const [field, v] of Object.entries(rest)) if (!allowed(event as BrowserEvent, field, v)) return null;
  return value as BrowserReport;
}

const KINDS: [RegExp, string][] = [
  [/(popup|window).{0,40}block|block.{0,40}(popup|window)/i, 'window-blocked'],
  [/(popup|window).{0,40}clos|clos.{0,40}(popup|window)/i, 'window-closed'],
  [/time(d)? ?out/i, 'timeout'],
  [/failed to fetch|load failed|network ?error/i, 'network'],
];

/** An error as codes from the lists above. Its text is dropped. */
export function describeError(error: unknown): { code: string } {
  const [name, text] = wordsOf(error);
  return { code: KINDS.find(([re]) => re.test(text))?.[1] ?? (ERROR_TYPES.includes(name) ? name : 'unrecognised') };
}

/** The same for an error from PayPal's script, with PayPal's issue code and reference if it names them. */
export function describePayPalError(error: unknown): { code: string; debugId?: string } {
  const [, text] = wordsOf(error);
  const issue = /"issue"\s*:\s*"([A-Z][A-Z0-9_]{1,63})"/.exec(text)?.[1];
  const debugId = /debug_?id\W{1,6}([a-z0-9]{8,40})\b/i.exec(text)?.[1].toLowerCase();
  const code = issue === undefined ? describeError(error).code : PAYPAL_ISSUES.includes(issue) ? issue : 'paypal-other';
  return { code, ...(debugId ? { debugId } : {}) };
}

function wordsOf(error: unknown): [name: string, text: string] {
  try {
    if (typeof error === 'string') return ['', error.slice(0, 5_000)];
    const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown };
    return [typeof name === 'string' ? name : '', typeof message === 'string' ? message.slice(0, 5_000) : ''];
  } catch {
    return ['', '']; // an object that can't be read
  }
}
