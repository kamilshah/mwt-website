// Content and route parity audit (T-075, #113): scripts/route-audit.mjs. A small synthetic built site covers each
// kind of finding and each classification; the real specs/01 and specs/02 tables must still parse.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { audit, findingCount, formatReport, parseInventory, parseRedirects, readBuild, tableAfter } from '../../scripts/route-audit.mjs';

const SITE = 'https://example.org';
const PAGE_TEXT = 'Synthetic page body that must never reach the report';
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Writes a built site: { route: { canonical?, noindex? } } plus a sitemap listing `sitemap`. */
function site(pages, sitemap) {
  const dir = mkdtempSync(path.join(tmpdir(), 'route-audit-'));
  dirs.push(dir);
  for (const [route, p] of Object.entries(pages)) {
    mkdirSync(path.join(dir, route), { recursive: true });
    const canonical = p.canonical === null ? '' : `<link rel="canonical" href="${p.canonical ?? `${SITE}${route}`}"/>`;
    const robots = p.noindex ? '<meta name="robots" content="noindex"/>' : '';
    writeFileSync(path.join(dir, route, 'index.html'), `<html><head>${canonical}${robots}</head><body>${PAGE_TEXT}</body></html>`);
  }
  mkdirSync(path.join(dir, '_next', 'static'), { recursive: true });
  writeFileSync(path.join(dir, '_next', 'static', 'index.html'), 'framework asset, not a page');
  writeFileSync(path.join(dir, 'sitemap.xml'), `<urlset>${sitemap.map((r) => `<url><loc>${SITE}${r}</loc></url>`).join('')}</urlset>`);
  writeFileSync(path.join(dir, 'robots.txt'), 'User-agent: *');
  return dir;
}

const SPEC01 = `## 3. Information Architecture
### Routes as built
| Route | Source | Notes |
|---|---|---|
| \`/\` | app/page.tsx | Home |
| \`/about-us/\` | app/about-us/page.tsx | About |
| \`/donate/basket/\` | app/donate/basket/page.tsx | Basket; \`noindex\`, not in the sitemap |
| \`/product/<slug>/\` | app/product/[slug]/page.tsx | One page per fund |
| \`/<slug>/\` | app/[slug]/page.tsx | Editor pages |
| \`/sitemap.xml\`, \`/robots.txt\` | app/sitemap.ts | |

Planned routes, not built: \`/donate/thank-you/\`.
`;

const SPEC02 = `## 2. URL disposition map
| Old URL | Action (keep / redirect 308 / drop) | New route | Content status | Reviewer |
|---|---|---|---|---|
| \`/donate-2\` | redirect 308 (legacy duplicate) | \`/donate\` | | |
| \`/no-rule\` | redirect 308 | \`/\` | | |
| \`/old-gone\` | drop | — | | |
| \`/?p=NNN\` (≈30 URLs) | triage each | per URL | | |
| \`/bank-transfer\` | keep | \`/bank-transfer\` (app page) | | |
| \`/zakat\`, \`/kaffarah\` | keep | same URL (content pages) | | |
| \`/guide\` | keep (draft) | same URL once published | | |
`;

const FUNDS = [{ slug: 'alpha' }, { slug: 'beta' }];
const PAGES = [
  { slug: 'zakat', published: true },
  { slug: 'kaffarah', published: false },
  { slug: 'guide', published: false },
];
const REDIRECTS = parseRedirects(`# comment
/donate-2      /donate/            308
/donate-2/     /donate/            308
/kaffarah/     /product/alpha/     302
`);

/** A site that matches the inventory exactly. */
const CLEAN = {
  '/': {},
  '/about-us/': {},
  '/bank-transfer/': {},
  '/zakat/': {},
  '/product/alpha/': {},
  '/product/beta/': {},
  '/donate/basket/': { noindex: true },
  '/404/': { canonical: null },
};
const CLEAN_SITEMAP = ['/', '/about-us/', '/bank-transfer/', '/zakat/', '/product/alpha/', '/product/beta/'];

function run(pages, sitemap, contentPages = PAGES) {
  return audit({ inventory: parseInventory(SPEC01, SPEC02), funds: FUNDS, pages: contentPages, redirects: REDIRECTS, build: readBuild(site(pages, sitemap), SITE), siteUrl: SITE });
}

