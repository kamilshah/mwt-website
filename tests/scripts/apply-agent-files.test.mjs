import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parseResponse, planWrites } from '../../scripts/apply-agent-files.mjs';

function withRoot(fn) {
  const root = mkdtempSync(join(tmpdir(), 'mwt-agent-'));
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('apply-agent-files', () => {
  it('parses plain and fenced JSON', () => {
    assert.equal(parseResponse('{"files":[{"path":"app/a.tsx","content":"x"}]}').length, 1);
    assert.equal(parseResponse('```json\n{"files":[]}\n```').length, 0);
    assert.throws(() => parseResponse('diff --git a/x b/x'));
  });

  it('plans writes for allowed paths and rejects disallowed ones', () =>
    withRoot((root) => {
      const ok = planWrites([{ path: 'components/Footer.tsx', content: 'x' }], 'developer', { root });
      assert.deepEqual(ok.errors, []);
      assert.equal(ok.write[0].content, 'x\n');

      for (const p of ['specs/x.md', '.github/workflows/a.yml', 'package.json', 'app/../x.ts', 'scripts/a.mjs']) {
        assert.notDeepEqual(planWrites([{ path: p, content: 'x' }], 'developer', { root }).errors, [], p);
      }
    }));

  it('rejects malformed entries, oversized files and duplicates', () =>
    withRoot((root) => {
      assert.notDeepEqual(planWrites([{ path: 'app/a.tsx' }], 'fix', { root }).errors, []);
      assert.notDeepEqual(planWrites([{ path: 'app/a.tsx', content: 'x'.repeat(200_001) }], 'fix', { root }).errors, []);
      const dup = [{ path: 'app/a.tsx', content: 'x' }, { path: 'app/a.tsx', content: 'y' }];
      assert.notDeepEqual(planWrites(dup, 'fix', { root }).errors, []);
    }));

  it('refuses to write through a symlink', () =>
    withRoot((root) => {
      mkdirSync(join(root, 'elsewhere'));
      symlinkSync(join(root, 'elsewhere'), join(root, 'app'));
      assert.notDeepEqual(planWrites([{ path: 'app/a.tsx', content: 'x' }], 'fix', { root }).errors, []);
    }));

  it('stops the tester overwriting existing colocated tests, but allows tests/unit updates', () =>
    withRoot((root) => {
      mkdirSync(join(root, 'app'));
      mkdirSync(join(root, 'tests/unit'), { recursive: true });
      writeFileSync(join(root, 'app/page.test.tsx'), 'human test');
      writeFileSync(join(root, 'tests/unit/a.test.mjs'), 'old');
      const plan = planWrites(
        [
          { path: 'app/page.test.tsx', content: 'ai' },
          { path: 'app/page.agent.test.tsx', content: 'ai' },
          { path: 'tests/unit/a.test.mjs', content: 'new' },
        ],
        'tester',
        { root },
      );
      assert.deepEqual(plan.errors, []);
      assert.deepEqual(plan.skipped, ['app/page.test.tsx']);
      assert.deepEqual(plan.write.map((f) => f.path), ['app/page.agent.test.tsx', 'tests/unit/a.test.mjs']);
    }));
});
