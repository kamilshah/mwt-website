// T-020: page-weight measurement, the per-PR quality report and the Lighthouse CI budget config.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { assetRefs, measure } from '../../scripts/page-weight.mjs';
import { BUDGET, MARKER, buildReport, lighthouseRows, median } from '../../scripts/quality-report.mjs';

const require = createRequire(import.meta.url);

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

  it('reports the median of the runs and flags budget misses', () => {
    const rows = lighthouseRows(manifest, read);
    assert.deepEqual(rows, [{ path: '/donate/', runs: 2, performance: 68, accessibility: 100, bestPractices: 96, seo: 100, lcp: 3100 }]);
    const md = buildReport({ lighthouse: rows, weights: { '/donate/': weight(50_000) }, lhciFailed: true });
    assert.ok(md.startsWith(MARKER));
    assert.match(md, /\| `\/donate\/` \| 68 ❌ \|/);
    assert.match(md, /median of 2 runs per page/);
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

describe('quality report medians (Lighthouse noise)', () => {
  it('computes the median as Lighthouse CI does', () => {
    assert.equal(median([2920, 760, 800]), 800);
    assert.equal(median([1, 4, 2, 3]), 2.5);
    assert.equal(median([null, 700]), 700);
    assert.equal(median([]), null);
  });

  it('shows the median LCP, so one slow run does not show as a miss', () => {
    const lcps = { a: 760, b: 2920, c: 800 };
    const run = (jsonPath, rep, performance) => ({
      url: 'http://localhost/',
      isRepresentativeRun: rep,
      jsonPath,
      summary: { performance, accessibility: 1, 'best-practices': 1, seo: 1 },
    });
    const manifest = [run('a', false, 1), run('b', true, 0.88), run('c', false, 0.99)];
    const [row] = lighthouseRows(manifest, (p) => ({ audits: { 'largest-contentful-paint': { numericValue: lcps[p] } } }));
    assert.equal(row.lcp, 800);
    assert.equal(row.performance, 99);
    const md = buildReport({ lighthouse: [row], weights: {} });
    assert.match(md, /0\.80 s ✅/);
    assert.match(md, /median of 3 runs per page/);
  });
});

describe('Lighthouse CI config (lighthouserc.cjs)', () => {
  const config = require('../../lighthouserc.cjs').ci;
  const { assertions } = config.assert;

  it('keeps the constitution §4 budgets as errors', () => {
    const constitution = readFileSync(new URL('../../specs/constitution.md', import.meta.url), 'utf8');
    assert.match(constitution, /Lighthouse mobile ≥ `\[90\]`; LCP ≤ `\[2\.5s\]`/);
    assert.deepEqual(assertions['categories:performance'][0], 'error');
    assert.equal(assertions['categories:performance'][1].minScore, 0.9);
    assert.equal(assertions['categories:performance'][1].minScore * 100, BUDGET.performance);
    assert.deepEqual(assertions['largest-contentful-paint'][0], 'error');
    assert.equal(assertions['largest-contentful-paint'][1].maxNumericValue, 2500);
    assert.equal(assertions['largest-contentful-paint'][1].maxNumericValue, BUDGET.lcpMs);
  });

  it('asserts the budgets on the median of an odd number of runs (at least 3)', () => {
    assert.ok(config.collect.numberOfRuns >= 3, 'at least 3 runs per page');
    assert.equal(config.collect.numberOfRuns % 2, 1, 'an odd number of runs has a true median');
    assert.equal(assertions['categories:performance'][1].aggregationMethod, 'median');
    assert.equal(assertions['largest-contentful-paint'][1].aggregationMethod, 'median');
  });

  // Runs Lighthouse CI's own assertion code on made-up results shaped like PR #166's home page: the run
  // nearest the median FCP and TTI had the one slow LCP.
  const { getAllAssertionResults } = require('@lhci/utils/src/assertions.js');
  const lhr = (fcp, tti, lcp, score = 0.95) => ({
    requestedUrl: 'http://localhost/',
    finalUrl: 'http://localhost/',
    categories: { performance: { score } },
    audits: {
      'first-contentful-paint': { numericValue: fcp },
      interactive: { numericValue: tti },
      'largest-contentful-paint': { numericValue: lcp, score: 1 },
    },
  });
  const failures = (results, method) => {
    const set = (a) => [a[0], { ...a[1], aggregationMethod: method ?? a[1].aggregationMethod }];
    const options = {
      assertions: {
        'categories:performance': set(assertions['categories:performance']),
        'largest-contentful-paint': set(assertions['largest-contentful-paint']),
      },
    };
    return getAllAssertionResults(options, results).filter((r) => r.level === 'error' && !r.passed);
  };

  it('passes when only one run has a slow LCP (the old median-run check failed it)', () => {
    const noisy = [lhr(700, 900, 760), lhr(750, 950, 2920), lhr(800, 1000, 790)];
    assert.deepEqual(failures(noisy), []);
    assert.equal(failures(noisy, 'median-run').length, 1, 'median-run asserts the representative run');
  });

  it('still fails when most runs miss the budget', () => {
    const slow = [lhr(700, 900, 760), lhr(750, 950, 2600, 0.85), lhr(800, 1000, 2900, 0.85)];
    const failed = failures(slow).map((r) => r.auditId).sort();
    assert.deepEqual(failed, ['categories', 'largest-contentful-paint']);
  });
});
