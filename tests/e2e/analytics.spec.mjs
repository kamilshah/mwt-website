// T-126 (#182, REQ-ANALYTICS-001): the cookie choice in a real browser. The journey site, a local build with analytics
// switched on and a made-up ID, is shown under the live address with the real security policy. Google is stood in for
// here, and every other outside address is refused, so nothing leaves this computer.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { SITE } from './donation-journey.mjs';

const LIVE = 'https://mercywelfaretrust.com';
// Like Google's tag: sets its cookie and sends each event as a request, unless it has been told to stop.
const TAG = `(() => { const id = 'G-SYNTHETIC1'; const send = (a) => { if (a[0] !== 'event' || window['ga-disable-' + id]) return;
  document.cookie = '_ga=synthetic; path=/; domain=.mercywelfaretrust.com';
  fetch('https://region1.google-analytics.com/g/collect?en=' + a[1] + '&p=' + encodeURIComponent(JSON.stringify(a[2] ?? {})), { method: 'POST', mode: 'no-cors' }); };
  const layer = window.dataLayer; layer.forEach(send); const push = layer.push.bind(layer); layer.push = (a) => { push(a); send(a); }; })();`;

/** Opens the site under an address. Returns what was asked of Google, and anything the security policy blocked. */
async function open(page, origin = LIVE) {
  const seen = { google: [], blocked: [] };
  page.on('console', (m) => /Content Security Policy/i.test(m.text()) && seen.blocked.push(m.text()));
  await page.context().route(/^https?:/, async (route) => {
    const url = route.request().url();
    if (url.startsWith(`${origin}/`)) return route.fulfill({ response: await route.fetch({ url: url.replace(origin, SITE), maxRedirects: 0 }) });
    if (/google/.test(new URL(url).hostname)) {
      seen.google.push(url);
      return url.startsWith('https://www.googletagmanager.com/gtag/js') ? route.fulfill({ contentType: 'application/javascript', body: TAG }) : route.fulfill({ status: 204 });
    }
    return route.abort();
  });
  return seen;
}

const events = (seen) => seen.google.filter((u) => u.includes('/g/collect')).map((u) => new URL(u).searchParams.get('en'));
const banner = (page) => page.getByRole('region', { name: 'Analytics cookies' });
const cookies = async (page) => (await page.context().cookies()).map((c) => c.name);

test.describe('analytics only with consent (T-126)', () => {
  // A request still open when a test ends (a picture, or a page fetched ahead) is nobody's failure.
  test.afterEach(({ context }) => context.unrouteAll({ behavior: 'ignoreErrors' }));

  test('nothing before a choice, and nothing after rejecting', async ({ page }) => {
    const seen = await open(page);
    await page.goto(`${LIVE}/`);
    await expect(banner(page)).toBeVisible();
    await page.goto(`${LIVE}/donate/`);
    await expect(banner(page)).toBeVisible(); // ignoring it is not agreeing
    expect(await cookies(page)).toEqual([]);
    await banner(page).getByRole('button', { name: 'Reject analytics' }).click();
    await expect(banner(page)).toBeHidden();
    await page.goto(`${LIVE}/zakat/`);
    await expect(page.getByRole('button', { name: 'Cookie settings' })).toBeVisible();
    await expect(banner(page)).toBeHidden();
    expect(seen.google).toEqual([]);
    expect(await cookies(page)).toEqual([]);
  });

  test('after accepting: page views and steps with no details; withdrawing stops them', async ({ page }) => {
    const seen = await open(page);
    await page.goto(`${LIVE}/product/zakat/?name=synthetic-typed-value`);
    await banner(page).getByRole('button', { name: 'Accept analytics' }).click();
    await expect.poll(() => events(seen)).toEqual(['page_view']);
    await page.getByLabel('Amount (£)').fill('43.21');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await expect.poll(() => events(seen)).toEqual(['page_view', 'basket_add']);
    expect(decodeURIComponent(seen.google.join(' '))).not.toMatch(/synthetic-typed-value|43\.?21/);
    await page.goto(`${LIVE}/bank-transfer/`);
    await expect.poll(() => events(seen).length).toBe(3);
    await expect(banner(page)).toBeHidden();
    expect(await cookies(page)).toContain('_ga');

    await page.getByRole('button', { name: 'Cookie settings' }).click();
    await expect(page.getByRole('heading', { name: 'Analytics cookies' })).toBeFocused();
    await expect(banner(page)).toContainText('You have accepted analytics cookies.');
    const reloaded = page.waitForEvent('load');
    await banner(page).getByRole('button', { name: 'Reject analytics' }).click();
    await reloaded;
    const before = seen.google.length;
    await page.goto(`${LIVE}/donate/`);
    await expect(page.getByRole('button', { name: 'Cookie settings' })).toBeVisible();
    expect(seen.google).toHaveLength(before);
    expect(await cookies(page)).toEqual([]);
    expect(seen.blocked).toEqual([]); // the security policy allows what Analytics needs
  });

  test('the banner is accessible and fits a narrow screen', async ({ page }) => {
    await open(page);
    await page.goto(`${LIVE}/`);
    await expect(banner(page)).toBeVisible();
    expect((await new AxeBuilder({ page }).include('.cookie-banner').analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 640 });
    const box = await banner(page).boundingBox();
    expect(box.height).toBeLessThan(400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test('never on the editors’ screens, even after accepting (T-128)', async ({ page }) => {
    const seen = await open(page);
    await page.goto(`${LIVE}/`);
    await banner(page).getByRole('button', { name: 'Accept analytics' }).click();
    await expect.poll(() => events(seen)).toEqual(['page_view']);
    const before = seen.google.length;
    await page.goto(`${LIVE}/staff/`);
    await expect(page.locator('main.staff, .staff').first()).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cookie settings' })).toHaveCount(0);
    expect(seen.google).toHaveLength(before);
  });

  test('never on the trial site', async ({ page }) => {
    const trial = 'https://mwt-website-test.pages.dev';
    const seen = await open(page, trial);
    await page.goto(`${trial}/`);
    await expect(page.getByRole('complementary', { name: 'Test site notice' })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cookie settings' })).toHaveCount(0);
    expect(seen.google).toEqual([]);
  });
});
