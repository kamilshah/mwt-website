import { expect, test } from '@playwright/test';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

// T-051 (REQ-PAY-001): basket and checkout on the built site. Synthetic donor values only.
const DONOR_EMAIL = ['donor', 'example.org'].join('@');

test.describe('donation basket and checkout (T-051)', () => {
  test('adds funds from their pages, changes the basket, and keeps personal details out of the browser', async ({ page }) => {
    await page.goto('/product/sadaqah/');
    await page.getByLabel('Amount (£)').fill('25');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'added to your basket' })).toContainText('Sadaqah: £25.00');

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

  test('every press is confirmed, in view and without losing focus (T-093)', async ({ page }) => {
    // A short screen, so the page can always scroll far enough to put the button at the bottom edge.
    await page.setViewportSize({ width: page.viewportSize().width, height: 420 });
    await page.goto('/product/general-donation/');
    const button = page.getByRole('button', { name: /(Add to|Update) basket/ });
    const status = page.locator('.add-to-basket').getByRole('status');
    const press = async (amount) => {
      await page.getByLabel('Amount (£)').fill(amount);
      // The hardest case: the button sits at the very bottom of the screen, so its message starts out of view.
      // A plain mouse click, because button.click() may scroll the page itself.
      await button.evaluate((el) => window.scrollBy({ top: el.getBoundingClientRect().bottom - window.innerHeight + 4, behavior: 'instant' }));
      const box = await button.boundingBox();
      expect(Math.abs(420 - box.y - box.height - 4)).toBeLessThan(2);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await press('20');
    await expect(status).toContainText('General Donation: £20.00 added to your basket.');
    await expect(status).toBeInViewport({ ratio: 1 });
    await expect(button).toBeFocused();
    await press('20');
    await expect(status).toContainText('No change: General Donation is already £20.00 in your basket.');
    await expect(status).toBeInViewport({ ratio: 1 });
    await press('30');
    await expect(status).toContainText('General Donation updated from £20.00 to £30.00.');
    await expect(status).toBeInViewport({ ratio: 1 });

    await page.getByLabel('Amount (£)').fill('ten');
    await button.click();
    await expect(page.locator('.add-to-basket').getByRole('alert')).toContainText('Enter an amount in pounds');
    await expect(page.getByLabel('Amount (£)')).toBeFocused();
    await expect(status).toBeEmpty();
  });

  test('a change the browser refuses to save is still used on the basket page (T-093)', async ({ page }) => {
    await page.goto('/product/general-donation/');
    await page.getByLabel('Amount (£)').fill('20');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await page.getByLabel('Amount (£)').fill('30');
    await page.getByRole('button', { name: 'Update basket' }).click();
    await expect(page.locator('.add-to-basket').getByRole('status')).toContainText('your browser is not saving the basket');
    await page.getByRole('link', { name: 'View basket and check out' }).click();
    await expect(page.getByLabel('Amount for General Donation in pounds')).toHaveValue('30.00');
  });

  test('a basket saved in another tab replaces a change this tab could not save (T-093)', async ({ page, context }) => {
    const add = async (tab, amount) => {
      await tab.getByLabel('Amount (£)').fill(amount);
      await tab.getByRole('button', { name: /(Add to|Update) basket/ }).click();
    };
    await page.goto('/product/general-donation/');
    await add(page, '20');
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await add(page, '30');
    const card = page.locator('.add-to-basket');
    await expect(card.getByRole('status')).toContainText('updated from £20.00 to £30.00.');

    const other = await context.newPage();
    await other.goto('/product/general-donation/');
    await add(other, '45');
    await expect(card).toContainText('You have £45.00 for General Donation in your basket.');
    await expect(card).not.toContainText('£30.00');

    await add(page, '30');
    await other.goto('/donate/basket/');
    await other.getByRole('button', { name: /Remove/ }).click();
    await expect(card).not.toContainText('in your basket');
    await expect(card.getByRole('button', { name: 'Add to basket' })).toBeVisible();
  });

  test('a fund page says a new amount will replace the one in the basket (T-094)', async ({ page }) => {
    for (const [path, fund, label, value, first, next] of [
      ['/product/general-donation/', 'General Donation', 'Amount (£)', '20', '£20.00', '35'],
      ['/product/fidya/', 'Fidyah', /^Number of days/, '3', null, '5'],
    ]) {
      await page.goto(path);
      const card = page.locator('.add-to-basket');
      await expect(card).not.toContainText('will replace it');
      await page.getByLabel(label).fill(value);
      await card.getByRole('button', { name: 'Add to basket' }).click();
      await expect(card.locator('.add-to-basket__status')).toContainText('added to your basket.');
      await expect(card).not.toContainText('will replace it');

      await page.reload();
      const note = card.getByText(/A new amount will replace it\.$/);
      await expect(note).toContainText(`for ${fund} in your basket.`);
      if (first) await expect(note).toContainText(`You have ${first}`);
      await page.getByLabel(label).fill(next);
      await card.getByRole('button', { name: 'Update basket' }).click();
      await expect(card.locator('.add-to-basket__status')).toContainText(`${fund} updated from`);
      await expect(note).toHaveCount(0);
    }
  });

  test('the header shows the basket on every page without moving anything (T-095)', async ({ page, isMobile }) => {
    const header = page.locator('.site-header');
    const link = header.getByRole('link', { name: /^Basket \(/ });
    const layout = () =>
      page.evaluate(() =>
        ['.site-header', '.site-header__brand', '.site-nav', 'main'].map((s) => {
          const { x, y, width } = document.querySelector(s).getBoundingClientRect();
          return [s, x, y + (s === 'main' ? window.scrollY : 0), width];
        }),
      );
    const add = async (label, value) => {
      await page.getByLabel(label).fill(value);
      await page.getByRole('button', { name: 'Add to basket' }).click();
    };

    await page.goto('/product/general-donation/');
    await expect(link).toHaveCount(0);
    const before = await layout();
    await add('Amount (£)', '20');
    await expect(link).toHaveAccessibleName('Basket (1)');
    expect(await layout()).toEqual(before);

    await page.goto('/product/fidya/');
    await add(/^Number of days/, '3');
    await expect(link).toHaveAccessibleName('Basket (2)');

    await page.goto('/about-us/');
    if (isMobile) await expect(header.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
    await expect(link).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect(link).toBeInViewport({ ratio: 1 });

    await page.setViewportSize({ width: 320, height: 640 });
    await expect(link).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await link.click();
    await expect(page).toHaveURL(/\/donate\/basket\/$/);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: /Remove/ }).first().click();
    await expect(link).toHaveAccessibleName('Basket (1)');
    await page.getByRole('button', { name: /Remove/ }).click();
    await expect(link).toHaveCount(0);
  });

  test('the header still shows a basket the browser refuses to save (T-095)', async ({ page, isMobile }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await page.goto('/product/general-donation/');
    await page.getByLabel('Amount (£)').fill('20');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    if (isMobile) await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About us' }).click();
    await expect(page).toHaveURL(/\/about-us\/$/);
    await expect(page.locator('.site-header').getByRole('link', { name: 'Basket (1)' })).toBeVisible();
  });

  test('the basket page is kept out of search and the sitemap', async ({ page, request }) => {
    await page.goto('/donate/basket/');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByText('Your basket is empty.')).toBeVisible();
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).not.toContain('/donate/basket/');
  });
});
