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

test.describe('about us (REQ-CORE-INFO-001)', () => {
  test('tells the story since 2011, grassroots delivery and transparency, with the logo and contact email', async ({ page }) => {
    for (const path of ['/about-us/', '/about']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/about-us\/$/);
    }
    const main = page.locator('main');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About us');
    await expect(main).toContainText('UK Registered Charity No. 1147907');
    await expect(main).toContainText('active since 2011');
    await expect(main).toContainText('food distribution, healthcare, education and emergency relief');
    await expect(page.getByRole('heading', { name: /grassroots partnerships and local volunteers/i })).toBeVisible();
    await expect(main.getByRole('link', { name: '100% Donation Policy' })).toHaveAttribute('href', '/100-donation-policy/');
    await expect(main.getByRole('link', { name: PUBLIC_EMAIL })).toHaveAttribute('href', `mailto:${PUBLIC_EMAIL}`);
    const logo = main.getByRole('img', { name: 'Mercy Welfare Trust logo' });
    expect(await logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  });
});

test.describe('contact (REQ-CORE-INFO-001, REQ-CONTACT-001)', () => {
  // Synthetic test values only; the address is assembled at runtime.
  const visitorEmail = ['visitor', 'example.org'].join('@');

  test('validates input and shows accessible errors', async ({ page }) => {
    await page.goto('/contact-us/');
    await page.getByRole('button', { name: 'Open in my email app' }).click();
    const summary = page.locator('.error-summary');
    await expect(summary).toHaveAttribute('role', 'alert');
    await expect(summary).toContainText('There is a problem');
    await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByRole('button', { name: 'Open in my email app' }).click();
    await expect(summary).toContainText('correct format');
  });

  test('asks for no phone, address or postcode, and sends nothing anywhere', async ({ page }) => {
    await page.goto('/contact');
    await expect(page).toHaveURL(/\/contact-us\/$/);
    for (const label of [/phone/i, /street/i, /city/i, /post ?code/i]) {
      await expect(page.getByLabel(label)).toHaveCount(0);
    }
    const requests = [];
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
    await page.getByLabel('Title (optional)').selectOption('Dr');
    await page.getByLabel('Name').fill('A Visitor');
    await page.getByLabel('Email address').fill(visitorEmail);
    await page.getByLabel('Subject').selectOption('Gift Aid');
    await page.getByLabel('Message').fill('A question about Gift Aid');
    await page.getByLabel(/twenty five plus three/i).fill('28');
    await page.getByRole('button', { name: 'Open in my email app' }).click();

    const link = page.getByRole('status').getByRole('link', { name: 'email link' });
    const href = await link.getAttribute('href');
    expect(href.startsWith(`mailto:${PUBLIC_EMAIL}?subject=Gift%20Aid&body=`)).toBe(true);
    expect(decodeURIComponent(href)).toContain('From: Dr A Visitor');

    // The only hand-off is the mailto: to the email app. The site may lazy-load its own scripts,
    // but nothing the visitor typed is ever sent anywhere over the network.
    const origin = new URL(page.url()).origin;
    for (const r of requests) {
      if (r.url.startsWith('mailto:')) {
        expect(r.url.startsWith(`mailto:${PUBLIC_EMAIL}?`)).toBe(true);
        continue;
      }
      expect(['GET', 'HEAD'], r.url).toContain(r.method); // page prefetches only; never POST/PUT
      expect(new URL(r.url).origin, r.url).toBe(origin);
      const sent = decodeURIComponent(r.url + r.body);
      expect(sent).not.toContain('A question about Gift Aid');
      expect(sent).not.toContain('A Visitor');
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
