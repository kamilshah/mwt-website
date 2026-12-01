#!/usr/bin/env node
// T-020: page weight of the built site. For each page, totals the HTML plus the CSS and JavaScript files it
// references from the same site, raw and gzip-compressed (roughly what a browser downloads).
// Usage: node scripts/page-weight.mjs [distDir] > weights.json
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

export const PAGES = ['/', '/donate/', '/product/zakat/', '/contact-us/', '/about-us/', '/our-projects/', '/zakat/'];

/** Same-site CSS and JS files referenced by an HTML page (src="/..." and href="/....css"). */
export function assetRefs(html) {
  const refs = new Set();
  for (const m of html.matchAll(/<script[^>]+src="(\/[^"]+\.js)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/<link[^>]+href="(\/[^"]+\.css)"/g)) refs.add(m[1]);
  return [...refs];
}

function sizes(buf) {
  return { raw: buf.length, gzip: gzipSync(buf).length };
}

export function pageWeight(distDir, page) {
  const file = path.join(distDir, page, 'index.html');
  if (!existsSync(file)) return null;
  const html = readFileSync(file);
  const total = { html: sizes(html), css: { raw: 0, gzip: 0 }, js: { raw: 0, gzip: 0 } };
  for (const ref of assetRefs(html.toString('utf8'))) {
    const asset = path.join(distDir, ref);
    if (!asset.startsWith(path.resolve(distDir)) || !existsSync(asset)) continue;
    const s = sizes(readFileSync(asset));
    const kind = ref.endsWith('.css') ? 'css' : 'js';
    total[kind].raw += s.raw;
    total[kind].gzip += s.gzip;
  }
  return { ...total, totalGzip: total.html.gzip + total.css.gzip + total.js.gzip };
}

export function measure(distDir, pages = PAGES) {
  const root = path.resolve(distDir);
  return Object.fromEntries(pages.map((p) => [p, pageWeight(root, p)]));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.stdout.write(`${JSON.stringify(measure(process.argv[2] ?? 'dist'), null, 2)}\n`);
}
