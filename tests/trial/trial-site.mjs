// T-116: what every trial site test uses. The tests only read the site. Anything that could send something fails the
// test, and is stopped in the browser before it leaves: every request that isn't a plain read, every other address, and
// every WebSocket. The one exception is a redirect to another site: Playwright shows it only once it has been followed,
// so it fails the test but isn't stopped.
// PayPal's script and Cloudflare's check are replaced by empty stand-ins, so the forms can be opened without either.
import { expect, test as base } from '@playwright/test';
import { parseReport } from '../../lib/telemetry/events.ts';
import { trialOrigin, TRIAL_HOST } from '../../scripts/trial-smoke-test.mjs';

export const ORIGIN = trialOrigin(TRIAL_HOST);
const CANONICAL = 'https://mercywelfaretrust.com';

/** A rehearsal shows the pages of a local build under the trial site's own address, and contacts nothing outside. */
export const rehearsing = process.env.TRIAL_REHEARSAL === 'true';
const SOURCE = rehearsing ? 'http://127.0.0.1:4175' : ORIGIN;

const script = (body) => ({ contentType: 'application/javascript', body });
const STAND_INS = [
  [/^https:\/\/www\.paypal\.com\/sdk\/js\?/, script('window.paypal = { Buttons: () => ({ render: async () => {}, close: async () => {} }) };')],
  // It never gives a token, so no form can get past the check.
  [/^https:\/\/challenges\.cloudflare\.com\/turnstile\//, script("window.turnstile = { render: () => 'w', reset() {}, remove() {} };")],
  [`${ORIGIN}/api/donate/config`, { json: { ok: true, clientId: 'trial-tests' } }],
];

/** A fault report (T-120), with nothing in it but the fixed fields. It is answered here and never reaches the site. */
export function isFaultReport(method, url, body) {
  if (method !== 'POST' || url !== `${ORIGIN}/api/telemetry`) return false;
  try {
    return parseReport(JSON.parse(body)) !== null;
  } catch {
    return false;
  }
}

/** Decides one browser request: null lets it through, otherwise why it is stopped. */
export function refusal(method, url) {
  if (method !== 'GET' && method !== 'HEAD') return `${method} ${url}`;
  if (new URL(url).origin !== ORIGIN) return `another site: ${url}`;
  return null;
}

export const test = base.extend({
  baseURL: ORIGIN,

  // Every page a test opens goes through this, whether or not the test asks for it.
  stopped: [
    async ({ context }, provide) => {
      const stopped = [];
      await context.route(/^https?:/, async (route) => {
        const request = route.request();
        const url = request.url();
        const standIn = request.method() === 'GET' && STAND_INS.find(([match]) => (typeof match === 'string' ? match === url : match.test(url)));
        if (standIn) return route.fulfill(standIn[1]);
        if (isFaultReport(request.method(), url, request.postData())) return route.fulfill({ status: 204 });
        const why = refusal(request.method(), url);
        if (why) {
          stopped.push(why);
          return route.abort();
        }
        if (!rehearsing) return route.continue();
        return route.fulfill({ response: await route.fetch({ url: url.replace(ORIGIN, SOURCE) }) });
      });
      context.on('request', (request) => {
        const why = request.redirectedFrom() && refusal(request.method(), request.url());
        if (why) stopped.push(`redirected to ${why}`);
      });
      await context.routeWebSocket(/./, (socket) => {
        stopped.push(`WebSocket ${socket.url()}`);
        void socket.close();
      });
      await provide(stopped);
      await context.unrouteAll({ behavior: 'ignoreErrors' }); // a request still open when the test ends is nobody's failure
      expect(stopped, 'the site tried to send something, or to contact another site').toEqual([]);
    },
    { auto: true },
  ],

  /** Reads one address of the site and follows its redirects, never to another site: { status, path, text }. */
  read: async ({ playwright, proxy }, provide) => {
    const api = await playwright.request.newContext({ proxy });
    await provide(async (path) => {
      let url = new URL(path, SOURCE);
      for (let hops = 0; hops <= 5; hops += 1) {
        const res = await api.get(url.href, { maxRedirects: 0 });
        const to = res.status() >= 300 && res.status() < 400 && res.headers().location;
        if (!to) return { status: res.status(), path: url.href.replace(SOURCE, ''), text: () => res.text() };
        url = new URL(to, url);
        expect(url.origin, `${path} redirects to another site`).toBe(SOURCE);
      }
      throw new Error(`${path}: too many redirects`);
    });
    await api.dispose();
  },

  /** The path of every page in the site's own sitemap. */
  pages: async ({ read }, provide) => {
    const xml = await (await read('/sitemap.xml')).text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(CANONICAL, '') || '/');
    expect(paths.length, 'the sitemap lists the pages').toBeGreaterThan(20);
    await provide(paths);
  },
});

export { expect };

/** Adds a fund to the basket from its own page and waits for the confirmation. */
export async function give(page, slug, value) {
  await page.goto(`/product/${slug}/`);
  const card = page.locator('.add-to-basket');
  await card.locator('input').fill(value);
  await card.getByRole('button', { name: /^(Add to|Update) basket$/ }).click();
  return card;
}
