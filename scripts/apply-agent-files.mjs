#!/usr/bin/env node
// Writes the files an AI agent returned as JSON, after validating every path.
//
// Agents return whole files rather than diffs: models often produce diffs git can't
// apply (bad modes, fake index hashes, wrong hunk counts, "new file" for existing files).
//
// Expected response (enforced by gemini-generate.mjs --json-files):
//   { "files": [ { "path": "app/page.tsx", "content": "..." } ] }   or   { "files": [] }
//
// Usage: node scripts/apply-agent-files.mjs <profile> <response.json>
// Exit:  0 files written, 4 no files returned, 1 rejected (nothing is written).

import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkPath, resolveProfile } from './validate-agent-patch.mjs';

export const MAX_FILES = 20;
export const MAX_BYTES = 200_000;

// The tester may add new colocated tests, but must not overwrite existing ones
// (e.g. human-written app/page.test.tsx). Under tests/unit and tests/e2e it may update files.
const TESTER_OVERWRITE_DIRS = ['tests/unit/', 'tests/e2e/'];

export function parseResponse(text) {
  const cleaned = String(text).trim().replace(/^```(?:json)?\s*\n/, '').replace(/\n```\s*$/, '');
  const data = JSON.parse(cleaned);
  const files = Array.isArray(data) ? data : data?.files;
  if (!Array.isArray(files)) throw new Error('response has no "files" array');
  return files;
}

/** Validates a list of {path, content}. Returns { errors, write, skipped }. Touches nothing. */
export function planWrites(files, profile, { root = process.cwd() } = {}) {
  const allow = resolveProfile(profile);
  if (!allow) return { errors: [`unknown profile: ${profile}`], write: [], skipped: [] };

  const errors = [];
  const write = [];
  const skipped = [];
  const seen = new Set();

  if (files.length > MAX_FILES) errors.push(`too many files (${files.length} > ${MAX_FILES})`);

  for (const f of files) {
    if (!f || typeof f.path !== 'string' || typeof f.content !== 'string') {
      errors.push('each file needs a string "path" and "content"');
      continue;
    }
    const p = f.path.trim().replace(/^\.\//, '');
    const err = checkPath(p, allow);
    if (err) {
      errors.push(err);
      continue;
    }
    if (seen.has(p)) {
      errors.push(`duplicate path: ${p}`);
      continue;
    }
    seen.add(p);
    if (Buffer.byteLength(f.content) > MAX_BYTES) errors.push(`file too large: ${p}`);
    if (f.content.includes('\0')) errors.push(`binary content not allowed: ${p}`);

    // Never write through a symlink (in the file itself or any parent directory).
    const parts = p.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      const sub = path.join(root, ...parts.slice(0, i));
      if (existsSync(sub) && lstatSync(sub).isSymbolicLink()) errors.push(`symlink in path: ${p}`);
    }

    const exists = existsSync(path.join(root, p));
    if (profile === 'tester' && exists && !TESTER_OVERWRITE_DIRS.some((d) => p.startsWith(d))) {
      skipped.push(p);
      continue;
    }
    write.push({ path: p, content: f.content.endsWith('\n') ? f.content : `${f.content}\n` });
  }
  return { errors: [...new Set(errors)], write, skipped };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [profile, responsePath] = process.argv.slice(2);
  if (!profile || !responsePath) {
    console.error('Usage: node scripts/apply-agent-files.mjs <profile> <response.json>');
    process.exit(2);
  }
  let files;
  try {
    files = parseResponse(readFileSync(responsePath, 'utf8'));
  } catch (err) {
    console.error(`Rejected: could not parse agent response as JSON (${err.message})`);
    process.exit(1);
  }
  const { errors, write, skipped } = planWrites(files, profile);
  if (errors.length) {
    for (const e of errors) console.error(`Rejected: ${e}`);
    process.exit(1);
  }
  for (const p of skipped) console.log(`Skipped existing file (tester may not overwrite it): ${p}`);
  if (!write.length) {
    console.log('Agent returned no files to write.');
    process.exit(4);
  }
  for (const f of write) {
    mkdirSync(path.dirname(f.path), { recursive: true });
    writeFileSync(f.path, f.content);
    console.log(`Wrote ${f.path}`);
  }
}
