import { expect, test } from '@playwright/test';
import { CANONICAL_ORIGIN, sitemapUrls, toLocalPath } from './helpers.mjs';

test.describe('SEO (REQ-SEO-001)', () => {
  test('robots.txt allows crawling and points to the sitemap', async ({ request }) => {
    const text = await (await request.get('/robots.txt')).text();
    expect(text).toContain('User-Agent: *');
    expect(text).toContain('Allow: /');
    expect(text).toContain(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`);
  });

  test('sitemap lists 18 canonical URLs including all 12 funds', async ({ request }) => {
    const urls = await sitemapUrls(request);
    expect(urls).toHaveLength(18);
    expect(urls.filter((u) => u.includes('/product/'))).toHaveLength(12);
    for (const u of urls) expect(u).toMatch(/^https:\/\/mercywelfaretrust\.com\/(.*\/)?$/);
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
