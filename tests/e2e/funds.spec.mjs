import { expect, test } from '@playwright/test';
import data from '../../content/funds.json' with { type: 'json' };
import { formatAsOf } from '../../scripts/update-nisab.mjs';

const names = data.funds.map((f) => f.name);
const zakatNisab = data.funds.find((f) => f.slug === 'zakat').nisab;

test.describe('funds catalogue (REQ-FUNDS-001)', () => {
  test('lists every canonical fund and no Qurbani', async ({ page }) => {
    await page.goto('/donate/');
    const list = page.getByRole('list', { name: 'Funds' });
    await expect(list.getByRole('heading')).toHaveText([...names].sort((a, b) => a.localeCompare(b)));
    await expect(page.getByRole('status')).toHaveText(`Showing ${names.length} of ${names.length} funds`);
    await expect(page.locator('body')).not.toContainText(/qurbani/i);
  });

  test('sorts and filters', async ({ page }) => {
    await page.goto('/donate/');
    const headings = page.getByRole('list', { name: 'Funds' }).getByRole('heading');
    await page.getByLabel('Sort by').selectOption('name-desc');
    await expect(headings.first()).toHaveText('Zakat');
    await page.getByLabel('Search funds').fill('madinah');
    await expect(headings).toHaveText(['Madinah Project']);
    await page.getByLabel('Search funds').fill('');
    await page.getByLabel(/confirmed zakat-eligible funds only/i).check();
    const eligible = data.funds.filter((f) => f.zakatEligible === true).map((f) => f.name).sort((a, b) => b.localeCompare(a));
    await expect(headings).toHaveText(eligible);
  });

  test('Kaffarah is given by the number of days at £7 per day (T-080)', async ({ page }) => {
    await page.goto('/product/kaffarah/');
    const give = page.getByRole('region', { name: 'Give to Kaffarah' });
    await expect(give.getByLabel('Number of days (£7 per day)')).toHaveValue('');
    await give.getByLabel('Number of days (£7 per day)').fill('3');
    await expect(give.getByText('Total: £21.00')).toBeVisible();
    await expect(give.getByLabel(/^Amount/)).toHaveCount(0);
  });

  test('Fidyah is £7 per day, £210 for 30 days', async ({ page }) => {
    await page.goto('/donate/');
    await page.locator('main').getByRole('link', { name: 'Fidyah', exact: true }).click();
    await expect(page).toHaveURL(/\/product\/fidya\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fidyah');
    await expect(page.locator('main')).toContainText('£7 per day (£210 for 30 days)');
    const give = page.getByRole('region', { name: 'Give to Fidyah' });
    await expect(give.locator('.result')).toHaveText('Total: £210.00');
    await give.getByLabel('Number of days (£7 per day)').fill('10');
    await expect(give.locator('.result')).toHaveText('Total: £70.00');
  });

  test('Zakat shows the dated 612.36g silver nisab and a live-rate reminder', async ({ page }) => {
    await page.goto('/product/zakat/');
    const nisab = page.getByRole('region', { name: 'Nisab' });
    await expect(nisab).toContainText('612.36g of silver');
    await expect(nisab).toContainText(`£${zakatNisab.approxGbp.toFixed(2)} as of ${formatAsOf(zakatNisab.asOf)}`);
    await expect(nisab).toContainText(/silver price/i);
    await expect(page.locator('body')).not.toContainText('379.66');
  });

  test('every fund has a page', async ({ page }) => {
    for (const f of data.funds) {
      const res = await page.goto(`/product/${f.slug}/`);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(f.name);
    }
  });
});
