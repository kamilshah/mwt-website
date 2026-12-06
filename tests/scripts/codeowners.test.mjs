// T-078 (#125): the paths the deploy and credential guarantees depend on need the owner's review
// (`.github/CODEOWNERS`, `specs/09` §7). Removing or weakening an entry must fail here.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const OWNER = '@kamilshah';
const entries = new Map(
  readFileSync('.github/CODEOWNERS', 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const [pattern, ...owners] = l.split(/\s+/);
      return [pattern, owners];
    }),
);

// CI, scripts, server code, headers, editor config, agent rules and dependencies (09 §7), plus, from T-078,
// the pinned deploy toolchain, the guardrail tests, npm and Wrangler configuration, and the build configuration.
const REQUIRED = [
  '/.github/', '/scripts/', '/functions/', '/integrations/', '/lib/giftaid/', '/lib/contact/', '/public/_headers',
  '/public/admin/', '/AGENTS.md', '/GEMINI.md', '/CLAUDE.md', '/SECURITY.md', '/specs/constitution.md',
  '/package.json', '/package-lock.json',
  '/tools/', '/tests/scripts/', '/.npmrc', '/wrangler.*', '/next.config.ts',
];

describe('CODEOWNERS covers the paths the deploy guarantees depend on (T-078)', () => {
  it('names the owner for every required path', () => {
    for (const path of REQUIRED) {
      assert.ok(entries.has(path), `missing ${path}`);
      assert.deepEqual(entries.get(path), [OWNER], path);
    }
  });

  it('has no entry that would override them with another owner or none', () => {
    // CODEOWNERS uses the last matching line, so a later broad pattern without the owner would undo the above.
    for (const [pattern, owners] of entries) assert.deepEqual(owners, [OWNER], pattern);
  });
});
