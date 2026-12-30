// Trial and preview environments (specs/11 §5.2). Emails sent from a test address get "[TEST]" at the
// start of the subject, so nobody mistakes a trial message for a real one. Decided from the request's
// own host: *.pages.dev (PR previews, the trial site and production before its domain is switched) and
// local servers. No imports, so Node can run it in tests and Cloudflare can run it in the functions.

export const TEST_SUBJECT_PREFIX = '[TEST] ';

export function isTestHost(requestUrl: string): boolean {
  let host: string;
  try {
    host = new URL(requestUrl).hostname.toLowerCase();
  } catch {
    return true;
  }
  return host.endsWith('.pages.dev') || host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/** The subject as sent: unchanged on the live domain, prefixed on test hosts. */
export function subjectFor(requestUrl: string, subject: string): string {
  return isTestHost(requestUrl) ? `${TEST_SUBJECT_PREFIX}${subject}` : subject;
}

/** Whether an address is in a comma-separated list of approved test addresses. An empty or missing list allows none. */
export function isListedAddress(address: string, list: string | undefined): boolean {
  const wanted = address.trim().toLowerCase();
  return wanted !== '' && (list ?? '').split(',').some((a) => a.trim().toLowerCase() === wanted);
}
