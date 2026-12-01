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
    // Served as a small pre-resized WebP, not the 1290px original.
    expect(await logo.getAttribute('src')).toMatch(/^\/img\/mwt-logo-\d+\.webp$/);
    expect(await logo.getAttribute('srcset')).toContain('/img/mwt-logo-128.webp 1x');
    const res = await page.request.get(await logo.getAttribute('src'));
    expect(res.headers()['content-type']).toBe('image/webp');
    expect((await res.body()).length).toBeLessThan(20_000);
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

  async function fillValid(page) {
    await page.getByLabel('Title (optional)').selectOption('Dr');
    await page.getByLabel('Name').fill('A Visitor');
    await page.getByLabel('Email address').fill(visitorEmail);
    await page.getByLabel('Subject').selectOption('Gift Aid');
    await page.getByLabel('Message').fill('A question about Gift Aid');
    await page.getByLabel(/twenty five plus three/i).fill('28');
  }

  test('validates input in the browser, shows accessible errors and posts nothing', async ({ page }) => {
    let posted = 0;
    await page.route('**/api/contact', (route) => {
      posted += 1;
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto('/contact-us/');
    await page.getByRole('button', { name: 'Send message' }).click();
    const summary = page.locator('.error-summary');
    await expect(summary).toHaveAttribute('role', 'alert');
    await expect(summary).toContainText('There is a problem');
    await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(summary).toContainText('correct format');
    expect(posted).toBe(0);
  });

  test('submits internally to /api/contact only, with no phone, address or postcode fields', async ({ page }) => {
    // The Cloudflare Pages Function is unit-tested; here the browser side is checked against a stub.
    const submissions = [];
    await page.route('**/api/contact', (route) => {
      submissions.push({ method: route.request().method(), json: route.request().postDataJSON() });
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto('/contact');
    await expect(page).toHaveURL(/\/contact-us\/$/);
    for (const label of [/phone/i, /street/i, /city/i, /post ?code/i]) {
      await expect(page.getByLabel(label)).toHaveCount(0);
    }
    const requests = [];
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
    await fillValid(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('status')).toContainText('Your message has been sent');

    expect(submissions).toEqual([
      {
        method: 'POST',
        json: { title: 'Dr', name: 'A Visitor', email: visitorEmail, subject: 'Gift Aid', message: 'A question about Gift Aid', verify: '28' },
      },
    ]);
    // No mail client, and the message goes nowhere except the site's own endpoint.
    const origin = new URL(page.url()).origin;
    for (const r of requests) {
      expect(r.url.startsWith('mailto:'), r.url).toBe(false);
      expect(new URL(r.url).origin, r.url).toBe(origin);
      if (new URL(r.url).pathname !== '/api/contact') {
        expect(['GET', 'HEAD'], r.url).toContain(r.method);
        expect(decodeURIComponent(r.url + r.body)).not.toContain('A question about Gift Aid');
      }
    }
  });

  test('shows server-side errors and a fallback email if sending fails', async ({ page }) => {
    let reply = { status: 422, json: { ok: false, errors: { verify: 'Enter the answer as a number.' } } };
    await page.route('**/api/contact', (route) => route.fulfill(reply));
    await page.goto('/contact-us/');
    await fillValid(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.locator('.error-summary')).toContainText('Enter the answer as a number.');

    reply = { status: 502, json: { ok: false, error: 'We could not send your message right now.' } };
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('status')).toContainText('could not send your message');
    await expect(page.getByRole('status').getByRole('link', { name: PUBLIC_EMAIL })).toHaveAttribute('href', `mailto:${PUBLIC_EMAIL}`);
  });

  test('writes nothing the visitor typed to the browser console', async ({ page }) => {
    const consoleLines = [];
    page.on('console', (m) => consoleLines.push(m.text()));
    await page.route('**/api/contact', (route) => route.fulfill({ status: 200, json: { ok: true } }));
    await page.goto('/contact-us/');
    await fillValid(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('status')).toContainText('Your message has been sent');
    const all = consoleLines.join('\n');
    for (const value of ['A Visitor', visitorEmail, 'A question about Gift Aid']) expect(all).not.toContain(value);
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
    await expect(main).toContainText('this website does not store or log them');
    await expect(main.locator('.tbd').first()).toBeVisible();
  });
});

test.describe('editor-managed content pages', () => {
  test('a content page renders with its metadata, canonical and breadcrumb', async ({ page }) => {
    await page.goto('/counselling-and-psychotherapy/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Counselling and Psychotherapy');
    await expect(page.locator('main')).toContainText('stress, anxiety, depression, grief and trauma');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://mercywelfaretrust.com/counselling-and-psychotherapy/');
    await expect(page.locator('main').getByRole('link', { name: 'contact form' })).toHaveAttribute('href', '/contact-us/');
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((b) => JSON.parse(b));
    expect(blocks.some((b) => b['@type'] === 'BreadcrumbList')).toBe(true);
  });
});
