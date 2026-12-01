#!/usr/bin/env node
// CI check for editor-managed pages (content/pages/*.md): runs the same rules as the site build
// (lib/content/validatePage.ts) and explains problems in plain English for the editor.
// Usage: node scripts/check-content.mjs [dir]

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { validatePage } from '../lib/content/validatePage.ts';

export function checkContent(dir = 'content/pages', publicDir = 'public') {
  if (!existsSync(dir)) return [];
  const problems = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    let parsed;
    try {
      parsed = matter(readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      problems.push(`${file}: the settings at the top of the page could not be read`);
      continue;
    }
    const errors = validatePage(path.basename(file, '.md'), parsed.data, parsed.content, (src) => existsSync(path.join(publicDir, src)));
    for (const e of errors) problems.push(`${file}: ${e}`);
  }
  return problems;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const problems = checkContent(process.argv[2]);
  if (problems.length) {
    console.error(`Content check failed:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('Content check passed.');
}
