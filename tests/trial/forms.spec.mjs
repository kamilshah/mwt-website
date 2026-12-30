// Trial cases 14 to 16, 18 and 19 (docs/TRIAL-SITE-TESTS.md): the forms, without sending one. Each is left incomplete, and
// trial-site.mjs stops anything that would send. Typed values are random letters, so none can belong to anyone.
// cspell:ignore framenavigated
import settings from '../../content/checkout.json' with { type: 'json' };
import { expect, give, test } from './trial-site.mjs';

const FORMS = { contact: '/contact-us/', giftAid: '/gift-aid-form/', checkout: '/donate/basket/' };
const letters = () => Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

async function openCheckout(page) {
  await give(page, 'sadaqah', '20');
  await page.goto(FORMS.checkout);
  await expect(page.getByText('Donations:')).toContainText('£20.00');
}
const summary = (page) => page.locator('.error-summary');

test('case 14: an empty contact form lists what is missing', async ({ page }) => {
  await page.goto(FORMS.contact);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(summary(page)).toContainText('There is a problem');
  await expect(page.getByLabel('Email address')).toHaveAttribute('aria-invalid', 'true');
});

test('case 14: an empty Gift Aid form lists what is missing, or says it is not open yet', async ({ page }) => {
  await page.goto(FORMS.giftAid);
  const button = page.getByRole('button', { name: 'Make my Gift Aid declaration' });
  const closed = page.getByText('Online Gift Aid declaration form:');
  await expect(button.or(closed)).toBeVisible();
  if (await closed.isVisible()) return; // the owner has switched the form off (GIFTAID_FORM_ENABLED)
  await button.click();
  for (const text of ['Enter your first name.', 'Enter a UK postcode in the correct format.', 'Tick the box to make your Gift Aid declaration.']) {
    await expect(summary(page)).toContainText(text);
  }
});

test('case 14: checkout lists the missing details, and refuses an empty basket', async ({ page }) => {
  await page.goto(FORMS.checkout);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(summary(page)).toContainText('Your basket is empty.');
  await openCheckout(page);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(summary(page)).toContainText('Enter your first name.');
  await expect(summary(page)).not.toContainText('Your basket is empty.');
});

test('case 15: Gift Aid needs a UK home address', async ({ page }) => {
  await openCheckout(page);
  await page.getByLabel('Country', { exact: true }).selectOption('other');
  await page.getByLabel(/^Boost my donation by 25% with Gift Aid/).check();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(summary(page)).toContainText('There is a problem');
  await page.getByLabel('Country name').fill(letters());
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(summary(page)).toContainText('Gift Aid needs a UK home address. Untick Gift Aid, or enter a UK address.');
});

test('case 16: the checkout tick boxes start as they should', async ({ page }) => {
  await openCheckout(page);
  for (const label of [/updates about .* by email$/, /^Please don’t send me updates or appeals by post$/, /^Boost my donation by 25% with Gift Aid/]) {
    await expect(page.getByLabel(label)).not.toBeChecked();
  }
  const contribution = page.getByLabel(`Add ${settings.donorContributionPercent}% to my donation as a contribution to processing costs`);
  if (settings.onlinePayment && settings.donorContributionPercent) {
    await expect(contribution).toBeChecked();
    await contribution.uncheck();
    await expect(contribution).not.toBeChecked();
  } else {
    await expect(contribution).toHaveCount(0);
  }
  await expect(page.locator('main')).not.toContainText(/paypal(’|')?s? fee/i);
});

test('case 18: checkout can be reached and used with the keyboard alone, and focus can be seen', async ({ page, isMobile }) => {
  await openCheckout(page);
  if (!isMobile) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  }
  const button = page.getByRole('button', { name: 'Continue to payment' });
  await expect(button).toBeVisible();
  const unseen = [];
  let reached = false;
  for (let i = 0; i < 150 && !reached; i += 1) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
      const seen = (outlineStyle !== 'none' && parseFloat(outlineWidth) > 0) || boxShadow !== 'none';
      return { page: el === document.body, name: el.id || el.textContent.trim().slice(0, 40), seen };
    });
    if (!focus.page && !focus.seen) unseen.push(focus.name);
    reached = await button.evaluate((el) => el === document.activeElement);
  }
  expect(unseen, 'focused, with nothing to show it').toEqual([]);
  expect(reached, 'the Tab key reaches "Continue to payment"').toBe(true);
  await page.keyboard.press('Enter');
  await expect(summary(page)).toBeFocused();
});

test('case 19: what is typed in a form never appears in an address', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(r.url()));
  page.on('framenavigated', (f) => urls.push(f.url()));
  const typed = [];
  const closed = page.getByText('Online Gift Aid declaration form:');
  for (const [form, path] of Object.entries(FORMS)) {
    if (form === 'checkout') await openCheckout(page);
    else await page.goto(path);
    const boxes = page.locator('main form').locator('input[type=text]:not([id^=basket-]), input[type=email], textarea');
    if (form === 'giftAid') {
      await expect(boxes.first().or(closed)).toBeVisible();
      if (await closed.isVisible()) continue; // switched off by the owner, as in case 14
    }
    await expect(boxes, `${form}: the form has boxes to fill`).not.toHaveCount(0);
    for (const box of await boxes.all()) {
      const value = letters();
      typed.push(value);
      await box.fill(value);
    }
    // Every form still has a problem (no real email address), so the button can't send it.
    const button = page.getByRole('button', { name: /^(Send message|Make my Gift Aid declaration|Continue to payment)$/ });
    await button.click();
    expect(new URL(page.url()).pathname).toBe(path);
  }
  for (const url of urls) for (const value of typed) expect(decodeURIComponent(url)).not.toContain(value);
});
