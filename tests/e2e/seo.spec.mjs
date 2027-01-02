import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CANONICAL_ORIGIN, sitemapUrls, toLocalPath } from './helpers.mjs';
import data from '../../content/funds.json' with { type: 'json' };

const funds = data.funds;

test.describe('SEO (REQ-SEO-001)', () => {
  test('robots.txt allows crawling and points to the sitemap', async ({ request }) => {
    const text = await (await request.get('/robots.txt')).text();
    expect(text).toContain('User-Agent: *');
    expect(text).toContain('Allow: /');
    expect(text).toContain(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`);
  });

  test('sitemap lists every page, every fund and every published content page', async ({ request }) => {
    const urls = await sitemapUrls(request);
    const contentPages = readdirSync('content/pages').filter(
      (f) => f.endsWith('.md') && !/^published:\s*false\s*$/m.test(readFileSync(`content/pages/${f}`, 'utf8')),
    );
    expect(urls).toHaveLength(10 + funds.length + contentPages.length); // 10 app pages incl. /bank-transfer/, /our-projects/ and /our-projects/past/
    for (const f of contentPages) expect(urls).toContain(`${CANONICAL_ORIGIN}/${f.replace(/\.md$/, '')}/`);
    expect(urls.filter((u) => u.includes('/product/'))).toHaveLength(funds.length);
    for (const u of urls) expect(u).toMatch(/^https:\/\/mercywelfaretrust\.com\/(.*\/)?$/);
  });

  test('every kind of page links the tab icon and the home-screen icon, and both are served (T-121)', async ({ page, request }) => {
    for (const path of ['/', '/donate/', '/donate/basket/', `/product/${funds[0].slug}/`, '/privacy-policy/']) {
      await page.goto(path);
      for (const rel of ['icon', 'apple-touch-icon']) {
        const href = await page.locator(`link[rel="${rel}"]`).getAttribute('href');
        const res = await request.get(new URL(href, page.url()).pathname);
        expect(res.status(), `${rel} on ${path}`).toBe(200);
        expect(res.headers()['content-type']).toBe('image/png');
      }
    }
  });

  test('every sitemap page has a unique title, its own canonical, Open Graph and the NGO JSON-LD', async ({ page, request }) => {
    const urls = await sitemapUrls(request);
    const titles = new Set();
    for (const url of urls) {
      await page.goto(toLocalPath(url));
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', url);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', url);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{20,}/);
      const title = await page.title();
      expect(titles.has(title), `duplicate title: ${title}`).toBe(false);
      titles.add(title);

      const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
      const raw = blocks.join('\n');
      expect(raw).not.toContain('<');
      const ngo = blocks.map((b) => JSON.parse(b)).find((d) => d['@type'] === 'NGO');
      expect(ngo).toMatchObject({
        url: CANONICAL_ORIGIN,
        logo: `${CANONICAL_ORIGIN}/images/mwt-logo.png`,
        identifier: { value: '1147907' },
      });
      expect(raw).not.toMatch(/address|postalCode|streetAddress|telephone/i);
    }
  });

  test('every sitemap page has a description search engines show in full (50–160 characters), each one different', async ({ page, request }) => {
    const seen = new Map();
    for (const url of await sitemapUrls(request)) {
      await page.goto(toLocalPath(url));
      const d = await page.locator('meta[name="description"]').getAttribute('content');
      expect(d.length, `${url}: ${d.length} characters`).toBeGreaterThanOrEqual(50);
      expect(d.length, `${url}: ${d.length} characters`).toBeLessThanOrEqual(160);
      expect(seen.get(d), `${url} repeats the description of ${seen.get(d)}`).toBeUndefined();
      seen.set(d, url);
    }
  });

  test('an unknown address gets a 404 page that is kept out of search and claims no other address (#203)', async ({ page }) => {
    const response = await page.goto('/this-page-does-not-exist/');
    expect(response.status()).toBe(404);
    await expect(page).toHaveTitle('Page not found | Mercy Welfare Trust');
    await expect(page.locator('meta[name="robots"]')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  });

  test('fund pages carry a breadcrumb', async ({ page }) => {
    await page.goto('/product/fidya/');
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((b) => JSON.parse(b));
    const crumbs = blocks.find((d) => d['@type'] === 'BreadcrumbList');
    expect(crumbs.itemListElement.map((i) => i.item)).toEqual([
      `${CANONICAL_ORIGIN}/`,
      `${CANONICAL_ORIGIN}/donate/`,
      `${CANONICAL_ORIGIN}/product/fidya/`,
    ]);
  });

  test('the logo is served locally for structured data', async ({ request }) => {
    const res = await request.get('/images/mwt-logo.png');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  });

  test('a legacy query string still renders the page with a clean canonical', async ({ page }) => {
    await page.goto('/donate/?kubio-preview=1');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${CANONICAL_ORIGIN}/donate/`);
  });
});

test.describe('security headers (public/_headers)', () => {
  test('pages are served with the security headers and break no CSP rule', async ({ page }) => {
    const violations = [];
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
    });
    for (const path of ['/', '/donate/', '/product/fidya/', '/contact-us/', '/about-us/']) {
      const res = await page.goto(path);
      const h = res.headers();
      expect(h['content-security-policy'], path).toContain("default-src 'self'");
      expect(h['x-content-type-options']).toBe('nosniff');
      expect(h['x-frame-options']).toBe('DENY');
      // Interact a little so client components run under the policy.
      await page.waitForLoadState('networkidle');
    }
    expect(violations).toEqual([]);
  });
});

test.describe('CMS editor page', () => {
  test('/admin/ has its own security policy and is not indexed', async ({ page }) => {
    await page.route('https://unpkg.com/**', (route) => route.abort()); // no network in tests
    const res = await page.goto('/admin/');
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h['x-robots-tag']).toBe('noindex');
    expect(h['content-security-policy']).toContain('connect-src \'self\' https://api.github.com');
    expect(h['content-security-policy']).not.toContain('challenges.cloudflare.com');
  });

  test('/admin/ is not in the sitemap', async ({ request }) => {
    const urls = await sitemapUrls(request);
    expect(urls.some((u) => u.includes('/admin'))).toBe(false);
  });
});
