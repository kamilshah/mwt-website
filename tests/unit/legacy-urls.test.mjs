// Launch gate (specs/11 §5.1): every WordPress address in tests/fixtures/legacy-urls.json ends on a real page,
// either at the same path or through a rule in public/_redirects. The E2E test (tests/e2e/legacy-urls.spec.mjs)
// checks the same list against the built site.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import data from '../../content/funds.json' with { type: 'json' };
import inventory from '../fixtures/legacy-urls.json' with { type: 'json' };

const rules = readFileSync('public/_redirects', 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [from, to, status] = l.split(/\s+/);
    return { from, to, status: Number(status) };
  });

const funds = new Set(data.funds.map((f) => f.slug));

/** Same matching as Cloudflare Pages and scripts/serve-local-preview.mjs: exact path, or a "/*" splat. */
function redirectFor(path) {
  return rules.find((r) => (r.from.endsWith('/*') ? path.startsWith(r.from.slice(0, -1)) : r.from === path));
}

function published(slug) {
  const file = `content/pages/${slug}.md`;
  return existsSync(file) && /^published:\s*true\s*$/m.test(readFileSync(file, 'utf8'));
}

/** A built page: the home page, an app route, a published content page or a fund page. */
function pageExists(path) {
  if (path === '/') return true;
  const fund = path.match(/^\/product\/([a-z0-9-]+)\/$/);
  if (fund) return funds.has(fund[1]);
  const slug = path.match(/^\/([a-z0-9-]+)\/$/);
  if (slug && published(slug[1])) return true;
  return existsSync(`app${path}page.tsx`);
}

/** Where an old address ends up: through a redirect if one matches, otherwise its own page. */
export function resolve(path) {
  const rule = redirectFor(path);
  if (rule) return { to: rule.to, via: 'redirect', status: rule.status };
  const own = path.endsWith('/') ? path : `${path}/`;
  return { to: own, via: 'page' };
}

describe('legacy WordPress addresses (launch gate)', () => {
  const entries = Object.entries(inventory.urls);

  it('records where the inventory came from and when', () => {
    assert.match(inventory.taken, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(inventory.sources.length > 0);
    assert.ok(entries.length >= 37, 'every address in the WordPress sitemap');
  });

  it('sends every old address to the expected page, which exists', () => {
    for (const [from, expected] of entries) {
      const { to } = resolve(from);
      assert.equal(to, expected, `${from} should end on ${expected}`);
      assert.ok(pageExists(to), `${from} ends on ${to}, which is not a page of the new site`);
      // The trailing-slash form behaves the same way.
      assert.equal(resolve(`${from.replace(/\/$/, '')}/`).to, expected, `${from}/`);
    }
  });

  it('uses permanent redirects, except the documented temporary Kaffarah one (guide hidden until a scholar checks it)', () => {
    for (const [from] of entries) {
      const r = resolve(from);
      if (r.via === 'redirect' && r.status !== 308) assert.equal(from, '/kaffarah', `${from} uses ${r.status}`);
    }
  });
});
