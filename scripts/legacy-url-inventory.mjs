#!/usr/bin/env node
// Launch gate (specs/11 §5.1): compares the live WordPress sitemap with tests/fixtures/legacy-urls.json.
// Run before cutover (and after any change to the WordPress site). Needs network access to
// mercywelfaretrust.com, so it is not part of `npm test`; the tests check the inventory itself.
// Prints addresses that are in the sitemap but not in the inventory and exits 1 if there are any.
// Usage: node scripts/legacy-url-inventory.mjs [sitemap-index-url]
import { readFileSync } from 'node:fs';

const INDEX = process.argv[2] || 'https://mercywelfaretrust.com/sitemap_index.xml';
const ORIGIN = 'https://mercywelfaretrust.com';

/** <loc> values from a sitemap or sitemap index. */
export function locations(xml) {
  return [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

/** Site path without a trailing slash ("/" for the home page); null for files and other hosts. */
export function toPath(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== ORIGIN && u.origin !== 'https://www.mercywelfaretrust.com') return null;
  if (u.pathname.startsWith('/wp-content/')) return null;
  const p = u.pathname.replace(/\/+$/, '');
  return p || '/';
}

/** Paths in the sitemap that the inventory does not list. */
export function missing(paths, inventory) {
  const known = new Set(Object.keys(inventory.urls));
  return [...new Set(paths)].filter((p) => !known.has(p)).sort();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'mwt-website legacy-url check' } });
  if (!res.ok) throw new Error(`${url}: status ${res.status}`);
  return res.text();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const inventory = JSON.parse(readFileSync('tests/fixtures/legacy-urls.json', 'utf8'));
  const index = await fetchText(INDEX);
  const maps = locations(index).filter((u) => u.endsWith('.xml'));
  const paths = [];
  for (const map of maps.length ? maps : [INDEX]) {
    for (const loc of locations(await fetchText(map))) {
      const p = toPath(loc);
      if (p) paths.push(p);
    }
  }
  const gaps = missing(paths, inventory);
  console.log(`Sitemap addresses: ${new Set(paths).size}. Inventory: ${Object.keys(inventory.urls).length}.`);
  if (gaps.length) {
    console.error('Not in tests/fixtures/legacy-urls.json (add each with the page it should end on):');
    for (const g of gaps) console.error(`  ${g}`);
    process.exit(1);
  }
  console.log('Every sitemap address is in the inventory.');
}
