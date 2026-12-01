#!/usr/bin/env node
// Merges an AI-generated summary into an existing PR body without destroying
// what a human wrote. The AI text lives between two markers; everything else is kept.
//
// Usage: node scripts/merge-pr-body.mjs <existing-body-file> <ai-summary-file> <out-file>

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const START = '<!-- ai-summary:start -->';
export const END = '<!-- ai-summary:end -->';

export function mergePrBody(existing, aiSummary) {
  const block = `${START}\n${aiSummary.trim()}\n${END}`;
  const body = (existing ?? '').replace(/\r\n/g, '\n');
  const start = body.indexOf(START);
  const end = body.indexOf(END);

  if (start !== -1 && end > start) {
    return body.slice(0, start) + block + body.slice(end + END.length);
  }
  if (!body.trim()) {
    return `${block}\n`;
  }
  return `${body.trimEnd()}\n\n${block}\n`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [existingPath, aiPath, outPath] = process.argv.slice(2);
  if (!existingPath || !aiPath || !outPath) {
    console.error('Usage: node scripts/merge-pr-body.mjs <existing-body-file> <ai-summary-file> <out-file>');
    process.exit(1);
  }
  writeFileSync(outPath, mergePrBody(readFileSync(existingPath, 'utf8'), readFileSync(aiPath, 'utf8')));
}
