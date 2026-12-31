// T-120: what a page sends, and that it sends nothing off the trial site.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_REPORTS, report, resetReports, watchPage } from './browser';
import { STATIC_ROUTES } from '@/lib/seo/routes';
import { FUNDS, fundPath } from '@/lib/content/catalog';
import { PAGES } from '../../functions/api/telemetry';
import { parseReport } from './events';

const at = (host: string, pathname = '/donate/basket/') => vi.stubGlobal('location', { hostname: host, origin: `https://${host}`, pathname });
const TRIAL = 'mwt-website-test.pages.dev';
let send: ReturnType<typeof vi.fn>;
const bodies = () => send.mock.calls.map(([, init]) => JSON.parse(init.body));

beforeEach(() => {
  resetReports();
  send = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', send);
});
afterEach(() => vi.unstubAllGlobals());

describe('reports from the page (T-120)', () => {
  it('sends nothing and listens for nothing on the live domain', () => {
    at('mercywelfaretrust.com');
    const listen = vi.spyOn(window, 'addEventListener');
    watchPage()();
    report('paypal-error', { code: 'Error' });
    expect(listen).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    listen.mockRestore();
  });

  it('sends only what the server accepts, and leaves out what doesn’t fit', () => {
    at(TRIAL, '/Some Name/');
    report('paypal-error', { code: 'two words', workRef: 'DW-0123456789abcdef' });
    expect(bodies()).toEqual([{ event: 'paypal-error', page: '/other', workRef: 'DW-0123456789abcdef' }]);
    expect(parseReport(bodies()[0])).not.toBeNull();
  });

  it('sends a repeated fault once, and stops at the page’s limit', () => {
    at(TRIAL);
    report('script-error', { code: 'Error' });
    report('script-error', { code: 'Error' });
    expect(send).toHaveBeenCalledTimes(1);
    for (let i = 0; i < MAX_REPORTS + 5; i += 1) report('script-error', { code: i % 2 ? 'Error' : 'TypeError' });
    expect(send).toHaveBeenCalledTimes(MAX_REPORTS);
  });

  it('reports a script error by its kind, without its words, until stopped', () => {
    at(TRIAL);
    const stop = watchPage();
    const fail = () => window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('Typed Name'), filename: `https://${TRIAL}/_next/static/chunks/a1.js`, lineno: 3, colno: 14 }));
    fail();
    expect(bodies()).toEqual([{ event: 'script-error', page: '/donate/basket/', code: 'TypeError' }]);
    stop();
    resetReports();
    fail();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('names a blocked PayPal address, and no unknown one', () => {
    at(TRIAL);
    const stop = watchPage();
    for (const blockedURI of ['https://www.sandbox.paypal.com/x?y=1', 'https://unknown.example.net/z', 'inline'])
      document.dispatchEvent(Object.assign(new Event('securitypolicyviolation'), { blockedURI, effectiveDirective: 'frame-src' }));
    stop();
    expect(bodies().map((b) => b.code)).toEqual(['frame-src:paypal.com', 'frame-src:other', 'frame-src:inline']);
  });

  it('never throws when sending fails', async () => {
    at(TRIAL);
    send.mockRejectedValue(new Error('offline'));
    expect(() => report('order-unavailable')).not.toThrow();
    await Promise.resolve();
  });

  it('has the site’s fixed and fund pages in the server’s list', () => {
    for (const page of [...STATIC_ROUTES, ...FUNDS.map((f) => fundPath(f.slug))]) expect(PAGES.has(page), page).toBe(true);
  });
});
