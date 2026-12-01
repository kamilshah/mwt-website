import { expect, test } from '@playwright/test';

const PUBLIC_EMAIL = ['info', 'mercywelfaretrust.com'].join('@');

test.describe('home, header and footer (REQ-HOME-001)', () => {
  test('shows the mission, contact email, charity number and a working local logo', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mercy Welfare Trust');
    await expect(page.getByRole('heading', { name: 'Our mission' })).toBeVisible();
    await expect(page.locator('main').getByRole('link', { name: PUBLIC_EMAIL })).toHaveAttribute('href', `mailto:${PUBLIC_EMAIL}`);
    await expect(page.locator('footer')).toContainText('UK Registered Charity 1147907');

    const logo = page.getByRole('banner').getByRole('img', { name: 'Mercy Welfare Trust logo' });
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    expect(await logo.getAttribute('src')).toContain('mwt-logo.png');
  });

  test('footer links to the policy pages', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    for (const name of ['100% Donation Policy', 'Gift Aid', 'Privacy Policy']) {
      await expect(footer.getByRole('link', { name })).toBeVisible();
    }
  });
});

test.describe('Gift Aid (REQ-GA-001)', () => {
  test('explains 25p per £1 and the 4-year rules, and estimates Gift Aid', async ({ page }) => {
    await page.goto('/gift-aid-form/');
    const main = page.locator('main');
    await expect(main).toContainText('25p for every £1');
    await expect(main).toContainText('£20 becomes £25');
    await expect(main).toContainText('4 years before it');
    await expect(main).toContainText('4 years from your last donation');
    await page.getByLabel('Your donation (£)').fill('100');
    await expect(page.getByRole('status')).toHaveText('Gift Aid adds £25.00, so your gift is worth £125.00.');
    await expect(main).toContainText('coming soon');
  });
});

test.describe('contact (REQ-CONTACT-001)', () => {
  test('builds a mailto link, asks for no personal details and sends nothing', async ({ page }) => {
    await page.goto('/contact-us/');
    for (const label of [/name/i, /phone/i, /address/i, /post ?code/i]) {
      await expect(page.getByLabel(label)).toHaveCount(0);
    }
    const requests = [];
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
    await page.getByLabel('Subject').selectOption('Gift Aid');
    await page.getByLabel('Message').fill('A question about Gift Aid');
    await expect(page.getByRole('link', { name: 'email link' })).toHaveAttribute(
      'href',
      `mailto:${PUBLIC_EMAIL}?subject=Gift%20Aid&body=A%20question%20about%20Gift%20Aid`,
    );
    // The site may lazy-load its own scripts, but nothing the visitor typed is ever sent anywhere.
    const origin = new URL(page.url()).origin;
    for (const r of requests) {
      expect(r.method, r.url).toBe('GET');
      expect(new URL(r.url).origin, r.url).toBe(origin);
      expect(decodeURIComponent(r.url + r.body)).not.toContain('A question about Gift Aid');
    }
  });
});

test.describe('policies (REQ-POLICY-001)', () => {
  test('100% Donation Policy copy', async ({ page }) => {
    await page.goto('/100-donation-policy/');
    const main = page.locator('main');
    await expect(main).toContainText('delivers 100% of your donation to the cause you choose, with no deductions');
    await expect(main).toContainText('general fund and from Gift Aid reclaimed from HMRC');
    await expect(main).toContainText('UK Registered Charity No. 1147907');
  });

  test('Privacy Policy copy, with unconfirmed parts marked', async ({ page }) => {
    await page.goto('/privacy-policy/');
    const main = page.locator('main');
    await expect(main).toContainText('https://mercywelfaretrust.com');
    await expect(main).toContainText(PUBLIC_EMAIL);
    await expect(main).toContainText('Gift Aid records are kept for 4 years from your last donation');
    await expect(main).toContainText('this website does not store what you type');
    await expect(main.locator('.tbd').first()).toBeVisible();
  });
});
