#!/usr/bin/env node
// T-020: builds the per-PR quality report (Markdown) from Lighthouse CI results and page weights.
// Usage: node scripts/quality-report.mjs <lhci manifest.json> <pr weights.json> [base weights.json] [lhci exit code]
// Contains page paths, scores and sizes only: never page content or anything a visitor typed.
import { existsSync, readFileSync } from 'node:fs';

export const MARKER = '<!-- quality-report -->';
export const BUDGET = { performance: 90, lcpMs: 2500, other: 90 };

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const pathOf = (url) => new URL(url).pathname;

function delta(now, before) {
  if (before == null) return 'new';
  const d = now - before;
  if (Math.abs(d) < 512) return '±0';
  return `${d > 0 ? '+' : '−'}${kb(Math.abs(d))}`;
}

const mark = (ok) => (ok ? '✅' : '❌');

/** Median as Lighthouse CI's 'median' aggregation computes it (mean of the middle two for an even count). */
export function median(values) {
  const sorted = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor((sorted.length - 1) / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid] + sorted[mid + 1]) / 2;
}

/**
 * One row per page from the LHCI manifest. Performance and LCP are the medians of all runs, the values
 * the budgets are asserted on (lighthouserc.cjs, aggregationMethod 'median'); the other scores are from
 * the representative run.
 */
export function lighthouseRows(manifest, readReport = (p) => JSON.parse(readFileSync(p, 'utf8'))) {
  const lcpOf = (r) => {
    try {
      return readReport(r.jsonPath).audits['largest-contentful-paint'].numericValue;
    } catch {
      return null;
    }
  };
  return manifest
    .filter((r) => r.isRepresentativeRun)
    .map((r) => {
      const s = r.summary;
      const runs = manifest.filter((m) => m.url === r.url);
      const performance = median(runs.map((m) => m.summary?.performance));
      return {
        path: pathOf(r.url),
        runs: runs.length,
        performance: Math.round((performance ?? s.performance) * 100),
        accessibility: Math.round(s.accessibility * 100),
        bestPractices: Math.round(s['best-practices'] * 100),
        seo: Math.round(s.seo * 100),
        lcp: median(runs.map(lcpOf)),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function buildReport({ lighthouse, weights, baseWeights = null, lhciFailed = false }) {
  const lines = [MARKER, '### Quality report', ''];
  if (lighthouse.length) {
    const runs = Math.max(...lighthouse.map((r) => r.runs ?? 1));
    lines.push(
      `**Lighthouse (mobile)**: budgets from the constitution §4: performance ≥ ${BUDGET.performance}, LCP ≤ ${BUDGET.lcpMs / 1000} s (others ≥ ${BUDGET.other} as warnings).${runs > 1 ? ` Performance and LCP are the median of ${runs} runs per page.` : ''}`,
      '',
      '| Page | Performance | Accessibility | Best practices | SEO | LCP |',
      '|---|---|---|---|---|---|',
    );
    for (const r of lighthouse) {
      const lcp = r.lcp == null ? 'n/a' : `${(r.lcp / 1000).toFixed(2)} s ${mark(r.lcp <= BUDGET.lcpMs)}`;
      lines.push(
        `| \`${r.path}\` | ${r.performance} ${mark(r.performance >= BUDGET.performance)} | ${r.accessibility} | ${r.bestPractices} | ${r.seo} | ${lcp} |`,
      );
    }
    lines.push('');
  } else {
    lines.push('Lighthouse did not produce results; see the workflow log.', '');
  }
  lines.push(
    `**Page weight** (HTML + CSS + JS, gzip)${baseWeights ? ', change against the base branch' : ''}:`,
    '',
    baseWeights ? '| Page | Total | Change | HTML | CSS | JS |' : '| Page | Total | HTML | CSS | JS |',
    baseWeights ? '|---|---|---|---|---|---|' : '|---|---|---|---|---|',
  );
  for (const [page, w] of Object.entries(weights)) {
    if (!w) continue;
    const base = baseWeights?.[page]?.totalGzip;
    const cells = [`\`${page}\``, kb(w.totalGzip)];
    if (baseWeights) cells.push(delta(w.totalGzip, base));
    cells.push(kb(w.html.gzip), kb(w.css.gzip), kb(w.js.gzip));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('');
  lines.push(
    lhciFailed
      ? '❌ **A Lighthouse budget failed.** Open the workflow run for the full reports (artifact `lighthouse-reports`).'
      : '✅ All Lighthouse budgets met.',
  );
  return `${lines.join('\n')}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [manifestPath, prPath, basePath, lhciExit] = process.argv.slice(2);
  const manifest = manifestPath && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : [];
  const report = buildReport({
    lighthouse: lighthouseRows(manifest),
    weights: JSON.parse(readFileSync(prPath, 'utf8')),
    baseWeights: basePath && existsSync(basePath) ? JSON.parse(readFileSync(basePath, 'utf8')) : null,
    lhciFailed: lhciExit !== undefined && lhciExit !== '0',
  });
  process.stdout.write(report);
}