describe('route parity audit (T-075)', () => {
  it('reads the real specs/01 §3 and specs/02 §2 tables', () => {
    const inv = parseInventory(readFileSync('specs/01-site-architecture.md', 'utf8'), readFileSync('specs/02-content-migration.md', 'utf8'));
    for (const route of ['/', '/about-us/', '/donate/', '/donate/basket/', '/admin/', '/privacy-policy/', '/100-donation-policy/', '/bank-transfer/']) {
      assert.ok(inv.expected.has(route), route);
    }
    assert.ok(inv.noindex.has('/donate/basket/') && inv.noindex.has('/admin/'), 'noindex notes are read');
    assert.deepEqual(inv.files, ['/sitemap.xml', '/robots.txt']);
    assert.ok(inv.patterns.includes('/product/<slug>/') && inv.patterns.includes('/<slug>/'));
    const kinds = new Set(inv.legacy.map((l) => l.kind));
    // Drafts come and go as pages are published (#113: Ahlul Bayt), so only these kinds must stay present;
    // draft handling is covered on the synthetic site below.
    for (const k of ['redirect', 'keep', 'triage']) assert.ok(kinds.has(k), k);
    assert.ok(!kinds.has('unknown'), 'every specs/02 action is understood');
  });

  it('finds nothing on a site that matches the inventory, and classifies the rest', () => {
    const r = run(CLEAN, CLEAN_SITEMAP);
    assert.equal(findingCount(r), 1, JSON.stringify(r.differences)); // only the specs/02 redirect with no rule
    assert.deepEqual(r.differences, [{ route: '/no-rule/', note: 'the inventory says redirect, but public/_redirects has no rule for it' }]);
    assert.deepEqual(r.funds, { catalogue: 2, built: 2, notBuilt: [], notInSitemap: [], extra: [] });
    assert.deepEqual(r.classified.retired, [{ from: '/old-gone/' }]);
    assert.deepEqual(r.classified.triage, [{ from: '/?p=NNN' }]);
    assert.deepEqual(r.classified.draft, [{ route: '/guide/', redirect: null }, { route: '/kaffarah/', redirect: '/product/alpha/' }]);
    assert.deepEqual(r.classified.noindex, [{ route: '/donate/basket/' }]);
    assert.deepEqual(r.robots, { notNoindex: [], unexpectedNoindex: [] });
    assert.deepEqual(r.classified.system, [{ route: '/404/' }]);
    assert.deepEqual(r.missing, [], 'a draft page is not missing');
  });

  it('reports missing and unexpected routes, including a fund page that was not built', () => {
    const rest = Object.fromEntries(Object.entries(CLEAN).filter(([route]) => route !== '/about-us/' && route !== '/product/beta/'));
    const r = run({ ...rest, '/surprise/': {}, '/product/gamma/': {} }, [...CLEAN_SITEMAP, '/surprise/', '/product/gamma/']);
    assert.deepEqual(r.missing, [
      { route: '/about-us/', source: 'specs/01 §3' },
      { route: '/product/beta/', source: 'content/funds.json' },
    ]);
    assert.deepEqual(r.unexpected, [{ route: '/product/gamma/' }, { route: '/surprise/' }]);
    assert.deepEqual(r.funds.notBuilt, ['/product/beta/']);
    assert.deepEqual(r.funds.extra, ['/product/gamma/']);
    assert.deepEqual(r.sitemap.noPage, [{ route: '/about-us/' }, { route: '/product/beta/' }]);
  });

  it('reports duplicate, foreign and absent canonical URLs', () => {
    const r = run({ ...CLEAN, '/about-us/': { canonical: `${SITE}/` }, '/zakat/': { canonical: null } }, CLEAN_SITEMAP);
    assert.deepEqual(r.canonical.duplicate, [{ canonical: `${SITE}/`, routes: ['/', '/about-us/'] }]);
    assert.deepEqual(r.canonical.elsewhere, [{ route: '/about-us/', canonical: `${SITE}/` }]);
    assert.deepEqual(r.canonical.absent, [{ route: '/zakat/' }]);
  });

  it('reports sitemap gaps: an indexable page left out, and a noindex page listed', () => {
    const r = run(CLEAN, [...CLEAN_SITEMAP.filter((p) => p !== '/product/beta/'), '/donate/basket/']);
    assert.deepEqual(r.sitemap.absent, [{ route: '/product/beta/' }]);
    assert.deepEqual(r.funds.notInSitemap, ['/product/beta/']);
    assert.deepEqual(r.sitemap.noindexListed, [{ route: '/donate/basket/' }]);
  });

  it('reports a draft page that was built anyway, and a redirect over a built page', () => {
    const r = run({ ...CLEAN, '/kaffarah/': {}, '/guide/': {} }, [...CLEAN_SITEMAP, '/kaffarah/', '/guide/']);
    const notes = r.differences.filter((d) => /published: false/.test(d.note)).map((d) => d.route);
    assert.deepEqual(notes.sort(), ['/guide/', '/kaffarah/']);
    assert.ok(!r.classified.draft.some((d) => d.route === '/guide/' || d.route === '/kaffarah/'), 'a built draft is not accounted for');
    assert.deepEqual(r.conflicts, [{ route: '/kaffarah/', to: '/product/alpha/', status: 302 }]);
  });

  it('reports a page the inventory still calls a draft but that is published', () => {
    const published = PAGES.map((p) => (p.slug === 'guide' ? { ...p, published: true } : p));
    const r = run({ ...CLEAN, '/guide/': {} }, [...CLEAN_SITEMAP, '/guide/'], published);
    assert.deepEqual(
      r.differences.filter((d) => d.route === '/guide/'),
      [{ route: '/guide/', note: 'the inventory says draft, but the page is published' }],
    );
    assert.deepEqual(r.unexpected, [], 'a published editor page is expected');
  });

  it('reports a page specs/01 keeps out of search that was built indexable, even if the sitemap lists it', () => {
    const r = run({ ...CLEAN, '/donate/basket/': {} }, [...CLEAN_SITEMAP, '/donate/basket/']);
    assert.deepEqual(r.robots.notNoindex, [{ route: '/donate/basket/' }]);
    assert.deepEqual(r.classified.noindex, []);
    assert.ok(findingCount(r) >= 1);
    assert.match(formatReport(r), /Should be kept out of search \(specs\/01 §3\), but is indexable: 1\n {2}- \/donate\/basket\//);
  });

  it('reports a page kept out of search that specs/01 does not mention, whether or not it is in the inventory', () => {
    const r = run({ ...CLEAN, '/secret/': { noindex: true }, '/about-us/': { noindex: true } }, CLEAN_SITEMAP);
    assert.deepEqual(r.robots.unexpectedNoindex, [{ route: '/about-us/' }, { route: '/secret/' }]);
    assert.deepEqual(r.unexpected, [{ route: '/secret/' }]);
    assert.ok(!r.classified.noindex.some((n) => n.route === '/secret/' || n.route === '/about-us/'), 'not accounted for');
    assert.deepEqual(r.sitemap.noindexListed, [{ route: '/about-us/' }]);
  });

  it('prints paths and classifications only, never page text', () => {
    const text = formatReport(run({ ...CLEAN, '/surprise/': {} }, CLEAN_SITEMAP));
    assert.match(text, /Unexpected \(built, not in the inventory\): 1/);
    assert.match(text, /docs\/ROUTE-AUDIT\.md/);
    assert.ok(!text.includes(PAGE_TEXT));
  });

  it('is report-only: the command exits 0 with findings and without a build', () => {
    const dir = site({ '/surprise/': {} }, []);
    const out = execFileSync('node', ['scripts/route-audit.mjs', dir], { encoding: 'utf8' });
    assert.match(out, /finding\(s\)/);
    const json = JSON.parse(execFileSync('node', ['scripts/route-audit.mjs', '--json', dir], { encoding: 'utf8' }));
    assert.ok(json.findings > 0);
    assert.match(execFileSync('node', ['scripts/route-audit.mjs', path.join(dir, 'nothing-here')], { encoding: 'utf8' }), /Run npm run build first/);
  });

  it('fails loudly if a spec heading it relies on is renamed', () => {
    assert.throws(() => tableAfter('## Something else\n| a |\n|---|\n| b |\n', 'Routes as built'), /heading not found/);
  });
});
