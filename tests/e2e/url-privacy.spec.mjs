// T-083 (#140): what a visitor types is never put in a URL: not in the page address after submitting, and not in
// any request the page makes. Synthetic values only: random letters made at run time, so nothing can match by
// chance and nothing personal is ever used. The Gift Aid form is off in the default build; the static guard
// tests/unit/url-privacy.test.mjs covers it.
// cspell:ignore framenavigated
import { expect, test } from '@playwright/test';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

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

  test('donation basket and checkout', async ({ page }) => {
    const urls = recordUrls(page);
    const values = {
      first: `Aisha${token()}`,
      surname: `Khan${token()}`,
      email: [token(), 'example.org'].join('@'),
      house: `House ${token()}`,
      street: `Street ${token()}`,
      town: `Town ${token()}`,
    };
    await page.goto('/product/sadaqah/');
    await page.getByLabel('Amount (£)').fill('25');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await page.getByRole('link', { name: 'View basket and check out' }).click();
    await page.getByLabel('First name').fill(values.first);
    await page.getByLabel('Surname').fill(values.surname);
    await page.getByLabel('Email address (for your receipt)').fill(values.email);
    await page.getByLabel('House name or number').fill(values.house);
    await page.getByLabel('Street').fill(values.street);
    await page.getByLabel('Town or city').fill(values.town);
    await page.getByLabel('Postcode').fill(SAMPLE_POSTCODE);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(page.getByText(/Online payment is not switched on yet/)).toBeVisible();
    await expect(page).toHaveURL(/\/donate\/basket\/$/);
    expectNoValuesIn(urls, [...Object.values(values), SAMPLE_POSTCODE]);
  });
});
