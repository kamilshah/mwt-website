// T-030: the documents AI agents build from must match the code.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fundCountProblems, fundTableMismatch, lint, missingPaths, missingTreeEntries, retiredFacts, taskStatusProblems } from '../../scripts/spec-lint.mjs';

describe('spec lint rules', () => {
  it('flags repository paths that do not exist, unless marked planned', () => {
    assert.equal(missingPaths('See `lib/content/catalog.ts` and `lib/nope/missing.ts`.').length, 1);
    assert.equal(missingPaths('Planned: `lib/nope/missing.ts` (planned, not built).').length, 0);
    assert.equal(missingPaths('Owner is `[TBD]` for `lib/nope/missing.ts`.').length, 0);
    assert.equal(missingPaths('Build output goes to `public/img/` and `dist/`.', '/nonexistent-root').length, 0, 'generated folders are not checked');
  });

  it('checks directory trees, including unclosed code blocks', () => {
    const tree = '```text\napp/\n├── page.tsx\n├── ghost/page.tsx\n```\n';
    assert.deepEqual(missingTreeEntries(tree).map((p) => p.message), ['tree entry does not exist: app/ghost/page.tsx']);
    assert.match(missingTreeEntries('```text\napp/\n├── page.tsx\n## 6. Next section\n').map((p) => p.message).join(), /not closed/);
  });

  it('allows retired facts only where the text says they were retired', () => {
    assert.equal(retiredFacts('Funds include Qurbani – Goat / Sheep.', 'specs/01.md').length, 1);
    assert.equal(retiredFacts('Qurbani items are removed.', 'specs/04.md').length, 0);
    assert.equal(retiredFacts('Ramadan 2026 is a fund.', 'specs/00-existing-site-content.md').length, 0, 'old-site record is exempt');
  });

  it('requires the 04 fund table to match content/funds.json', () => {
    const table = '| Zakat | `zakat` | x |\n| Extra | `extra` | x |\n';
    const msgs = fundTableMismatch(table, [{ name: 'Zakat', slug: 'zakat' }, { name: 'Sadaqah', slug: 'sadaqah' }]).map((p) => p.message);
    assert.equal(msgs.length, 2);
  });

  it('requires a fund count written in words to match content/funds.json (#113)', () => {
    assert.deepEqual(fundCountProblems('The 12 canonical funds.\nLists 13 funds.\nThe 13 current funds.', 13), [
      { line: 1, message: 'says 12 canonical funds, but content/funds.json has 13' },
    ]);
    assert.deepEqual(fundCountProblems('The old site had 15 funds before Qurbani was removed.', 13), [], 'historic context is allowed');
    assert.equal(fundCountProblems('The 12 canonical funds. Qurbani items are removed.', 13).length, 1, 'mentioning a removal is not history');
    assert.deepEqual(fundCountProblems('It had 12 funds.', 13, 'specs/00-existing-site-content.md'), [], 'the old-site record is exempt');
  });

  it('requires recognised task statuses', () => {
    assert.equal(taskStatusProblems('| T-001 | a | b | | | Done (2026) |').length, 0);
    assert.equal(taskStatusProblems('| T-002 | a | b | | | Maybe |').length, 1);
  });
});

describe('the repository', () => {
  it('has specs, AGENTS.md, skills and docs that match the code', () => {
    const problems = lint();
    assert.deepEqual(problems.map((p) => `${p.file}:${p.line} ${p.message}`), []);
  });
});
