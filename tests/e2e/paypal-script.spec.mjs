import { expect, test } from '@playwright/test';
import checkout from '../../content/checkout.json' with { type: 'json' };
import { sitemapUrls, toLocalPath } from './helpers.mjs';

// T-105 (#197, REQ-PAY-001): only the basket page's security policy lets PayPal in, and nothing contacts PayPal while
// the site has no PayPal settings, as here: at most the basket page asks for them. PayPal itself is never contacted: every request to it is answered here.
const SCRIPT = 'https://www.paypal.com/sdk/js?client-id=SYNTHETIC';
const isPayPal = (url) => /(^|\.)paypal(objects)?\.com$/.test(new URL(url).hostname);

async function watchPayPal(page) {
  const asked = [];
  await page.route((url) => isPayPal(url.href), (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'application/javascript', body: 'window.paypal = {};' });
  });
  return asked;
}

const addScript = (page) =>
  page.evaluate(
    (src) =>
      new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve('loaded');
        s.onerror = () => resolve('blocked');
        document.head.append(s);
      }),
    SCRIPT,
  );

test.describe('PayPal on the basket page only (T-105)', () => {
  test('the basket page may load PayPal’s script; other pages can’t', async ({ page }) => {
    const asked = await watchPayPal(page);
    for (const path of ['/', '/donate/', '/product/zakat/', '/bank-transfer/', '/contact-us/']) {
      await page.goto(path);
      expect(await addScript(page), path).toBe('blocked');
    }
    expect(asked).toEqual([]);
    for (const path of ['/donate/basket', '/donate/basket/']) {
      await page.goto(path);
      expect(await addScript(page), path).toBe('loaded');
    }
  });

  test('without PayPal settings no page contacts PayPal, and only the basket page asks for them, while online payment is on', async ({ page, request }) => {
    const asked = await watchPayPal(page);
    page.on('request', (r) => r.url().includes('/api/donate/') && asked.push(r.url()));
    for (const url of [...(await sitemapUrls(request)), '/donate/basket/']) await page.goto(toLocalPath(url), { waitUntil: 'load' });
    await page.goto('/product/zakat/');
    await page.getByLabel('Amount (£)').fill('10');
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await page.getByRole('link', { name: 'View basket and check out' }).click();
    await expect(page.getByText('Donations:')).toContainText('£10.00');
    if (checkout.onlinePayment) {
      await expect(page.getByText(/We can’t reach PayPal at the moment/)).toBeVisible(); // and offers bank transfer
      expect([...new Set(asked.map((u) => new URL(u).pathname))]).toEqual(['/api/donate/config']);
    } else expect(asked).toEqual([]);
  });
});
