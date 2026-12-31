// T-120: what a browser may report from the trial site (docs/TELEMETRY.md). Shared by the page, which builds a report,
// and functions/api/telemetry.ts, which accepts nothing else. A report has fixed words, codes, a page path and an opaque
// donation reference: never an error's own text, which could repeat something a visitor typed. Relative imports only.

/** Each event a browser may report, and whether it is a fault to alert on. */
export const BROWSER_EVENTS = {
  'paypal-script-failed': true,
  'paypal-opened': false, // the donor pressed a PayPal button
  'paypal-approved': false,
  'paypal-cancelled': false, // PayPal's window was closed or cancelled. A fault shown inside the window also ends here
  'paypal-error': true,
  'order-unavailable': true,
  'capture-unclear': true, // the page has stopped asking by itself whether a payment went through
  'form-unreachable': true, // a form got no answer from the site
  'script-error': true,
  'promise-error': true,
  'blocked-by-policy': true, // the site's security policy stopped something from loading
} as const;
export type BrowserEvent = keyof typeof BROWSER_EVENTS;

export type BrowserReport = { event: BrowserEvent; page: string; code?: string; debugId?: string; workRef?: string; place?: string };

const PATTERNS = {
  page: /^\/[a-z0-9/_-]{0,100}$/,
  code: /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/,
  debugId: /^[A-Za-z0-9]{8,40}$/,
  workRef: /^DW-[0-9a-f]{16}$/,
  place: /^[A-Za-z0-9_.~-]{1,80}:\d{1,7}:\d{1,7}$/,
} as const;
type Field = keyof typeof PATTERNS;

export const fits = (field: Field, value: unknown): value is string => typeof value === 'string' && PATTERNS[field].test(value);

/** The report, or null when anything in it isn't exactly what a page sends. */
export function parseReport(value: unknown): BrowserReport | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { event, ...rest } = value as Record<string, unknown>;
  if (typeof event !== 'string' || !Object.hasOwn(BROWSER_EVENTS, event) || !('page' in rest)) return null;
  for (const [field, v] of Object.entries(rest)) if (!Object.hasOwn(PATTERNS, field) || !fits(field as Field, v)) return null;
  return value as BrowserReport;
}

const KINDS: [RegExp, string][] = [
  [/(popup|window).{0,40}block|block.{0,40}(popup|window)/i, 'window-blocked'],
  [/(popup|window).{0,40}clos|clos.{0,40}(popup|window)/i, 'window-closed'],
  [/time(d)? ?out/i, 'timeout'],
  [/failed to fetch|load failed|network ?error/i, 'network'],
];

/** An error as codes: PayPal's issue and reference if it names them, otherwise the kind of error. Its text is dropped. */
export function describeError(error: unknown): { code: string; debugId?: string } {
  let name = '';
  let text = '';
  try {
    if (typeof error === 'string') text = error;
    else if (error && typeof error === 'object') {
      const e = error as { name?: unknown; message?: unknown };
      name = typeof e.name === 'string' ? e.name : '';
      text = typeof e.message === 'string' ? e.message : '';
    }
  } catch {
    // An object that can't be read is 'unrecognised'.
  }
  text = text.slice(0, 5_000);
  const debugId = /debug_?id\W{1,6}([a-z0-9]{8,40})\b/i.exec(text)?.[1];
  const issue = /"issue"\s*:\s*"([A-Z][A-Z0-9_]{1,63})"/.exec(text)?.[1];
  const kind = KINDS.find(([re]) => re.test(text))?.[1];
  const type = /^[A-Z][A-Za-z]{0,34}Error$|^Error$/.test(name) ? name : 'unrecognised';
  return { code: issue ?? kind ?? type, ...(debugId ? { debugId } : {}) };
}
