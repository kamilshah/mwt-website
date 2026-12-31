// T-120: sends fault reports from the page to the trial site's own server (docs/TELEMETRY.md). Only on a test address:
// on the live domain nothing is listened for and nothing is sent. It sets no cookie, stores nothing on the device and
// contacts nobody else. Relative imports only.
import { type BrowserEvent, type BrowserReport, describeError, fits } from './events.ts';

export const TELEMETRY_ENDPOINT = '/api/telemetry';
/** For one page load, so a fault that repeats can't flood the server. */
export const MAX_REPORTS = 20;

let sent = 0;
let previous = '';

/** For tests. */
export function resetReports(): void {
  sent = 0;
  previous = '';
}

const onTestSite = () => typeof window !== 'undefined' && window.location.hostname.toLowerCase().endsWith('.pages.dev');

/** Never throws and never waits: a report must not get in the donor's way. */
export function report(event: BrowserEvent, details: Omit<BrowserReport, 'event' | 'page'> = {}): void {
  try {
    if (!onTestSite() || sent >= MAX_REPORTS) return;
    const { pathname } = window.location;
    const body: Record<string, string> = { event, page: fits('page', pathname) ? pathname : '/other' };
    for (const key of ['code', 'debugId', 'workRef', 'place'] as const) if (fits(key, details[key])) body[key] = details[key];
    const text = JSON.stringify(body);
    // The same fault again and again is one report. A donor's own steps are always reported.
    if (text === previous && !event.startsWith('paypal-')) return;
    previous = text;
    sent += 1;
    // keepalive: still sent if the visitor leaves the page.
    void fetch(TELEMETRY_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text, keepalive: true }).catch(() => undefined);
  } catch {
    // Nothing to do.
  }
}

/** Where a script failed: the file's own name, line and column. Only this site's files are named. */
function placeOf(event: ErrorEvent): string | undefined {
  try {
    const url = new URL(event.filename);
    return url.origin === window.location.origin ? `${url.pathname.split('/').pop() || 'page'}:${event.lineno}:${event.colno}` : undefined;
  } catch {
    return undefined;
  }
}

/** What the security policy blocked, as one of a few names: an unknown address could come from a visitor's extension. */
function blockedCode(event: SecurityPolicyViolationEvent): string {
  const rule = /^[a-z-]{1,30}$/.test(event.effectiveDirective) ? event.effectiveDirective : 'rule';
  let what = 'other';
  if (event.blockedURI === 'inline' || event.blockedURI === 'eval') what = event.blockedURI;
  else {
    try {
      const { hostname } = new URL(event.blockedURI);
      const known = ['paypal.com', 'paypalobjects.com', 'cloudflare.com'].find((h) => hostname === h || hostname.endsWith(`.${h}`));
      if (known) what = known;
    } catch {
      // 'other'
    }
  }
  return `${rule}:${what}`;
}

/** Listens for script errors, unhandled rejections and blocked content. Returns how to stop. */
export function watchPage(): () => void {
  if (!onTestSite()) return () => undefined;
  const stop = new AbortController();
  const { signal } = stop;
  window.addEventListener('error', (e) => report('script-error', { ...describeError(e.error ?? e.message), place: placeOf(e) }), { signal });
  window.addEventListener('unhandledrejection', (e) => report('promise-error', describeError(e.reason)), { signal });
  document.addEventListener('securitypolicyviolation', (e) => report('blocked-by-policy', { code: blockedCode(e) }), { signal });
  return () => stop.abort();
}
