// T-020: page-weight measurement and the per-PR quality report.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { assetRefs, measure } from '../../scripts/page-weight.mjs';
import { MARKER, buildReport, lighthouseRows } from '../../scripts/quality-report.mjs';

describe('page weight', () => {
  it('finds same-site scripts and stylesheets only', () => {
    const html = '<link rel="stylesheet" href="/_next/a.css"><script src="/_next/b.js"></script><script src="https://cdn.example/x.js"></script>';
    assert.deepEqual(assetRefs(html).sort(), ['/_next/a.css', '/_next/b.js']);
  });

  it('totals HTML, CSS and JS per page, and skips missing pages', () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'weight-'));
    mkdirSync(path.join(dist, '_next'));
    writeFileSync(path.join(dist, 'index.html'), '<link href="/_next/a.css"><script src="/_next/b.js"></script>');
    writeFileSync(path.join(dist, '_next', 'a.css'), 'body{}'.repeat(50));
    writeFileSync(path.join(dist, '_next', 'b.js'), 'x();'.repeat(100));
    const w = measure(dist, ['/', '/missing/']);
    assert.equal(w['/missing/'], null);
    assert.equal(w['/'].css.raw, 300);
    assert.equal(w['/'].js.raw, 400);
    assert.equal(w['/'].totalGzip, w['/'].html.gzip + w['/'].css.gzip + w['/'].js.gzip);
  });
});

describe('quality report', () => {
  const manifest = [
    { url: 'http://localhost:1/donate/', isRepresentativeRun: true, jsonPath: 'a', summary: { performance: 0.85, accessibility: 1, 'best-practices': 0.96, seo: 1 } },
    { url: 'http://localhost:1/donate/', isRepresentativeRun: false, jsonPath: 'b', summary: { performance: 0.5, accessibility: 1, 'best-practices': 1, seo: 1 } },
  ];
  const read = () => ({ audits: { 'largest-contentful-paint': { numericValue: 3100 } } });
  const weight = (total) => ({ html: { gzip: 1000 }, css: { gzip: 1000 }, js: { gzip: total - 2000 }, totalGzip: total });

  it('uses the representative run and flags budget misses', () => {
    const rows = lighthouseRows(manifest, read);
    assert.deepEqual(rows, [{ path: '/donate/', performance: 85, accessibility: 100, bestPractices: 96, seo: 100, lcp: 3100 }]);
    const md = buildReport({ lighthouse: rows, weights: { '/donate/': weight(50_000) }, lhciFailed: true });
    assert.ok(md.startsWith(MARKER));
    assert.match(md, /\| `\/donate\/` \| 85 ❌ \|/);
    assert.match(md, /3\.10 s ❌/);
    assert.match(md, /A Lighthouse budget failed/);
  });

  it('shows the change in page weight against the base branch', () => {
    const md = buildReport({
      lighthouse: [],
      weights: { '/': weight(60_000), '/new/': weight(10_000) },
      baseWeights: { '/': weight(50_000) },
    });
    assert.match(md, /\| `\/` \| 58\.6 KB \| \+9\.8 KB \|/);
    assert.match(md, /\| `\/new\/` \| 9\.8 KB \| new \|/);
    assert.match(md, /All Lighthouse budgets met/);
  });
});
