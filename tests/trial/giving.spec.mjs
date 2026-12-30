// Trial cases 6 and 8 to 13 (docs/TRIAL-SITE-TESTS.md): the calculators, the fund filter and the basket. The basket is
// kept in the browser only, so nothing here reaches the server. Amounts are worked out from content/.
import settings from '../../content/checkout.json' with { type: 'json' };
import catalogue from '../../content/funds.json' with { type: 'json' };
import { expect, give, test } from './trial-site.mjs';

const pounds = (n) => `£${n.toFixed(2)}`;
const dailyFund = catalogue.funds.find((f) => f.slug === 'fidya');

test('case 6: the Zakat filter leaves only the confirmed Zakat-eligible funds', async ({ page }) => {
  await page.goto('/donate/');
  await page.getByLabel(/confirmed zakat-eligible funds only/i).check();
  const eligible = catalogue.funds.filter((f) => f.zakatEligible === true).map((f) => f.name);
  await expect(page.getByRole('list', { name: 'Funds' }).getByRole('heading')).toHaveText(eligible.sort((a, b) => a.localeCompare(b)));
});

test('case 8: the Gift Aid estimator adds 25%', async ({ page }) => {
  await page.goto('/gift-aid-form/');
  const estimator = page.getByRole('region', { name: 'Gift Aid estimator' });
  for (const amount of [20, 100]) {
    await estimator.getByLabel('Your donation (£)').fill(String(amount));
    await expect(estimator.getByRole('status')).toHaveText(`Gift Aid adds ${pounds(amount / 4)}, so your gift is worth ${pounds(amount * 1.25)}.`);
  }
});

test('case 9: Fidyah is worked out by whole days, and other numbers are refused', async ({ page }) => {
  await page.goto('/product/fidya/');
  const card = page.locator('.add-to-basket');
  await card.locator('input').fill('30');
  await expect(card.locator('.result')).toHaveText(`Total: ${pounds(30 * dailyFund.dailyRateGbp)}`);
  for (const days of ['0', '1.5', '367']) {
    await card.locator('input').fill(days);
    await card.getByRole('button', { name: 'Add to basket' }).click();
    await expect(card.getByRole('alert'), `${days} days`).toHaveText('Enter a whole number of days from 1 to 366.');
  }
  await expect(page.getByRole('link', { name: /^Basket \(/ })).toHaveCount(0);
});

test('case 10: an amount under the minimum gift is refused, and the minimum is taken', async ({ page }) => {
  const minimum = settings.minimumGiftGbp;
  const card = await give(page, 'sadaqah', (minimum - 0.01).toFixed(2));
  await expect(card.getByRole('alert')).toContainText(`at least ${pounds(minimum)}`);
  await give(page, 'sadaqah', String(minimum));
  await expect(card.getByRole('status')).toContainText(`Sadaqah: ${pounds(minimum)} added to your basket.`);
});

test('cases 11 to 13: the basket adds up, replaces, removes and is remembered', async ({ page }) => {
  const total = page.getByText('Donations:');
  const count = (n) => page.getByRole('link', { name: `Basket (${n})`, exact: true });

  // Case 11: two funds, each confirmed.
  let card = await give(page, 'zakat', '100');
  await expect(card.getByRole('status')).toContainText('Zakat: £100.00 added to your basket.');
  card = await give(page, 'sadaqah', '20');
  await expect(card.getByRole('status')).toContainText('Sadaqah: £20.00 added to your basket.');
  await expect(count(2)).toBeVisible();
  await page.goto('/donate/basket/');
  await expect(total).toContainText('£120.00');

  // Case 12: a second amount for the same fund replaces the first, and the page says so beforehand.
  await page.goto('/product/zakat/');
  await expect(page.locator('.add-to-basket')).toContainText('You have £100.00 for Zakat in your basket. A new amount will replace it.');
  card = await give(page, 'zakat', '50');
  await expect(card.getByRole('status')).toContainText('Zakat updated from £100.00 to £50.00.');
  await page.goto('/donate/basket/');
  await expect(page.getByLabel('Amount for Zakat in pounds')).toHaveCount(1);
  await expect(total).toContainText('£70.00');

  // Case 13: change one, remove one, go elsewhere and come back.
  await page.getByLabel('Amount for Zakat in pounds').fill('60');
  await expect(total).toContainText('£80.00');
  await page.getByRole('button', { name: 'Remove Sadaqah' }).click();
  await expect(total).toContainText('£60.00');
  await page.goto('/about-us/');
  await expect(count(1)).toBeVisible();
  await page.goto('/donate/basket/');
  await expect(page.getByLabel('Amount for Zakat in pounds')).toHaveValue('60.00');
  await expect(page.getByRole('listitem').filter({ has: page.getByLabel(/^Amount for/) })).toHaveCount(1);
});
