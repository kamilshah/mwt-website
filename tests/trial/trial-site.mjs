// T-116: what every trial site test uses. The tests only read the site. Anything that could send something is stopped
// in the browser before it leaves, and fails the test: every request that isn't a plain read, and every other address.
// PayPal's script and Cloudflare's check are replaced by empty stand-ins, so the forms can be opened without either.
import { expect, test as base } from '@playwright/test';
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
        const why = refusal(request.method(), url);
        if (why) {
          stopped.push(why);
          return route.abort();
        }
        if (!rehearsing) return route.continue();
        return route.fulfill({ response: await route.fetch({ url: url.replace(ORIGIN, SOURCE) }) });
      });
      await provide(stopped);
      await context.unrouteAll({ behavior: 'ignoreErrors' }); // a request still open when the test ends is nobody's failure
      expect(stopped, 'the site tried to send something, or to contact another site').toEqual([]);
    },
    { auto: true },
  ],

  /** Reads one address of the site and follows its redirects: { status, path, text }. */
  read: async ({ playwright, proxy }, provide) => {
    const api = await playwright.request.newContext({ proxy });
    await provide(async (path) => {
      const res = await api.get(`${SOURCE}${path}`);
      return { status: res.status(), path: res.url().replace(SOURCE, ''), text: () => res.text() };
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
