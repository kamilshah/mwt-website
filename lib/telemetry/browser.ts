// T-120: sends fault reports from the page to the trial site's own server (docs/TELEMETRY.md). Only on a test address:
// on the live domain nothing is listened for and nothing is sent. It sets no cookie, stores nothing on the device and
// contacts nobody else. Relative imports only.
import { BLOCKED_HOSTS, type BrowserEvent, type BrowserReport, allowed, describeError } from './events.ts';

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
    const body: Record<string, string> = { event, page: allowed(event, 'page', pathname) ? pathname : '/other' };
    for (const key of ['code', 'debugId', 'workRef'] as const) {
      const value = details[key];
      if (allowed(event, key, value)) body[key] = value;
    }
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

/** What the security policy blocked, as one of a few names: an unknown address could come from a visitor's extension. */
function blockedCode(event: SecurityPolicyViolationEvent): string {
  let what = 'other';
  if (event.blockedURI === 'inline' || event.blockedURI === 'eval') what = event.blockedURI;
  else {
    try {
      const { hostname } = new URL(event.blockedURI);
      const known = BLOCKED_HOSTS.find((h) => hostname === h || hostname.endsWith(`.${h}`));
      if (known) what = known;
    } catch {
      // 'other'
    }
  }
  const code = `${event.effectiveDirective}:${what}`;
  return allowed('blocked-by-policy', 'code', code) ? code : `other:${what}`;
}

/** Listens for script errors, unhandled rejections and blocked content. Returns how to stop. */
export function watchPage(): () => void {
  if (!onTestSite()) return () => undefined;
  const stop = new AbortController();
  const { signal } = stop;
  window.addEventListener('error', (e) => report('script-error', describeError(e.error ?? e.message)), { signal });
  window.addEventListener('unhandledrejection', (e) => report('promise-error', describeError(e.reason)), { signal });
  document.addEventListener('securitypolicyviolation', (e) => report('blocked-by-policy', { code: blockedCode(e) }), { signal });
  return () => stop.abort();
}
