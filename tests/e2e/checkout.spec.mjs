import { expect, test } from '@playwright/test';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

// T-051 (REQ-PAY-001): basket and checkout on the built site. Synthetic donor values only.
const DONOR_EMAIL = ['donor', 'example.org'].join('@');

test.describe('donation basket and checkout (T-051)', () => {
  test('adds funds from their pages, changes the basket, and keeps personal details out of the browser', async ({ page }) => {
    await page.goto('/product/sadaqah/');
    await page.getByLabel('Amount (£)').fill('25');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'in your basket' })).toContainText('Sadaqah: £25.00');

    await page.goto('/product/fidya/');
    await page.getByLabel('Number of days (£7 per day)').fill('10');
    await page.getByRole('button', { name: 'Add to basket' }).click();

    await page.getByRole('link', { name: 'View basket and check out' }).click();
    await expect(page).toHaveURL(/\/donate\/basket\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your basket');
    await expect(page.getByLabel('Amount for Sadaqah in pounds')).toHaveValue('25.00');
    await expect(page.getByLabel('Amount for Fidyah in pounds')).toHaveValue('70.00');
    await expect(page.getByText('Donations:')).toContainText('£95.00');

    await page.getByRole('button', { name: 'Remove Fidyah' }).click();
    await expect(page.getByText('Total to pay:')).toContainText('£25.00');

    await page.getByLabel('First name').fill('Aisha');
    await page.getByLabel('Surname').fill('Khan');
    await page.getByLabel('Email address (for your receipt)').fill(DONOR_EMAIL);
    await page.getByLabel('House name or number').fill('Rose Cottage');
    await page.getByLabel('Street').fill('Example Lane');
    await page.getByLabel('Town or city').fill('Example Town');
    await page.getByLabel('Postcode').fill(SAMPLE_POSTCODE);
    await expect(page.getByLabel('Please don’t send me updates or appeals by post')).not.toBeChecked();
    await page.getByLabel(/Boost my donation by 25% with Gift Aid/).check();
    await page.getByRole('checkbox', { name: /I want to Gift Aid my donation/ }).check();
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(page.getByText(/Online payment is not switched on yet/)).toBeVisible();

    const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    expect(stored).toContain('sadaqah');
    for (const personal of ['Aisha', 'Khan', DONOR_EMAIL, SAMPLE_POSTCODE, 'Rose Cottage']) expect(stored).not.toContain(personal);
    expect(page.url()).not.toContain('Aisha');
  });

  test('the basket page is kept out of search and the sitemap', async ({ page, request }) => {
    await page.goto('/donate/basket/');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByText('Your basket is empty.')).toBeVisible();
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).not.toContain('/donate/basket/');
  });
});
