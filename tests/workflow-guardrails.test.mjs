import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const POSTCODE_RE =
  /(^|[^A-Za-z0-9])([A-PR-UWYZ][0-9]{1,2}|[A-PR-UWYZ][A-HK-Y][0-9]{1,2}|[A-PR-UWYZ][0-9][A-HJKSTUW]|[A-PR-UWYZ][A-HK-Y][0-9][ABEHMNPRVWXY])[ \t]+[0-9][ABD-HJLNP-UW-Z]{2}([^A-Za-z0-9]|$)/;

const ADDR_TERMS_RE =
  /\b(street|road|lane|avenue|drive|close|way|place|court|terrace|house|flat|marlborough)\b/i;

const ALLOWED_PREFIXES = ['app/', 'components/', 'pages/', 'src/', 'specs/', 'public/'];
const BLOCKED_EXACT = new Set([
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
]);

function scanAddedLines(diffText) {
  const added = diffText
    .split(/\r?\n/)
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => line.slice(1));

  return {
    postcodes: added.filter((line) => POSTCODE_RE.test(line)),
    addrTerms: added.filter((line) => ADDR_TERMS_RE.test(line)),
  };
}

function validatePatchHeaders(patchText) {
  const headers = [...patchText.matchAll(/^diff --git a\/(.+?) b\/(.+?)$/gm)];
  if (headers.length === 0) {
    throw new Error('No valid diff --git headers found.');
  }

  return headers.map((match) => {
    const aPath = match[1];
    const bPath = match[2];

    if (aPath !== bPath) {
      throw new Error(`Rename or path mismatch not allowed: ${aPath} -> ${bPath}`);
    }
    if (aPath.split('/').includes('..') || aPath.startsWith('/') || aPath.includes('\\')) {
      throw new Error(`Invalid path traversal or separator: ${aPath}`);
    }
    if (BLOCKED_EXACT.has(aPath) || aPath.startsWith('.github/')) {
      throw new Error(`Blocked path: ${aPath}`);
    }
    if (!ALLOWED_PREFIXES.some((prefix) => aPath.startsWith(prefix))) {
      throw new Error(`Path outside allowlist: ${aPath}`);
    }

    return aPath;
  });
}

describe('Workflow guardrails', () => {
  it('detects UK postcodes on added lines and ignores benign tokens', () => {
    const diff = [
      "+const charityNumber = '1147907';",
      "+const actionRef = 'actions/checkout@v6';",
      "+const sampleCode = 'SW1A 1AA';",
      "-const oldCode = 'EC1A 1BB';",
    ].join('\n');

    const { postcodes } = scanAddedLines(diff);
    assert.deepEqual(postcodes, ["const sampleCode = 'SW1A 1AA';"]);
  });

  it('detects address terms only on added lines', () => {
    const baseDiff = [
      "-const removedAddress = '10 Downing Street';",
      " const contextLine = 'Baker Street';",
      "+const contactEmail = 'info@mercywelfaretrust.org';",
      "+const note = 'Email only contact';",
    ].join('\n');

    assert.deepEqual(scanAddedLines(baseDiff).addrTerms, []);

    const diffWithTerm = `${baseDiff}\n+const line = 'Oak Lane';`;
    assert.deepEqual(scanAddedLines(diffWithTerm).addrTerms, ["const line = 'Oak Lane';"]);
  });

  it('allows valid source and spec paths in patch headers', () => {
    const patch = [
      'diff --git a/src/app/page.tsx b/src/app/page.tsx',
      '--- a/src/app/page.tsx',
      '+++ b/src/app/page.tsx',
      'diff --git a/specs/01-site-architecture.md b/specs/01-site-architecture.md',
      '--- a/specs/01-site-architecture.md',
      '+++ b/specs/01-site-architecture.md',
    ].join('\n');

    assert.deepEqual(validatePatchHeaders(patch), [
      'src/app/page.tsx',
      'specs/01-site-architecture.md',
    ]);
  });

  it('rejects blocked, traversal, rename, and unlisted paths', () => {
    const badPatches = [
      'diff --git a/.github/workflows/ai-pr-reviewer.yml b/.github/workflows/ai-pr-reviewer.yml',
      'diff --git a/package.json b/package.json',
      'diff --git a/src/../../secret.txt b/src/../../secret.txt',
      'diff --git a/src/old.ts b/src/new.ts',
      'diff --git a/scripts/deploy.sh b/scripts/deploy.sh',
    ];

    for (const badPatch of badPatches) {
      assert.throws(() => validatePatchHeaders(badPatch), Error);
    }
  });
});
