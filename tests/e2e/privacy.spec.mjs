// Zero UK postcodes, numbered street addresses or non-approved email addresses in rendered output.
import { expect, test } from '@playwright/test';
import { scanLine } from '../../scripts/lib/privacy-patterns.mjs';
import { sitemapUrls, toLocalPath } from './helpers.mjs';

test.describe('privacy in rendered output', () => {
  test('no page shows a postcode, street address, phone label or extra email', async ({ page, request }) => {
    for (const path of ['/robots.txt', '/sitemap.xml']) {
      const body = await (await request.get(path)).text();
      expect(body.split('\n').flatMap((line) => scanLine(line)), path).toEqual([]);
    }
    for (const path of (await sitemapUrls(request)).map(toLocalPath)) {
      await page.goto(path);
      const html = await page.content();
      const text = await page.locator('body').innerText();
      for (const [kind, content] of [
        ['html', html],
        ['text', text],
      ]) {
        const findings = content.split('\n').flatMap((line) => scanLine(line));
        expect(findings, `${path} (${kind})`).toEqual([]);
      }
      expect(text, path).not.toMatch(/\b(phone|telephone|mobile)\s*:/i);
    }
  });
});
