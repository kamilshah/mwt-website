#!/usr/bin/env node
// Privacy scan (constitution R1/R3, AGENTS.md hard rules 1-2).
// Fails if site source or content contains a UK postcode, a numbered street address,
// or any email address other than info@mercywelfaretrust.com.
// Only file names and line numbers are printed, never the matching text (PII hygiene).
//
// Usage: node scripts/privacy-scan.mjs [dir ...]   (defaults to site source directories)

import fs from 'node:fs';
import path from 'node:path';
import { scanLine } from './lib/privacy-patterns.mjs';

// Source, content, specs, tests/fixtures and built output (out/) are all scanned.
const DEFAULT_DIRS = ['app', 'components', 'content', 'functions', 'integrations', 'lib', 'pages', 'public', 'src', 'specs', 'tests', 'out'];
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.md', '.mdx', '.json', '.html', '.txt', '.xml', '.css', '.svg']);
const SKIP_DIRS = new Set(['node_modules', '.next', '.git']);

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile() && TEXT_EXT.has(path.extname(entry.name).toLowerCase())) yield full;
  }
}

export function scanPaths(dirs) {
  const results = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.statSync(dir).isDirectory() ? walk(dir) : [dir];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        for (const kind of scanLine(line)) results.push({ file, line: i + 1, kind });
      });
    }
  }
  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = process.argv.slice(2);
  const findings = scanPaths(args.length ? args : DEFAULT_DIRS);
  if (findings.length) {
    console.error(`Privacy scan failed: ${findings.length} finding(s).`);
    for (const f of findings) console.error(`  ${f.file}:${f.line}  ${f.kind}`);
    process.exit(1);
  }
  console.log('Privacy scan passed.');
}
