// T-073 (#111): the launch content-readiness report. Synthetic fixtures only.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ALLOW_LIST, applyAllowList, contentReadiness, formatReport, ROLES } from '../../scripts/content-readiness.mjs';

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'readiness-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}

const FUNDS = {
  funds: [
    { name: 'Alpha Fund', slug: 'alpha', code: null, zakatEligible: null, amountRule: null, availability: 'seasonal', summary: 'S' },
    { name: 'Beta Fund', slug: 'beta', code: null, zakatEligible: true, amountRule: 'Any amount', availability: 'ongoing', summary: null },
  ],
};
const PAGE = `export default function P() {
  return (
    <div>
      <h2>Who we share it with</h2>
      <p>Secret paragraph text that must not be printed (<Tbd>provider to be confirmed</Tbd>).</p>
      {/* a [TBD] in a JSX comment line */}
      // [TBD] a code comment is not shown to visitors
    </div>
  );
}
`;

describe('content-readiness report (T-073)', () => {
  it('reports fund data a visitor sees as "[To be confirmed]", per route, with the Treasurer as approver', () => {
    const root = fixture({ 'content/funds.json': JSON.stringify(FUNDS) });
    const { routes } = contentReadiness(root);
    const items = Object.fromEntries(routes.map((r) => [r.route, r.items.map((i) => i.item)]));
    assert.deepEqual(items['/product/alpha/'], ['Alpha Fund: amount', 'Alpha Fund: seasonal dates', 'Alpha Fund: Zakat eligibility']);
    assert.deepEqual(items['/donate/'], ['Alpha Fund: amount', 'Beta Fund: summary']);
    assert.deepEqual(items['/product/beta/'], ['Beta Fund: summary']);
    const zakat = routes.find((r) => r.route === '/product/alpha/').items.find((i) => i.item.endsWith('Zakat eligibility'));
    assert.equal(zakat.role, ROLES.zakat);
  });

  it('does not report a missing summary that the fund’s Markdown supplies', () => {
    const root = fixture({ 'content/funds.json': JSON.stringify(FUNDS), 'content/funds/beta.md': '---\nsummary: Provided by the editor\n---\n' });
    const routes = contentReadiness(root).routes.map((r) => r.route);
    assert.ok(!routes.includes('/product/beta/'));
  });

  it('reports page markers by route with the section heading only, never the surrounding text, and skips code comments', () => {
    const root = fixture({ 'content/funds.json': '{"funds":[]}', 'app/privacy-policy/page.tsx': PAGE });
    const report = contentReadiness(root);
    assert.deepEqual(report.routes, [
      { route: '/privacy-policy/', items: [{ source: 'app/privacy-policy/page.tsx:5', item: '"provider to be confirmed" (section: Who we share it with)', role: ROLES.privacy }] },
    ]);
    assert.doesNotMatch(formatReport(report), /Secret paragraph/);
  });

  it('reports literal markers in editor content and videos without a transcript', () => {
    const root = fixture({
      'content/funds.json': '{"funds":[]}',
      'content/pages/about.md': '---\ntitle: About\n---\nFounded in [TBD – CEO].\n',
      'content/videos.json': JSON.stringify({ videos: [{ id: 'v1', fund: 'alpha', onHome: true, transcript: [] }] }),
    });
    const routes = Object.fromEntries(contentReadiness(root).routes.map((r) => [r.route, r.items]));
    assert.equal(routes['/about/'][0].item, '"TBD – CEO"');
    assert.equal(routes['/'][0].role, ROLES.undefined);
    assert.equal(routes['/product/alpha/'][0].source, 'content/videos.json (v1.transcript)');
  });

  it('reports markers typed into fund fields, site metadata and video data, not only missing values', () => {
    const root = fixture({
      'content/funds.json': JSON.stringify({
        _source: 'Notes like this [TBD] are never shown and never reported.',
        funds: [{ name: 'Gamma Fund', slug: 'gamma', code: null, zakatEligible: true, amountRule: '[TBD]', availability: 'ongoing', summary: 'Help [To be confirmed] families.' }],
      }),
      'content/charity.json': JSON.stringify({ _note: '[TBD] internal', tagline: '[TBD – CEO]', seo: { defaultDescription: 'We help people [coming soon].' } }),
      'content/videos.json': JSON.stringify({ videos: [{ id: 'v2', fund: 'gamma', onHome: false, caption: 'Our work in [TBD]', transcript: [{ start: 0, text: 'x' }] }] }),
      'content/pages/news.md': '---\ntitle: News\n---\nUpdates [coming soon].\n',
    });
    const routes = Object.fromEntries(contentReadiness(root).routes.map((r) => [r.route, r.items]));
    const gamma = routes['/product/gamma/'].map((i) => i.item);
    assert.deepEqual(gamma, ['Gamma Fund: amountRule says "TBD"', 'Gamma Fund: summary says "To be confirmed"', 'Video caption says "TBD"']);
    assert.deepEqual(routes['/donate/'].map((i) => i.item), ['Gamma Fund: amountRule says "TBD"', 'Gamma Fund: summary says "To be confirmed"']);
    assert.deepEqual(routes['every page (site settings and metadata)'].map((i) => i.source), ['content/charity.json (seo.defaultDescription)', 'content/charity.json (tagline)']);
    assert.equal(routes['/news/'][0].item, '"coming soon"');
    assert.doesNotMatch(JSON.stringify(routes), /never shown|internal/);
  });

  it('allow-lists only an exact file, marker and count: one more marker in that file is reported', () => {
    const marker = (n) => Array.from({ length: n }, (_, i) => ({ file: 'components/donation/FundCard.tsx', line: i + 1, marker: 'To be confirmed' }));
    const entry = ALLOW_LIST.find((e) => e.file === 'components/donation/FundCard.tsx');
    assert.equal(applyAllowList(marker(entry.count)).kept.length, 0);
    const extra = applyAllowList(marker(entry.count + 1));
    assert.equal(extra.kept.length, entry.count + 1);
    assert.match(extra.allowListProblems.join(), /expects 2 .* found 3/);
    // An entry cannot hide a marker in another file or with other text.
    assert.equal(applyAllowList([{ file: 'app/about-us/page.tsx', line: 1, marker: 'To be confirmed' }]).kept.length, 1);
  });

  it('gives every allow-list entry a reason, and every entry still matches this repository', () => {
    for (const e of ALLOW_LIST) assert.ok(e.reason && e.reason.length > 20, e.file);
    assert.deepEqual(contentReadiness().allowListProblems, []);
  });

  it('is advisory: exits 0 even when items are outstanding', () => {
    const out = execFileSync(process.execPath, ['scripts/content-readiness.mjs'], { encoding: 'utf8' });
    assert.match(out, /Content readiness \(advisory, T-073\)/);
  });
});
