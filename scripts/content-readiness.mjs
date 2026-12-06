#!/usr/bin/env node
// Launch content-readiness report (T-073, #111): lists every unresolved placeholder a visitor can see, by route,
// with the role that must supply or approve the value where a spec defines one. Advisory: it never fails because
// a decision is outstanding (exit 0), and it prints only markers, field names and section headings, never page
// text, donor or beneficiary details. How to act on it: docs/CONTENT-READINESS.md.
// Usage: node scripts/content-readiness.mjs [--json]

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ROLES = {
  treasurer: 'Treasurer (content/funds.json is Treasurer-owned data)',
  zakat: 'Treasurer, with scholarly sign-off where a ruling is involved (lib/content/fund.ts)',
  editor: 'Editor, then CEO approval (AGENTS.md §6)',
  privacy: 'CEO (privacy policy, T-057)',
  giftAidForm: 'Treasurer approval and CEO switch-on (T-046)',
  content: 'CEO (content approval, AGENTS.md §6)',
  undefined: '[TBD] no approval role defined in the specs',
};

/** Route-specific roles for literal markers in page code; anything else falls back to ROLES.content. */
const ROUTE_ROLES = { '/privacy-policy/': ROLES.privacy, '/gift-aid-form/': ROLES.giftAidForm };

/**
 * Shared code that renders placeholders for missing data. Those placeholders are reported from the data itself
 * (fund and video checks below), so the generic markers in this code are allowed, by exact file, marker and count.
 * A new marker in one of these files changes the count and is reported. Every entry must still match (tested).
 */
export const ALLOW_LIST = [
  { file: 'app/product/[slug]/page.tsx', marker: 'To be confirmed', count: 4, reason: 'renders a fund’s missing summary, amount, Zakat eligibility and seasonal dates; reported per fund from content/funds.json' },
  { file: 'components/donation/FundCard.tsx', marker: 'To be confirmed', count: 2, reason: 'renders a fund’s missing amount and summary on /donate/; reported per fund from content/funds.json' },
  { file: 'components/media/VideoTestimonial.tsx', marker: 'Transcript to be confirmed', count: 1, reason: 'renders a video without a transcript; reported per video from content/videos.json' },
];

const LITERAL = /\[(TBD[^\]]*|To be confirmed|coming soon)\]/gi;

