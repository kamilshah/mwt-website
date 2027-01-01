// T-134: the only places where the checkout reads, clears or leaves its address. Here so that tests can replace them, and so
// that tests/unit/url-privacy.test.mjs can hold them to this: nothing a donor typed is ever put in an address.

export const goTo = (url: string): void => window.location.assign(url);
export const reloadPage = (): void => window.location.reload();
export const addressQuery = (): string => (typeof window === 'undefined' ? '' : window.location.search);
/** Takes everything after the path out of the address, without loading the page. */
export const clearAddressQuery = (): void => window.history.replaceState(window.history.state, '', window.location.pathname);
