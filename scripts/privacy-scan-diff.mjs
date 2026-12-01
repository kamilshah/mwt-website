#!/usr/bin/env node
// Scans the ADDED lines of a unified diff with the shared privacy rules (scripts/lib/privacy-patterns.mjs),
// so CI workflows don't keep their own copies of the patterns.
// Prints JSON: { files: { postcode: [...], "street-address": [...], email: [...] }, counts: {...} }.
// Only file names and counts are reported, never the matching text.
//
// Usage: node scripts/privacy-scan-diff.mjs <diff-file> [--skip <regex>]

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { scanLine } from './lib/privacy-patterns.mjs';

const KINDS = ['postcode', 'street-address', 'email'];

export function scanDiff(diffText, { skip } = {}) {
  const files = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
  const counts = Object.fromEntries(KINDS.map((k) => [k, 0]));
  let current = null;
  let skipping = false;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+++ ')) {
      current = line.slice(4).replace(/^b\//, '');
      skipping = current === '/dev/null' || (skip ? skip.test(current) : false);
      continue;
    }
    if (skipping || !current || !line.startsWith('+') || line.startsWith('+++')) continue;
    for (const kind of scanLine(line.slice(1))) {
      files[kind].add(current);
      counts[kind] += 1;
    }
  }
  return { files: Object.fromEntries(KINDS.map((k) => [k, [...files[k]].sort()])), counts };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--skip');
  if (!file) {
    console.error('Usage: node scripts/privacy-scan-diff.mjs <diff-file> [--skip <regex>]');
    process.exit(2);
  }
  const skipIndex = args.indexOf('--skip');
  const skip = skipIndex !== -1 ? new RegExp(args[skipIndex + 1]) : undefined;
  console.log(JSON.stringify(scanDiff(readFileSync(file, 'utf8'), { skip })));
}
