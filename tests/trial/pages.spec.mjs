// Trial cases 1, 2, 4, 5, 7 and 20 (docs/TRIAL-SITE-TESTS.md), on a computer and a phone. What a page should say is read
// from content/, never written here.
import charity from '../../content/charity.json' with { type: 'json' };
import catalogue from '../../content/funds.json' with { type: 'json' };
import { formatAsOf } from '../../scripts/update-nisab.mjs';
import { expect, test } from './trial-site.mjs';

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

test('cases 1, 2, 4 and 20: every page opens, is marked as a test version and shows the right charity details', async ({ page, pages }) => {
  test.setTimeout(300_000);
  const problems = [];
  for (const path of pages) {
    const res = await page.goto(path);
    if (res.status() !== 200) problems.push(`${path}: status ${res.status()}`);
    await expect(page.getByRole('complementary', { name: 'Test site notice' }), path).toContainText('Test version.');
    await expect(page.getByRole('heading', { level: 1 }), path).toHaveCount(1);
    const text = await page.locator('body').innerText();
    if (!text.includes(charity.registrations[0].number)) problems.push(`${path}: no charity number`);
    const others = [...new Set(text.match(EMAIL_RE) ?? [])].filter((e) => e !== charity.contact.email);
    if (others.length) problems.push(`${path}: shows ${others.length} other email address(es)`);
    const noAlt = await page.locator('img:not([alt])').count();
    if (noAlt) problems.push(`${path}: ${noAlt} image(s) without a text alternative`);
  }
  expect(problems).toEqual([]);
});

test('case 5: every fund is listed and has its own page, and unconfirmed amounts say so', async ({ page }) => {
  await page.goto('/donate/');
  const list = page.getByRole('list', { name: 'Funds' });
  await expect(list.getByRole('heading')).toHaveCount(catalogue.funds.length);
  for (const fund of catalogue.funds) {
    const card = list.getByRole('article', { name: fund.name, exact: true });
    await expect(card).toContainText(fund.amountRule ?? /To be confirmed/i);
    if (fund.summary) await expect(card).toContainText(fund.summary);
  }
  for (const fund of catalogue.funds) {
    await page.goto(`/product/${fund.slug}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(fund.name);
  }
});

test('case 7: Zakat shows the nisab figure and its date', async ({ page }) => {
  const { nisab } = catalogue.funds.find((f) => f.slug === 'zakat');
  await page.goto('/product/zakat/');
  await expect(page.getByRole('region', { name: 'Nisab' })).toContainText(`£${nisab.approxGbp.toFixed(2)} as of ${formatAsOf(nisab.asOf)}`);
});

test('case 20: an address that does not exist gives a helpful "not found" page', async ({ page }) => {
  const res = await page.goto('/trial-test-no-such-page/');
  expect(res.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await expect(page.getByRole('complementary', { name: 'Test site notice' })).toBeVisible();
  await expect(page.locator('main').getByRole('link')).not.toHaveCount(0);
});
