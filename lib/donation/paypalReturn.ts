// T-133: the addresses PayPal sends the donor back to, and how the page reads them. They carry the opaque work reference, so
// the outcome can be found even in another browser (a phone may come back in a different one). PayPal adds its own order
// and payer ids; the page ignores them and removes the lot from the address at once. What an address says is never
// proof of payment: the server asks PayPal. Relative imports only.

const WORK_REF_RE = /^DW-[0-9a-f]{16}$/;
export const RETURN_PATH = '/donate/basket/';
export type PayPalReturn = { what: 'approved' | 'cancelled'; workRef: string };

export function returnUrls(siteOrigin: string, workRef: string): { return_url: string; cancel_url: string } {
  const url = (what: PayPalReturn['what']) => `${siteOrigin}${RETURN_PATH}?${new URLSearchParams({ paypal: what, donation: workRef })}`;
  return { return_url: url('approved'), cancel_url: url('cancelled') };
}

/** Null unless the address is exactly one that returnUrls makes, with or without what PayPal adds. */
export function readReturn(search: string): PayPalReturn | null {
  const query = new URLSearchParams(search);
  const what = query.get('paypal');
  const workRef = query.get('donation');
  return (what === 'approved' || what === 'cancelled') && workRef !== null && WORK_REF_RE.test(workRef) ? { what, workRef } : null;
}
