#!/usr/bin/env node
// Validates a patch produced by an AI agent before (and after) it is applied.
// Shared by agent-dev-tester.yml, agent-review-fix.yml and ai-comment-responder.yml.
//
//   node scripts/validate-agent-patch.mjs patch <profile> <patch-file>
//       Checks every path the patch names (diff --git, ---, +++ lines) and rejects
//       renames, copies, symlinks, mode changes, binary patches and path traversal.
//   node scripts/validate-agent-patch.mjs worktree <profile>
//       Checks the files actually changed in the git working tree after `git apply`.
//
// Profiles: developer | tester | fix | fixer. A comma-separated list (e.g. developer,tester)
// accepts a path if any listed profile allows it.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const APP_DIRS = ['app/', 'components/', 'lib/', 'pages/', 'src/', 'public/'];
const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx|mjs)$/;
const AGENT_TEST_RE = /^(app|components|lib)\/.+\.agent\.(test|spec)\.(ts|tsx)$/;

const BASE_PROFILES = {
  developer: (p) => APP_DIRS.some((d) => p.startsWith(d)),
  fix: (p) => APP_DIRS.some((d) => p.startsWith(d)),
  // Fixing failed tests: application code plus agent-written tests, never human-written tests.
  fixer: (p) =>
    (APP_DIRS.some((d) => p.startsWith(d)) && !TEST_FILE_RE.test(p)) ||
    AGENT_TEST_RE.test(p) ||
    p.startsWith('tests/unit/') ||
    p.startsWith('tests/e2e/'),
  tester: (p) =>
    p.startsWith('tests/unit/') ||
    p.startsWith('tests/e2e/') ||
    (['app/', 'components/', 'lib/'].some((d) => p.startsWith(d)) && TEST_FILE_RE.test(p)),
};

export function resolveProfile(name) {
  const fns = String(name).split(',').map((n) => BASE_PROFILES[n.trim()]);
  if (!fns.length || fns.some((f) => !f)) return null;
  return (p) => fns.some((f) => f(p));
}

export const PROFILES = BASE_PROFILES;

const FORBIDDEN_LINE_RE = /^(rename|copy) (from|to) |^new file mode 120000|^old mode |^new mode |^GIT binary patch|^Binary files /m;

export function checkPath(p, allow) {
  if (!p) return 'empty path';
  if (p.startsWith('/') || p.includes('\\') || p.split('/').includes('..')) return `invalid path: ${p}`;
  if (p.split('/').some((seg) => seg.startsWith('.') && seg.length > 1)) return `hidden path not allowed: ${p}`;
  if (!allow(p)) return `path outside allowlist: ${p}`;
  return null;
}

/** Returns a list of error strings; empty means the patch is acceptable. */
export function validatePatch(patchText, profile) {
  const allow = resolveProfile(profile);
  if (!allow) return [`unknown profile: ${profile}`];

  const errors = [];
  const headers = [...patchText.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)];
  const rawHeaders = patchText.match(/^diff --git .*$/gm) ?? [];
  if (headers.length === 0) errors.push('no diff --git headers found');
  if (rawHeaders.length !== headers.length) errors.push('malformed diff --git header (paths with spaces are not allowed)');

  const forbidden = patchText.match(FORBIDDEN_LINE_RE);
  if (forbidden) errors.push(`rename/copy/symlink/mode/binary change not allowed: ${forbidden[0].trim()}`);

  const paths = new Set();
  for (const [, a, b] of headers) {
    if (a !== b) errors.push(`path mismatch: ${a} -> ${b}`);
    paths.add(a);
    paths.add(b);
  }
  for (const m of patchText.matchAll(/^(?:---|\+\+\+) (\S+)/gm)) {
    const ref = m[1];
    if (ref === '/dev/null') continue;
    const stripped = ref.replace(/^[ab]\//, '');
    if (stripped === ref) errors.push(`unexpected ---/+++ path (expected a/ or b/ prefix): ${ref}`);
    paths.add(stripped);
  }

  for (const p of paths) {
    const err = checkPath(p, allow);
    if (err) errors.push(err);
  }
  return [...new Set(errors)];
}

export function validateFiles(files, profile) {
  const allow = resolveProfile(profile);
  if (!allow) return [`unknown profile: ${profile}`];
  return files.map((f) => checkPath(f, allow)).filter(Boolean);
}

function changedWorktreeFiles() {
  const run = (args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
  return [...new Set([...run(['diff', '--name-only', 'HEAD']), ...run(['ls-files', '--others', '--exclude-standard'])])];
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [mode, profile, file] = process.argv.slice(2);
  let errors;
  if (mode === 'patch' && file) {
    errors = validatePatch(readFileSync(file, 'utf8'), profile);
  } else if (mode === 'worktree') {
    const files = changedWorktreeFiles();
    errors = files.length ? validateFiles(files, profile) : ['patch changed nothing'];
  } else {
    console.error('Usage: validate-agent-patch.mjs patch <profile> <file> | worktree <profile>');
    process.exit(2);
  }
  if (errors.length) {
    for (const e of errors) console.error(`Rejected: ${e}`);
    process.exit(1);
  }
  console.log(`Patch OK for profile "${profile}".`);
}
