import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import data from '../../content/funds.json' with { type: 'json' };

const rules = readFileSync('public/_redirects', 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [from, to, status, ...rest] = l.split(/\s+/);
    return { from, to, status: Number(status), rest };
  });

const slugs = new Set(data.funds.map((f) => f.slug));

/** A destination exists if it is a built route: an app/<path>/page.tsx or a fund page. */
function routeExists(to) {
  if (to === '/') return true;
  const fund = to.match(/^\/product\/([a-z0-9-]+)\/$/);
  if (fund) return slugs.has(fund[1]);
  return existsSync(`app${to}page.tsx`);
}

describe('legacy WordPress redirects (public/_redirects)', () => {
  it('has well-formed rules with 301/302/308 status codes', () => {
    assert.ok(rules.length > 0);
    for (const r of rules) {
      assert.match(r.from, /^\//, `source must be a path: ${r.from}`);
      assert.match(r.to, /^\/.*\/$|^\/$/, `destination must be a site path ending in /: ${r.to}`);
      assert.ok([301, 302, 308].includes(r.status), `bad status for ${r.from}`);
      assert.deepEqual(r.rest, []);
    }
  });

  it('covers the legacy duplicates, removed Qurbani items and renamed slugs', () => {
    const map = Object.fromEntries(rules.map((r) => [r.from, r]));
    for (const [from, to] of [
      ['/donate-2', '/donate/'],
      ['/privacy-policy-2', '/privacy-policy/'],
      ['/contact-us/privacy-policy', '/privacy-policy/'],
      ['/product/1-part-cow', '/donate/'],
      ['/product/goat-sheep', '/donate/'],
      ['/product/ramadan-2026', '/product/ramadan-2027/'],
      ['/product/fidya-6-day', '/product/fidya/'],
      ['/product/kaffarah-6-day', '/product/kaffarah/'],
      ['/product-category/projects', '/our-projects/'],
      ['/product-category/donation', '/donate/'],
    ]) {
      assert.equal(map[from]?.to, to, from);
      assert.equal(map[from]?.status, 308, from);
      assert.equal(map[`${from}/`]?.to, to, `${from}/`);
    }
  });

  it('only points at routes that exist, never at another redirect', () => {
    const sources = new Set(rules.map((r) => r.from));
    for (const r of rules) {
      assert.ok(routeExists(r.to), `destination does not exist: ${r.to}`);
      assert.ok(!sources.has(r.to), `redirect chain: ${r.from} -> ${r.to}`);
    }
  });

  it('no longer redirects the guide pages that are now published', () => {
    for (const slug of ['zakat', 'sadaqah', 'fidiyah', 'lillah', 'ahlul-bayth-fund']) {
      assert.ok(!rules.some((r) => r.from === `/${slug}` || r.from === `/${slug}/`), slug);
      assert.ok(existsSync(`content/pages/${slug}.md`), slug);
    }
  });

  it('covers every legacy fund slug recorded in the catalogue', () => {
    for (const f of data.funds) {
      for (const legacy of f.legacySlugs ?? []) {
        const rule = rules.find((r) => r.from === `/product/${legacy}`);
        assert.equal(rule?.to, `/product/${f.slug}/`);
      }
    }
  });

  it('sends the hidden Kaffarah guide to its fund page, temporarily, while a scholar checks it (CEO, 2026-12-02)', () => {
    const rule = rules.find((r) => r.from === '/kaffarah/');
    assert.equal(rule?.to, '/product/kaffarah/');
    assert.equal(rule?.status, 302);
    assert.match(readFileSync('content/pages/kaffarah.md', 'utf8'), /^published: false$/m);
  });
});
