// T-021: automated accessibility checks (axe-core) on key pages, desktop and mobile. Serious or
// critical WCAG 2.x A/AA issues fail the run (specs/10 §5, constitution §4: WCAG 2.2 AA).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = [
  '/',
  '/about-us/',
  '/our-projects/',
  '/donate/',
  '/product/fidya/',
  '/product/zakat/',
  '/zakat/',
  '/bank-transfer/',
  '/gift-aid-form/',
  '/contact-us/',
  '/privacy-policy/',
  '/100-donation-policy/',
];

for (const path of PAGES) {
  test(`${path} has no serious accessibility issues`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
}

test('the open Projects menu has no serious accessibility issues', async ({ page, isMobile }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (isMobile) await nav.getByRole('button', { name: 'Menu' }).click();
  await nav.getByRole('button', { name: 'Projects' }).click();
  const results = await new AxeBuilder({ page }).include('header').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
  expect(serious).toEqual([]);
});
