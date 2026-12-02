// Whole-site sweep (desktop): every page in the sitemap passes axe (WCAG 2.2 A/AA, serious or critical issues
// fail), and every internal link, image and video on those pages answers without an error. Key pages are also
// checked on mobile in a11y.spec.mjs.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { sitemapUrls, toLocalPath } from './helpers.mjs';

test.skip(({ isMobile }) => isMobile, 'checked once, on desktop');

test('every sitemap page has no serious accessibility issues', async ({ page, request }) => {
  test.setTimeout(180_000);
  const problems = [];
  for (const url of await sitemapUrls(request)) {
    const path = toLocalPath(url);
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    for (const v of results.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) {
      problems.push(`${path}: ${v.id} (${v.impact}) ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 2).join(', ')}`);
    }
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

test('every internal link, image and video on every page works', async ({ page, request }) => {
  test.setTimeout(180_000);
  const targets = new Map(); // target -> first page that uses it
  for (const url of await sitemapUrls(request)) {
    const path = toLocalPath(url);
    await page.goto(path);
    const found = await page.evaluate(() => [
      ...[...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
      ...[...document.querySelectorAll('img[src], source[src], video[poster], track[src]')].map(
        (e) => e.getAttribute('src') || e.getAttribute('poster'),
      ),
    ]);
    for (const t of found) {
      if (!t || !t.startsWith('/') || t.startsWith('//')) continue;
      const clean = t.split('#')[0];
      if (clean && !targets.has(clean)) targets.set(clean, path);
    }
  }
  const broken = [];
  for (const [target, from] of targets) {
    const res = await request.get(target, { maxRedirects: 5 });
    if (res.status() >= 400) broken.push(`${target} (${res.status()}), linked from ${from}`);
  }
  expect(targets.size).toBeGreaterThan(20);
  expect(broken, broken.join('\n')).toEqual([]);
});
