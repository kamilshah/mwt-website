// Trial cases 1, 3, 4, 17 and 18 (docs/TRIAL-SITE-TESTS.md): checks of the whole site that are the same on every device.
import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync } from 'node:fs';
import matter from 'gray-matter';
import legacy from '../fixtures/legacy-urls.json' with { type: 'json' };
import { expect, test } from './trial-site.mjs';

test.skip(({ isMobile }) => isMobile, 'checked once, on desktop');

const guides = readdirSync('content/pages')
  .filter((f) => f.endsWith('.md'))
  .map((f) => ({ path: `/${f.replace(/\.md$/, '')}/`, ...matter(readFileSync(`content/pages/${f}`, 'utf8')) }));

const plain = (text) => text.replace(/\s+/g, ' ').trim();
/** A guide's Markdown as the lines of text a reader sees. */
const readable = (markdown) =>
  markdown
    .split('\n')
    .map((line) => plain(line.replace(/^\s*(?:#+|>|[-*+]|\d+\.)\s+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|\*|\\/g, '')))
    .filter((line) => line && line !== '>');

test('case 3: each published guide shows the approved text in full, and an unpublished one is not shown', async ({ page, pages, read }) => {
  for (const guide of guides) {
    if (guide.data.published !== true) {
      expect(pages, `${guide.path} is waiting for approval`).not.toContain(guide.path);
      expect((await read(guide.path)).path, `${guide.path} is waiting for approval`).not.toBe(guide.path);
      continue;
    }
    await page.goto(guide.path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(guide.data.title);
    const shown = plain(await page.locator('main').evaluate((el) => el.textContent));
    const missing = readable(guide.content).filter((line) => !shown.includes(line));
    expect(missing, `${guide.path}: text missing or changed`).toEqual([]);
  }
});

test('cases 1 and 4: every link, picture and video on every page works', async ({ page, pages, read }) => {
  test.setTimeout(300_000);
  const targets = new Map(); // address -> the first page that uses it
  for (const path of pages) {
    await page.goto(path);
    const found = await page.evaluate(() => [
      ...[...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
      ...[...document.querySelectorAll('img[src], source[src], video[poster], track[src]')].map((e) => e.getAttribute('src') || e.getAttribute('poster')),
    ]);
    for (const t of found) {
      const clean = t?.startsWith('/') && !t.startsWith('//') ? t.split('#')[0] : '';
      if (clean && !targets.has(clean)) targets.set(clean, path);
    }
  }
  expect(targets.size).toBeGreaterThan(20);
  const broken = [];
  for (const [target, from] of targets) {
    const { status } = await read(target);
    if (status >= 400) broken.push(`${target} (${status}), used on ${from}`);
  }
  expect(broken).toEqual([]);
});

test('case 17: old addresses reach the right page', async ({ read }) => {
  const wrong = [];
  for (const [from, expected] of Object.entries(legacy.urls)) {
    const { status, path } = await read(from);
    if (status !== 200 || path.split('?')[0] !== expected) wrong.push(`${from}: ${status} at ${path}, expected ${expected}`);
  }
  expect(wrong).toEqual([]);
});

test('case 18: no serious accessibility problem, and nothing wider than the screen at 200% zoom', async ({ page, pages }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 640, height: 512 }); // a 1280 by 1024 screen at 200%
  const problems = [];
  for (const path of pages) {
    await page.goto(path);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    for (const v of violations) if (v.impact === 'serious' || v.impact === 'critical') problems.push(`${path}: ${v.id}, ${v.help}`);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (extra > 0) problems.push(`${path}: ${extra}px too wide`);
  }
  expect(problems).toEqual([]);
});