/** Every string value in a JSON document with its dotted path; keys starting with "_" are notes, never shown. */
function jsonStrings(value, at = '') {
  if (typeof value === 'string') return [{ at, text: value }];
  if (Array.isArray(value)) return value.flatMap((v, i) => jsonStrings(v, `${at}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).filter(([k]) => !k.startsWith('_')).flatMap(([k, v]) => jsonStrings(v, at ? `${at}.${k}` : k));
  }
  return [];
}

/** Markers written into a JSON value (rather than left null), e.g. amountRule: "[TBD]". */
function markersIn(value) {
  return jsonStrings(value).flatMap(({ at, text }) => [...text.matchAll(LITERAL)].map((m) => ({ at, marker: m[1] })));
}
const TBD_ELEMENT = /<Tbd\s*\/>|<Tbd>([^<]*)<\/Tbd>/g;

function walk(dir, ext) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p, ext);
    return ext.some((x) => e.name.endsWith(x)) && !/\.test\.|\.agent\.test\./.test(e.name) ? [p] : [];
  });
}

/** `/route/` for a page file under app/ (dynamic segments kept, e.g. /product/[slug]/), or null for shared code. */
function routeOf(file) {
  const rel = file.split(path.sep).join('/');
  const m = rel.match(/^app\/(.*?)\/?page\.tsx$/);
  if (!m) return null;
  return m[1] ? `/${m[1]}/` : '/';
}

/** The nearest preceding <h2> heading text, as context; never the paragraph itself. */
function headingBefore(lines, index) {
  for (let i = index; i >= 0; i--) {
    const h = lines[i].match(/<h2[^>]*>([^<]+)<\/h2>/);
    if (h) return h[1].trim();
  }
  return null;
}

function sourceMarkers(root) {
  const found = [];
  const files = [...walk(path.join(root, 'app'), ['.tsx']), ...walk(path.join(root, 'components'), ['.tsx'])];
  for (const abs of files) {
    const file = path.relative(root, abs).split(path.sep).join('/');
    const lines = readFileSync(abs, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.trimStart();
      if (/^(\/\/|\*|\/\*|\{\s*\/\*)/.test(code)) return; // code and JSX comments are not shown
      for (const m of line.matchAll(TBD_ELEMENT)) found.push({ file, line: i + 1, marker: (m[1] ?? 'To be confirmed').trim(), heading: headingBefore(lines, i) });
      for (const m of line.matchAll(LITERAL)) {
        found.push({ file, line: i + 1, marker: m[1], heading: headingBefore(lines, i) });
      }
    });
  }
  for (const [dir, toRoute] of [['content/pages', (s) => `/${s}/`], ['content/funds', (s) => `/product/${s}/`]]) {
    for (const abs of walk(path.join(root, dir), ['.md'])) {
      const slug = path.basename(abs, '.md');
      readFileSync(abs, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(LITERAL)) found.push({ file: `${dir}/${slug}.md`, line: i + 1, marker: m[1], route: toRoute(slug) });
      });
    }
  }
  return found;
}

/** Applies the allow-list: a (file, marker) group is hidden only when its count matches exactly. */
export function applyAllowList(markers, allowList = ALLOW_LIST) {
  const groups = new Map();
  for (const m of markers) {
    const key = `${m.file}\u0000${m.marker}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const kept = [];
  const allowListProblems = [];
  for (const entry of allowList) {
    const group = groups.get(`${entry.file}\u0000${entry.marker}`) ?? [];
    if (group.length === entry.count) groups.delete(`${entry.file}\u0000${entry.marker}`);
    else allowListProblems.push(`${entry.file}: allow-list expects ${entry.count} "${entry.marker}" marker(s), found ${group.length}`);
  }
  for (const group of groups.values()) kept.push(...group);
  return { kept, allowListProblems };
}

function dataFindings(root) {
  const findings = [];
  const funds = JSON.parse(readFileSync(path.join(root, 'content/funds.json'), 'utf8')).funds;
  for (const f of funds) {
    const on = (field, label, role, routes) => findings.push({ routes, source: `content/funds.json (${f.slug}.${field})`, item: label, role });
    const page = `/product/${f.slug}/`;
    if (f.zakatEligible === null) on('zakatEligible', `${f.name}: Zakat eligibility`, ROLES.zakat, [page]);
    if (f.amountRule === null) on('amountRule', `${f.name}: amount`, ROLES.treasurer, [page, '/donate/']);
    if (f.availability === 'seasonal') on('availability', `${f.name}: seasonal dates`, ROLES.treasurer, [page]);
    // A marker typed into any shown field counts as unresolved too (fund pages, and the card on /donate/).
    for (const { at, marker } of markersIn(f)) {
      const role = at === 'zakatEligible' ? ROLES.zakat : ['summary', 'image', 'gallery'].some((k) => at.startsWith(k)) ? ROLES.editor : ROLES.treasurer;
      on(at, `${f.name}: ${at} says "${marker}"`, role, ['name', 'summary', 'amountRule'].includes(at) ? [page, '/donate/'] : [page]);
    }
    if (f.summary === null || f.summary === undefined) {
      const md = path.join(root, 'content/funds', `${f.slug}.md`);
      const hasSummary = existsSync(md) && /^summary:\s*\S/m.test(readFileSync(md, 'utf8'));
      if (!hasSummary) on('summary', `${f.name}: summary`, ROLES.editor, [page, '/donate/']);
    }
  }
  const videosFile = path.join(root, 'content/videos.json');
  if (existsSync(videosFile)) {
    for (const v of JSON.parse(readFileSync(videosFile, 'utf8')).videos) {
      const routes = [...(v.onHome ? ['/'] : []), ...(v.fund ? [`/product/${v.fund}/`] : [])];
      for (const { at, marker } of markersIn(v)) {
        findings.push({ routes, source: `content/videos.json (${v.id}.${at})`, item: `Video ${at} says "${marker}"`, role: ROLES.content });
      }
      if (v.transcript && v.transcript.length) continue;
      findings.push({ routes, source: `content/videos.json (${v.id}.transcript)`, item: 'Video transcript', role: ROLES.undefined });
    }
  }
  // Site settings and metadata (name, tagline, page titles and descriptions, footer) appear on every page.
  const charityFile = path.join(root, 'content/charity.json');
  if (existsSync(charityFile)) {
    for (const { at, marker } of markersIn(JSON.parse(readFileSync(charityFile, 'utf8')))) {
      findings.push({ routes: ['every page (site settings and metadata)'], source: `content/charity.json (${at})`, item: `${at} says "${marker}"`, role: ROLES.content });
    }
  }
  return findings;
}

/** The whole report: findings grouped by route, plus any allow-list problems. Deterministic order. */
export function contentReadiness(root = process.cwd()) {
  const { kept, allowListProblems } = applyAllowList(sourceMarkers(root));
  const findings = [
    ...dataFindings(root),
    ...kept.map((m) => {
      const route = m.route ?? routeOf(m.file);
      return {
        routes: [route ?? `shared component ${m.file}`],
        source: `${m.file}:${m.line}`,
        item: m.heading ? `"${m.marker}" (section: ${m.heading})` : `"${m.marker}"`,
        role: (route && ROUTE_ROLES[route]) || ROLES.content,
      };
    }),
  ];
  const byRoute = new Map();
  for (const f of findings) for (const r of f.routes) byRoute.set(r, [...(byRoute.get(r) ?? []), { source: f.source, item: f.item, role: f.role }]);
  const routes = [...byRoute.keys()].sort().map((route) => ({
    route,
    items: byRoute.get(route).sort((a, b) => a.source.localeCompare(b.source)),
  }));
  return { routes, allowListProblems };
}

export function formatReport({ routes, allowListProblems }) {
  const count = routes.reduce((n, r) => n + r.items.length, 0);
  const out = [`Content readiness (advisory, T-073): ${count} unresolved item(s) on ${routes.length} route(s).`];
  for (const { route, items } of routes) {
    out.push('', route);
    for (const i of items) out.push(`  - ${i.item}\n    source: ${i.source}\n    who: ${i.role}`);
  }
  if (allowListProblems.length) out.push('', 'Allow-list out of date (update ALLOW_LIST in scripts/content-readiness.mjs):', ...allowListProblems.map((p) => `  - ${p}`));
  out.push('', 'How to act on these: docs/CONTENT-READINESS.md');
  return out.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const report = contentReadiness();
  console.log(process.argv.includes('--json') ? JSON.stringify(report, null, 2) : formatReport(report));
}
