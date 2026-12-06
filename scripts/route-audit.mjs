#!/usr/bin/env node
// Content and route parity audit (T-075, #113): compares the approved route inventory (specs/01 §3 "Routes as
// built" and the specs/02 §2 URL disposition map), the fund catalogue (content/funds.json), the editor pages
// (content/pages) and the redirects (public/_redirects) with the pages the build really generated (out/) and
// out/sitemap.xml. Report-only: it exits 0 whatever it finds and changes nothing. It prints paths and
// classifications only, never page text, form values or personal data. How to read it: docs/ROUTE-AUDIT.md.
// Usage: npm run build, then node scripts/route-audit.mjs [--json] [out-dir]

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Pages the framework always generates; they are not routes of the site. */
export const SYSTEM_PAGES = ['/404/', '/_not-found/'];

/** Site paths in backticks in a Markdown table cell, e.g. "`/zakat`, `/sadaqah`" → ['/zakat/', '/sadaqah/']. */
export function pathsIn(cell) {
  return [...cell.matchAll(/`(\/[^`\s]*)`/g)].map((m) => m[1]).map((p) => (/[.*?<]/.test(p) || p.endsWith('/') ? p : `${p}/`));
}

/** Rows of the first Markdown table after the heading named `heading` (any "2." numbering ignored). */
export function tableAfter(markdown, heading) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => /^#{2,4} /.test(l) && l.replace(/^#+ (\d+[a-z]?\. )?/, '').startsWith(heading));
  if (start < 0) throw new Error(`heading not found: ${heading}`);
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,4} /.test(line)) break;
    if (!line.startsWith('|')) {
      if (rows.length) break;
      continue;
    }
    if (/^\|[\s|:-]+\|$/.test(line)) continue;
    rows.push(line.slice(1, -1).split('|').map((c) => c.trim()));
  }
  return rows.slice(1); // drop the header row
}

/**
 * The approved inventory.
 * specs/01 §3 gives the routes the site serves: concrete paths are expected pages, `/product/<slug>/` means one
 * page per catalogue fund, `/<slug>/` one page per published editor page; a "noindex" note marks a page kept out
 * of search on purpose. specs/02 §2 gives each old address an action: keep (a page is expected), keep (draft),
 * redirect or drop; addresses written as patterns (`/?p=NNN`, `*?kubio-preview=*`) still need triage.
 */
export function parseInventory(spec01, spec02) {
  const expected = new Map(); // route -> source
  const noindex = new Set();
  const files = [];
  const patterns = [];
  for (const [routes, , notes = ''] of tableAfter(spec01, 'Routes as built')) {
    for (const p of pathsIn(routes)) {
      if (/\.(xml|txt)$/.test(p)) files.push(p);
      else if (p.includes('<')) patterns.push(p);
      else {
        expected.set(p, 'specs/01 §3');
        if (/noindex/i.test(notes)) noindex.add(p);
      }
    }
  }
  const legacy = [];
  for (const [old, action = '', target = ''] of tableAfter(spec02, 'URL disposition map')) {
    const a = action.toLowerCase();
    const kind = /triage/.test(a) || /[?*]/.test(old) ? 'triage' : /redirect/.test(a) ? 'redirect' : /draft/.test(a) ? 'draft' : /^keep/.test(a) ? 'keep' : /drop/.test(a) ? 'retired' : 'unknown';
    for (const from of pathsIn(old).length ? pathsIn(old) : [old.replace(/`/g, '')]) {
      const to = /same url/i.test(target) ? [from] : pathsIn(target);
      legacy.push({ from, kind, to });
      if (kind === 'keep') for (const t of to) if (!expected.has(t)) expected.set(t, 'specs/02 §2');
    }
  }
  return { expected, noindex, files, patterns, legacy };
}

/** Rules in public/_redirects: { from, to, status }. */
export function parseRedirects(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const [from, to, status] = l.split(/\s+/);
      return { from, to, status: Number(status) };
    });
}

/** Editor pages in content/pages: { slug, published }. */
export function readPages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => ({ slug: f.slice(0, -3), published: !/^published:\s*false\s*$/m.test(readFileSync(path.join(dir, f), 'utf8')) }));
}

/** The built site: each generated page with its canonical URL and robots setting, the sitemap, and the files. */
export function readBuild(dir, siteUrl) {
  const pages = new Map();
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name !== '_next') walk(path.join(rel, entry.name));
      } else if (entry.name === 'index.html') {
        const html = readFileSync(path.join(dir, rel, entry.name), 'utf8');
        const route = rel ? `/${rel.split(path.sep).join('/')}/` : '/';
        const canonical = /<link[^>]*rel="canonical"[^>]*href="([^"]*)"/.exec(html)?.[1] ?? null;
        const robots = /<meta[^>]*name="robots"[^>]*content="([^"]*)"/.exec(html)?.[1] ?? '';
        pages.set(route, { canonical, noindex: /noindex/i.test(robots) });
      }
    }
  };
  walk('');
  const sitemapFile = path.join(dir, 'sitemap.xml');
  const sitemap = existsSync(sitemapFile) ? [...readFileSync(sitemapFile, 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].replace(siteUrl, '') || '/') : [];
  const files = ['sitemap.xml', 'robots.txt'].filter((f) => existsSync(path.join(dir, f))).map((f) => `/${f}`);
  return { pages, sitemap, files };
}

