// T-129: going to Google's sign-in and coming back. Apart from the checkout's (lib/donation/pageLoad.ts), the
// only browser code that opens or reads an address, named as an exception in tests/unit/url-privacy.test.mjs. Nothing that a person types is ever part of either address.

/** Opens Google's own sign-in page, and nothing else. */
export function openGoogleSignIn(url: string): void {
  if (!url.startsWith('https://accounts.google.com/')) throw new Error('not Google');
  window.location.assign(url);
}

/** What Google sent back, taken out of the address at once. null if this isn't a return from Google. */
export function takeGoogleReply(): { state: string; code: string } | null {
  if (!window.location.search) return null;
  const query = new URLSearchParams(window.location.search);
  window.history.replaceState(null, '', window.location.pathname);
  const state = query.get('state');
  return state ? { state, code: query.get('code') ?? '' } : null;
}
