// T-021: automated accessibility checks (axe-core) on key pages, desktop and mobile. Serious or
// critical WCAG 2.x A/AA issues fail the run (specs/10 §5, constitution §4: WCAG 2.2 AA).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { SITE, startJourney } from './donation-journey.mjs';

const PAGES = [
  '/',
  '/about-us/',
  '/our-projects/',
  '/our-projects/past/',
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

test('the basket link in the header has no serious accessibility issues (T-095)', async ({ page }) => {
  await page.goto('/product/general-donation/');
  await page.getByLabel('Amount (£)').fill('20');
  await page.getByRole('button', { name: 'Add to basket' }).click();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Basket (1)' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
  expect(serious).toEqual([]);
});

test('a focused video shows a 3:1 focus ring around its frame, not over the footage (WCAG 1.4.11, 2.4.7)', async ({ page }) => {
  await page.goto('/product/ramadan-2027/');
  let found = false;
  for (let i = 0; i < 100 && !found; i++) {
    await page.keyboard.press('Tab');
    found = await page.evaluate(() => document.activeElement?.tagName === 'VIDEO');
  }
  expect(found, 'the Ramadan page video is reachable by Tab').toBe(true);
  const ring = await page.evaluate(() => {
    const video = document.activeElement;
    const frame = video.closest('.video-testimonial__frame');
    const css = getComputedStyle(frame);
    // The nearest ancestor with a background is what the ring sits on.
    let bgEl = frame.parentElement;
    while (bgEl && getComputedStyle(bgEl).backgroundColor === 'rgba(0, 0, 0, 0)') bgEl = bgEl.parentElement;
    const rgb = (c) => c.match(/\d+/g).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(rgb(css.outlineColor)), lum(rgb(getComputedStyle(bgEl).backgroundColor))].sort((a, b) => b - a);
    // No ancestor clips the ring: each clipping ancestor's box must contain the frame plus the ring (6px).
    const box = frame.getBoundingClientRect();
    let clipped = false;
    for (let el = frame.parentElement; el; el = el.parentElement) {
      if (getComputedStyle(el).overflow === 'visible') continue;
      const r = el.getBoundingClientRect();
      if (r.left > box.left - 6 || r.right < box.right + 6 || r.top > box.top - 6 || r.bottom < box.bottom + 6) clipped = true;
    }
    return { style: css.outlineStyle, width: css.outlineWidth, offset: css.outlineOffset, videoOutline: getComputedStyle(video).outlineStyle, contrast: (hi + 0.05) / (lo + 0.05), clipped };
  });
  expect(ring).toMatchObject({ style: 'solid', width: '3px', offset: '3px', videoOutline: 'none', clipped: false });
  expect(ring.contrast).toBeGreaterThanOrEqual(3);
  // The next Tab goes into the player's built-in controls; the frame keeps its ring.
  await page.keyboard.press('Tab');
  const inControls = await page.evaluate(() => {
    const video = document.activeElement;
    return video?.tagName === 'VIDEO' ? getComputedStyle(video.closest('.video-testimonial__frame')).outlineStyle : 'left the video';
  });
  expect(inControls).toBe('solid');
});

// The basket and checkout page is kept out of the sitemap (noindex), so the site sweep never checks it, and the
// pages above are checked only as first loaded. These check the donation and contact forms in the states donors
// actually see: with a basket, with the Gift Aid declaration open, and showing validation errors.
async function seriousIssues(page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
}

test('the checkout form, with a basket and the Gift Aid declaration open, has no serious accessibility issues', async ({ page }) => {
  await page.goto('/product/sadaqah/');
  await page.getByLabel('Amount (£)').fill('25');
  await page.getByRole('button', { name: 'Add to basket' }).click();
  await page.goto('/donate/basket/');
  await expect(page.getByLabel('Amount for Sadaqah in pounds')).toHaveValue('25.00');
  await page.getByLabel(/Boost my donation by 25% with Gift Aid/).check();
  await expect(page.getByRole('checkbox', { name: /I want to Gift Aid my donation/ })).toBeVisible();
  const issues = await seriousIssues(page);
  expect(issues, issues.join('\n')).toEqual([]);
});

test('the checkout form showing its validation errors has no serious accessibility issues', async ({ page }) => {
  const j = await startJourney(page); // the build with checkout switched on, where the form can be sent
  await j.addFund('/product/sadaqah/', 'Amount (£)', '25');
  await page.goto(`${SITE}/donate/basket/`);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(page.locator('.error-summary')).toBeVisible();
  const issues = await seriousIssues(page);
  expect(issues, issues.join('\n')).toEqual([]);
});

test('the contact form showing its validation errors has no serious accessibility issues', async ({ page }) => {
  await page.goto('/contact-us/');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.error-summary')).toBeVisible();
  const issues = await seriousIssues(page);
  expect(issues, issues.join('\n')).toEqual([]);
});
