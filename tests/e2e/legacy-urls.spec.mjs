// Launch gate (specs/11 §5.1): every WordPress address in the inventory ends on a real page of the built site.
// The local preview server applies public/_redirects the same way as Cloudflare Pages.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const inventory = JSON.parse(readFileSync(new URL('../fixtures/legacy-urls.json', import.meta.url), 'utf8'));

test.describe('legacy WordPress addresses (launch gate)', () => {
  test.skip(({ isMobile }) => isMobile, 'Addresses are the same on every device: checked once, on desktop.');

  for (const [from, expected] of Object.entries(inventory.urls)) {
    test(`${from} ends on ${expected}`, async ({ request, baseURL }) => {
      const res = await request.get(from);
      expect(res.status(), `${from} must not be a missing page`).toBe(200);
      expect(new URL(res.url(), baseURL).pathname).toBe(expected);
    });
  }
});
