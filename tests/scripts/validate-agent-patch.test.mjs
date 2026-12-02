import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateFiles, validatePatch } from '../../scripts/validate-agent-patch.mjs';

const edit = (p) => `diff --git a/${p} b/${p}\nindex 1..2 100644\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n-a\n+b\n`;
const create = (p) => `diff --git a/${p} b/${p}\nnew file mode 100644\n--- /dev/null\n+++ b/${p}\n@@ -0,0 +1 @@\n+b\n`;

describe('validate-agent-patch', () => {
  it('accepts app edits for developer and fix profiles', () => {
    assert.deepEqual(validatePatch(edit('app/page.tsx'), 'developer'), []);
    assert.deepEqual(validatePatch(create('components/Footer.tsx'), 'fix'), []);
  });

  it('rejects specs, tests, workflows and package files for the developer', () => {
    for (const p of ['specs/03-requirements.md', 'tests/scripts/workflow-guardrails.test.mjs', '.github/workflows/x.yml', 'package.json']) {
      assert.notDeepEqual(validatePatch(edit(p), 'developer'), [], p);
    }
  });

  it('limits the tester to test files and never specs/', () => {
    assert.deepEqual(validatePatch(create('tests/unit/home.test.mjs'), 'tester'), []);
    assert.deepEqual(validatePatch(create('app/page.test.tsx'), 'tester'), []);
    assert.notDeepEqual(validatePatch(create('specs/home.test.tsx'), 'tester'), []);
    assert.notDeepEqual(validatePatch(create('.github/x.test.ts'), 'tester'), []);
    assert.notDeepEqual(validatePatch(edit('app/page.tsx'), 'tester'), []);
    assert.notDeepEqual(validatePatch(edit('tests/scripts/workflow-guardrails.test.mjs'), 'tester'), []);
  });

  it('checks ---/+++ paths, not just the diff --git header', () => {
    const sneaky = 'diff --git a/app/x.tsx b/app/x.tsx\n--- a/package.json\n+++ b/package.json\n@@ -1 +1 @@\n-a\n+b\n';
    assert.ok(validatePatch(sneaky, 'developer').some((e) => e.includes('package.json')));
  });

  it('rejects renames, symlinks, mode changes, binaries and traversal', () => {
    const rename = 'diff --git a/app/a.tsx b/app/b.tsx\nrename from app/a.tsx\nrename to app/b.tsx\n';
    const symlink = 'diff --git a/app/l b/app/l\nnew file mode 120000\n--- /dev/null\n+++ b/app/l\n@@ -0,0 +1 @@\n+../.github\n';
    const mode = 'diff --git a/app/a.sh b/app/a.sh\nold mode 100644\nnew mode 100755\n';
    const binary = 'diff --git a/public/x.png b/public/x.png\nGIT binary patch\n';
    for (const p of [rename, symlink, mode, binary, edit('app/../package.json')]) {
      assert.notDeepEqual(validatePatch(p, 'fix'), []);
    }
  });

  it('rejects patches with no diff header and unknown profiles', () => {
    assert.notDeepEqual(validatePatch('hello', 'fix'), []);
    assert.notDeepEqual(validatePatch(edit('app/page.tsx'), 'admin'), []);
  });

  it('lets the fixer change app code and agent tests, but never human-written tests', () => {
    assert.deepEqual(validateFiles(['app/page.tsx', 'app/page.agent.test.tsx', 'tests/unit/a.test.mjs'], 'fixer'), []);
    assert.notDeepEqual(validateFiles(['app/page.test.tsx'], 'fixer'), []);
    assert.notDeepEqual(validateFiles(['tests/scripts/workflow-guardrails.test.mjs'], 'fixer'), []);
    assert.notDeepEqual(validateFiles(['specs/03-requirements.md'], 'fixer'), []);
  });

  it('accepts a path if any profile in a comma list allows it', () => {
    assert.deepEqual(validateFiles(['app/page.tsx', 'tests/unit/a.test.mjs'], 'developer,tester'), []);
    assert.notDeepEqual(validateFiles(['specs/x.md'], 'developer,tester'), []);
  });

  it('validates working-tree file lists', () => {
    assert.deepEqual(validateFiles(['app/page.tsx'], 'fix'), []);
    assert.notDeepEqual(validateFiles(['app/page.tsx', 'package.json'], 'fix'), []);
  });
});
