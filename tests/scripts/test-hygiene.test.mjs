// T-041: one test layout, and tests fail rather than silently skip.
//   Component and page tests (Vitest) sit next to their code in app/, components/ and lib/.
//   Node tests: tests/unit/ (site code, content, functions) and tests/scripts/ (CI, tooling and guardrails).
//   End-to-end tests (Playwright): tests/e2e/*.spec.mjs, on a local build.
//   Trial site tests (Playwright, T-116): tests/trial/*.spec.mjs, on the deployed trial site.
// No test may use .only, and a test may skip only for a documented reason listed in ALLOWED_SKIPS.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const IGNORE = new Set(['node_modules', '.git', '.next', 'out', 'dist', 'test-results', 'playwright-report', '.lighthouseci']);
const TEST_RE = /\.(test|spec)\.(ts|tsx|mjs|js)$/;

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (TEST_RE.test(e.name)) out.push(p.split(path.sep).join('/'));
  }
  return out;
}

const files = walk('.').map((p) => p.replace(/^\.\//, ''));

/** Where each kind of test belongs. */
export function placementProblem(file) {
  if (/^(app|components|lib)\/.+\.test\.(ts|tsx)$/.test(file)) return null;
  if (/^tests\/(unit|scripts)\/[^/]+\.test\.mjs$/.test(file)) return null;
  if (/^tests\/(e2e|trial)\/[^/]+\.spec\.mjs$/.test(file)) return null;
  return `${file}: tests belong next to the component (app/, components/, lib/), in tests/unit/, tests/scripts/, tests/e2e/ or tests/trial/`;
}

// Each allowed skip: the file and a pattern its skip must match. Device scoping is fine; skipping because a
// dependency, setting or file is missing is not (except a run without installed dependencies, NO_DEPS_TESTS=1).
const ALLOWED_SKIPS = [
  { file: 'tests/unit/images.test.mjs', pattern: /NO_DEPS/, why: 'a run without npm ci (NO_DEPS_TESTS=1)' },
  { file: /^tests\/(e2e|trial)\//, pattern: /test\.skip\(\(\{ isMobile \}\) => isMobile,/, why: 'checked once, on desktop' },
];
const SKIP_RE = /\b(?:it|test|describe)\.skip\(|\b(?:it|test|describe)\([^)]*\{\s*skip:|\b(?:x)(?:it|describe)\(/;
const ONLY_RE = /\b(?:it|test|describe)\.only\(|\{\s*only:\s*true/;

export function skipProblems(file, text) {
  const problems = [];
  text.split('\n').forEach((line, i) => {
    if (ONLY_RE.test(line)) problems.push(`${file}:${i + 1}: .only must never be committed`);
    if (!SKIP_RE.test(line)) return;
    const allowed = ALLOWED_SKIPS.some((a) => (typeof a.file === 'string' ? a.file === file : a.file.test(file)) && a.pattern.test(text));
    if (!allowed) problems.push(`${file}:${i + 1}: unexplained skip (make the test fail instead, or add it to ALLOWED_SKIPS with a reason)`);
  });
  return problems;
}

describe('test hygiene (T-041)', () => {
  it('finds the test files', () => {
    assert.ok(files.length > 30);
  });

  it('keeps every test in the agreed place', () => {
    assert.deepEqual(files.map(placementProblem).filter(Boolean), []);
  });

  it('has no .only and no unexplained skips', () => {
    const self = 'tests/scripts/test-hygiene.test.mjs';
    const problems = files.filter((f) => f !== self).flatMap((f) => skipProblems(f, readFileSync(f, 'utf8')));
    assert.deepEqual(problems, []);
  });

  it('catches misplaced tests, .only and silent skips', () => {
    assert.match(placementProblem('scripts/x.test.mjs'), /belong/);
    assert.match(placementProblem('tests/x.test.mjs'), /belong/);
    assert.equal(placementProblem('components/forms/X.test.tsx'), null);
    assert.match(skipProblems('tests/unit/a.test.mjs', "it.only('x', () => {});").join(), /\.only/);
    assert.match(skipProblems('tests/unit/a.test.mjs', "it('x', { skip: !process.env.KEY }, () => {});").join(), /unexplained skip/);
    assert.deepEqual(skipProblems('tests/unit/a.test.mjs', 'scan(diff, { skip: /^x/ });'), [], 'an option named skip is not a test skip');
    assert.deepEqual(skipProblems('tests/e2e/a.spec.mjs', "test.skip(({ isMobile }) => isMobile, 'desktop only');"), []);
  });
});