/** True if a redirect rule catches this path (exact, or a "/*" splat). */
function redirected(rules, p) {
  const bare = p.replace(/\/$/, '');
  return rules.find((r) => (r.from.endsWith('/*') ? p.startsWith(r.from.slice(0, -1)) : r.from === p || r.from === bare));
}

/**
 * Compare the inventory with the build. Pure: every input is passed in, so tests can use a synthetic site.
 * Returns findings (things to look at) and classified items (accounted for on purpose).
 */
export function audit({ inventory, funds, pages, redirects, build, siteUrl }) {
  const expected = new Map(inventory.expected);
  for (const f of funds) expected.set(`/product/${f.slug}/`, 'content/funds.json');
  const drafts = new Set(pages.filter((p) => !p.published).map((p) => `/${p.slug}/`));
  for (const p of pages.filter((x) => x.published)) expected.set(`/${p.slug}/`, 'content/pages');
  const built = build.pages;
  const inSitemap = new Set(build.sitemap);

  const missing = [];
  const classified = { redirect: [], retired: [], draft: [], noindex: [], triage: [], system: [] };
  for (const [route, source] of [...expected].sort()) {
    if (built.has(route)) continue;
    if (drafts.has(route)) continue; // reported under draft below
    missing.push({ route, source });
  }
  for (const f of inventory.files) if (!build.files.includes(f)) missing.push({ route: f, source: 'specs/01 §3' });

  const unexpected = [];
  for (const route of [...built.keys()].sort()) {
    if (SYSTEM_PAGES.includes(route)) classified.system.push({ route });
    else if (!expected.has(route) && !drafts.has(route)) unexpected.push({ route });
  }

  const canonical = { duplicate: [], elsewhere: [], absent: [] };
  const byCanonical = new Map();
  for (const [route, page] of built) {
    if (SYSTEM_PAGES.includes(route) || page.noindex) continue;
    if (!page.canonical) {
      canonical.absent.push({ route });
      continue;
    }
    byCanonical.set(page.canonical, [...(byCanonical.get(page.canonical) ?? []), route]);
    if (page.canonical !== `${siteUrl}${route}`) canonical.elsewhere.push({ route, canonical: page.canonical });
  }
  for (const [url, routes] of byCanonical) if (routes.length > 1) canonical.duplicate.push({ canonical: url, routes: routes.sort() });

  // Robots, both ways: a page specs/01 keeps out of search must be built with noindex, and a noindex page must be
  // one specs/01 says is kept out of search (otherwise it may have dropped out of search by mistake).
  const robots = { notNoindex: [], unexpectedNoindex: [] };
  const sitemap = { absent: [], noPage: [], noindexListed: [] };
  for (const [route, page] of built) {
    if (SYSTEM_PAGES.includes(route)) continue;
    const meant = inventory.noindex.has(route);
    if (page.noindex) {
      if (meant) classified.noindex.push({ route });
      else robots.unexpectedNoindex.push({ route });
      if (inSitemap.has(route)) sitemap.noindexListed.push({ route });
    } else if (meant) robots.notNoindex.push({ route });
    else if (!inSitemap.has(route)) sitemap.absent.push({ route });
  }
  for (const route of build.sitemap) if (!built.has(route)) sitemap.noPage.push({ route });

  const fundRoutes = funds.map((f) => `/product/${f.slug}/`);
  const fundCheck = {
    catalogue: funds.length,
    built: fundRoutes.filter((r) => built.has(r)).length,
    notBuilt: fundRoutes.filter((r) => !built.has(r)),
    notInSitemap: fundRoutes.filter((r) => built.has(r) && !inSitemap.has(r)),
    extra: [...built.keys()].filter((r) => r.startsWith('/product/') && !fundRoutes.includes(r)).sort(),
  };

  const conflicts = [];
  for (const rule of redirects) {
    if (rule.from.endsWith('/*')) continue;
    const route = rule.from.endsWith('/') ? rule.from : `${rule.from}/`;
    if (built.has(route) && rule.from.endsWith('/')) conflicts.push({ route, to: rule.to, status: rule.status });
  }
  for (const rule of redirects.filter((r) => r.from.endsWith('/') || r.from.endsWith('/*'))) {
    classified.redirect.push({ from: rule.from, to: rule.to, status: rule.status });
  }

  const differences = [];
  for (const item of inventory.legacy) {
    if (item.kind === 'triage') classified.triage.push({ from: item.from });
    else if (item.kind === 'retired') classified.retired.push({ from: item.from });
    else if (item.kind === 'redirect' && !redirected(redirects, item.from)) differences.push({ route: item.from, note: 'the inventory says redirect, but public/_redirects has no rule for it' });
    else if (item.kind === 'draft') {
      for (const t of item.to) {
        // A draft the build generated anyway is reported by the drafts loop below.
        if (built.has(t) && !drafts.has(t)) differences.push({ route: t, note: 'the inventory says draft, but the page is published' });
        else if (drafts.has(t) && !built.has(t)) classified.draft.push({ route: t, redirect: redirected(redirects, t)?.to ?? null });
      }
    }
  }
  for (const route of [...drafts].sort()) {
    if (classified.draft.some((d) => d.route === route)) continue;
    if (built.has(route)) differences.push({ route, note: 'marked published: false, but the build generated a page' });
    else classified.draft.push({ route, redirect: redirected(redirects, route)?.to ?? null });
  }

  return { missing, unexpected, canonical, robots, sitemap, funds: fundCheck, conflicts, differences, classified };
}

