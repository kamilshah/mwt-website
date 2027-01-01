// T-083 (#140): what a visitor types is never put in a URL: not in the page address after submitting, and not in
// any request the page makes. Synthetic values only: random letters made at run time, so nothing can match by
// chance and nothing personal is ever used. The Gift Aid form is off in the default build; the static guard
// tests/unit/url-privacy.test.mjs covers it.
// cspell:ignore framenavigated
import { expect, test } from '@playwright/test';
import { PERSONAL, startJourney } from './donation-journey.mjs';

const token = () => Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

/** Records every page address and request URL while the test runs. */
function recordUrls(page) {
  const urls = [];
  page.on('request', (r) => urls.push(r.url()));
  page.on('framenavigated', (f) => urls.push(f.url()));
  return urls;
}

/** Every recorded URL, decoded and raw, must contain none of the values. */
function expectNoValuesIn(urls, values) {
  expect(urls.length).toBeGreaterThan(0);
  for (const url of urls) {
    const forms = [url, decodeURIComponent(url.replace(/\+/g, ' '))];
    for (const value of values) for (const u of forms) expect(u.toLowerCase(), `a typed value appeared in ${url}`).not.toContain(value.toLowerCase());
  }
}

test.describe('form values never reach a URL (T-083)', () => {
  test('contact form', async ({ page }) => {
    const urls = recordUrls(page);
    const values = { name: `Visitor ${token()}`, email: [token(), 'example.org'].join('@'), message: `A question ${token()} about giving.` };
    await page.goto('/contact-us/');
    await page.getByLabel('Name', { exact: true }).fill(values.name);
    await page.getByLabel('Email address').fill(values.email);
    await page.getByLabel('Message').fill(values.message);
    await page.getByLabel(/twenty-five plus three/i).fill('28');
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/contact'));
    await page.getByRole('button', { name: 'Send message' }).click();
    // The values go in a POST body. (The local preview has no server functions, so the send itself then fails.)
    const request = await sent;
    expect(request.method()).toBe('POST');
    for (const value of Object.values(values)) expect(request.postData() ?? '').toContain(value);
    await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
    await expect(page).toHaveURL(/\/contact-us\/$/);
    expectNoValuesIn(urls, Object.values(values));
  });

  test('donation basket and checkout, to PayPal’s page and back', async ({ page }) => {
    const urls = recordUrls(page);
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    await j.toReview();
    await expect(page).toHaveURL(/\/donate\/basket\/$/);
    await j.atPayPal('approve');
    await j.expectPaid();
    await expect(page).toHaveURL(/\/donate\/basket\/$/);
    expect(urls.some((u) => u.endsWith('/api/donate/order'))).toBe(true);
    expect(urls.some((u) => u.includes('/donate/basket/?paypal=approved&donation=DW-'))).toBe(true);
    expectNoValuesIn(urls, PERSONAL);
  });
});