/** The number of findings that need a look (classified items are accounted for). */
export function findingCount(r) {
  return (
    r.missing.length +
    r.unexpected.length +
    r.canonical.duplicate.length +
    r.canonical.elsewhere.length +
    r.canonical.absent.length +
    r.robots.notNoindex.length +
    r.robots.unexpectedNoindex.length +
    r.sitemap.absent.length +
    r.sitemap.noPage.length +
    r.sitemap.noindexListed.length +
    r.funds.notBuilt.length +
    r.funds.notInSitemap.length +
    r.funds.extra.length +
    r.conflicts.length +
    r.differences.length
  );
}

/** Plain-text report: paths and classifications only. */
export function formatReport(r) {
  const out = [`Route parity audit (report-only, T-075): ${findingCount(r)} finding(s).`, ''];
  const section = (title, items, fmt) => {
    out.push(`${title}: ${items.length}`);
    for (const i of items) out.push(`  - ${fmt(i)}`);
  };
  section('Missing (in the inventory, not built)', r.missing, (i) => `${i.route} (${i.source})`);
  section('Unexpected (built, not in the inventory)', r.unexpected, (i) => i.route);
  section('Duplicate canonical URLs', r.canonical.duplicate, (i) => `${i.canonical}: ${i.routes.join(', ')}`);
  section('Canonical points to another page', r.canonical.elsewhere, (i) => `${i.route} -> ${i.canonical}`);
  section('Indexable page with no canonical', r.canonical.absent, (i) => i.route);
  section('Should be kept out of search (specs/01 §3), but is indexable', r.robots.notNoindex, (i) => i.route);
  section('Kept out of search (noindex), but specs/01 §3 does not say so', r.robots.unexpectedNoindex, (i) => i.route);
  section('Indexable page absent from the sitemap', r.sitemap.absent, (i) => i.route);
  section('Sitemap entry with no page', r.sitemap.noPage, (i) => i.route);
  section('noindex page listed in the sitemap', r.sitemap.noindexListed, (i) => i.route);
  out.push(`Funds: ${r.funds.built} of ${r.funds.catalogue} catalogue fund pages built (content/funds.json)`);
  section('  Fund page not built', r.funds.notBuilt, (i) => i);
  section('  Fund page not in the sitemap', r.funds.notInSitemap, (i) => i);
  section('  Product page not in the catalogue', r.funds.extra, (i) => i);
  section('Redirect source that is also a built page', r.conflicts, (i) => `${i.route} -> ${i.to} (${i.status})`);
  section('Inventory and site disagree', r.differences, (i) => `${i.route}: ${i.note}`);
  out.push('', 'Accounted for on purpose (not findings):');
  const c = r.classified;
  section('  Redirects (public/_redirects)', c.redirect, (i) => `${i.from} -> ${i.to} (${i.status})`);
  section('  Retired (specs/02 §2 drop)', c.retired, (i) => i.from);
  section('  Drafts (published: false)', c.draft, (i) => (i.redirect ? `${i.route} (redirected to ${i.redirect} meanwhile)` : i.route));
  section('  Kept out of search (noindex, as specs/01 §3 says)', c.noindex, (i) => i.route);
  section('  Old addresses still to triage (specs/02 §2)', c.triage, (i) => i.from);
  section('  Framework pages', c.system, (i) => i.route);
  out.push('', 'How to act on these: docs/ROUTE-AUDIT.md');
  return out.join('\n');
}

function main(argv) {
  const json = argv.includes('--json');
  const dir = argv.find((a) => !a.startsWith('--')) ?? 'out';
  if (!existsSync(dir)) {
    console.log(`No built site in ${dir}/. Run npm run build first. (Report-only: exiting 0.)`);
    return;
  }
  const siteUrl = JSON.parse(readFileSync('content/charity.json', 'utf8')).website.url;
  const report = audit({
    inventory: parseInventory(readFileSync('specs/01-site-architecture.md', 'utf8'), readFileSync('specs/02-content-migration.md', 'utf8')),
    funds: JSON.parse(readFileSync('content/funds.json', 'utf8')).funds,
    pages: readPages('content/pages'),
    redirects: parseRedirects(readFileSync('public/_redirects', 'utf8')),
    build: readBuild(dir, siteUrl),
    siteUrl,
  });
  if (json) {
    const plain = { ...report, findings: findingCount(report) };
    console.log(JSON.stringify(plain, null, 2));
  } else console.log(formatReport(report));
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
