// Guardrail tests for the CI workflows and the shared privacy / patch-validation code.
// AI agents are not allowed to modify this file (see scripts/validate-agent-patch.mjs).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { scanLine } from '../../scripts/lib/privacy-patterns.mjs';
import { SAMPLE_LOOKALIKE_EMAIL, SAMPLE_POSTCODE, SAMPLE_STREET_ADDRESS } from '../helpers/privacy-samples.mjs';
import { validatePatch } from '../../scripts/validate-agent-patch.mjs';

const WORKFLOW_DIR = join(process.cwd(), '.github', 'workflows');
const workflows = readdirSync(WORKFLOW_DIR)
  .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
  .map((f) => ({ name: f, text: readFileSync(join(WORKFLOW_DIR, f), 'utf8') }));

/** Extracts the bodies of `run: |` blocks (roughly) so we can check what reaches the shell. */
function runBlocks(text) {
  const blocks = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/^(\s*)(?:- )?run: (.*)$/);
    if (!m) continue;
    if (m[2].trim() !== '|') {
      blocks.push(m[2]);
      continue;
    }
    const indent = m[1].length;
    const body = [];
    for (i += 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.trim() && line.search(/\S/) <= indent) {
        i -= 1;
        break;
      }
      body.push(line);
    }
    blocks.push(body.join('\n'));
  }
  return blocks;
}

describe('privacy patterns', () => {
  it('detects UK postcodes and ignores benign tokens', () => {
    assert.deepEqual(scanLine(`const sampleCode = '${SAMPLE_POSTCODE}';`), ['postcode']);
    assert.deepEqual(scanLine("const charityNumber = '1147907';"), []);
    assert.deepEqual(scanLine("uses: actions/checkout@v6"), []);
  });

  it('flags numbered street addresses but not everyday words', () => {
    assert.deepEqual(scanLine(SAMPLE_STREET_ADDRESS), ['street-address']);
    assert.deepEqual(scanLine('Upload the preview to Google Drive'), []);
    assert.deepEqual(scanLine('Close the modal; that is the way'), []);
  });

  it('flags any email other than the public address', () => {
    assert.deepEqual(scanLine('info@mercywelfaretrust.com'), []);
    assert.deepEqual(scanLine(SAMPLE_LOOKALIKE_EMAIL), ['email']);
  });
});

describe('agent patch validation', () => {
  it('allows app paths and rejects specs, workflows, package files and renames', () => {
    const edit = (p) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n`;
    assert.deepEqual(validatePatch(edit('app/page.tsx'), 'fix'), []);
    for (const p of ['specs/01-site-architecture.md', '.github/workflows/ai-pr-reviewer.yml', 'package.json', 'scripts/deploy.sh', 'app/../../secret.txt']) {
      assert.notDeepEqual(validatePatch(edit(p), 'fix'), [], p);
    }
    assert.notDeepEqual(validatePatch('diff --git a/app/old.ts b/app/new.ts\n', 'fix'), []);
  });
});

describe('workflow hardening', () => {
  it('pins every third-party action to a full commit SHA', () => {
    for (const { name, text } of workflows) {
      for (const m of text.matchAll(/^\s*(?:- )?uses:\s*([^\s#]+)/gm)) {
        const ref = m[1];
        if (ref.startsWith('./')) continue;
        assert.match(ref, /@[0-9a-f]{40}$/, `${name}: ${ref} is not pinned to a SHA`);
      }
    }
  });

  it('never interpolates attacker-controllable values directly into run scripts', () => {
    const risky = [
      'github.head_ref',
      'github.event.pull_request.title',
      'github.event.pull_request.body',
      'github.event.comment.body',
      'github.event.issue.title',
      'github.event.issue.body',
      'github.event.workflow_run.head_branch',
      'inputs.',
    ];
    for (const { name, text } of workflows) {
      for (const block of runBlocks(text)) {
        for (const r of risky) {
          assert.ok(!block.includes(`\${{ ${r}`), `${name}: "${r}" is used inside a run block; pass it via env`);
        }
      }
    }
  });

  it('never gives a secret to a job run for a pull request from a fork (public repository)', () => {
    const guard = /head\.repo\.full_name == github\.repository|head\.repo\.fork != true/;
    for (const { name, text } of workflows) {
      const on = text.split(/\n(?:permissions|env|concurrency|jobs):/)[0];
      if (/^\s+pull_request_target:/m.test(on)) assert.fail(`${name}: pull_request_target is not allowed`);
      if (!/^\s+pull_request:/m.test(on)) continue;
      const jobs = text.split(/\njobs:\n/)[1].split(/\n(?=  [a-z][\w-]*:\n)/);
      for (const job of jobs) {
        const [head, ...steps] = job.split(/\n(?=      - )/);
        const jobGuarded = guard.test(head);
        for (const step of steps) {
          const secrets = [...step.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]).filter((s) => s !== 'GITHUB_TOKEN');
          if (!secrets.length) continue;
          assert.ok(jobGuarded || guard.test(step), `${name} (${head.trim().split('\n')[0]}): ${secrets.join(', ')} used without a same-repository check`);
        }
      }
    }
  });

  it('does not leave the checkout token in .git/config for jobs that run repository code', () => {
    for (const { name, text } of workflows) {
      const checkouts = text.split(/uses: actions\/checkout@/).slice(1);
      for (const c of checkouts) {
        const withBlock = c.split(/\n\s+- (?:name|uses|run):/)[0];
        assert.match(withBlock, /persist-credentials: false/, `${name}: checkout without persist-credentials: false`);
      }
    }
  });

  it('writes AI output only through apply-agent-files and re-checks the working tree', () => {
    for (const file of ['agent-dev-tester.yml', 'agent-review-fix.yml', 'ai-comment-responder.yml']) {
      const { text } = workflows.find((w) => w.name === file);
      const writes = (text.match(/apply-agent-files\.mjs (developer|tester|fix) /g) ?? []).length;
      const checks = (text.match(/validate-agent-patch\.mjs worktree /g) ?? []).length;
      assert.ok(writes > 0, `${file}: expected apply-agent-files.mjs`);
      assert.ok(checks >= writes, `${file}: every apply-agent-files.mjs needs a worktree check`);
      // Model output must never go to `git apply` (only git-generated patches may).
      assert.ok(!/--recount/.test(text), `${file}: model output must not be passed to git apply`);
      assert.ok(
        /gemini-generate\.mjs --json-files/.test(text) || /scripts\/agent-generate\.sh /.test(text),
        `${file}: ask the model for JSON files (gemini-generate --json-files or agent-generate.sh)`,
      );
    }
  });

  it('uses Claude for the agents, and jobs that run AI-written code never see a secret', () => {
    const { text } = workflows.find((w) => w.name === 'agent-dev-tester.yml');
    assert.ok((text.match(/scripts\/agent-generate\.sh /g) ?? []).length >= 2);
    assert.match(text, /AI_PROVIDER: \$\{\{ vars\.AI_PROVIDER \|\| vars\.AGENT_PROVIDER \|\| 'gemini' \}\}/, 'Gemini is the default provider');
    const job = (name) => {
      const m = text.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|$)`));
      assert.ok(m, `job ${name} not found`);
      return m[1];
    };
    for (const name of ['test', 'retest']) {
      assert.ok(!/ANTHROPIC_API_KEY|secrets\./.test(job(name)), `${name} job must have no secrets`);
      assert.match(job(name), /contents: read/);
    }
    // The fixer may never touch human-written tests, specs, scripts or CI.
    assert.match(job('fix'), /apply-agent-files\.mjs fixer /);
    assert.match(job('fix'), /validate-agent-patch\.mjs worktree fixer/);
    assert.ok(!/contents: write/.test(job('fix')), 'fix job must not have a write token');
    // A test fix is only pushed after the retest passed.
    assert.match(job('push'), /needs\.retest\.result == 'success'/);
  });

  it('keeps the Dev & Tester agent paused: manual runs only', () => {
    const { text } = workflows.find((w) => w.name === 'agent-dev-tester.yml');
    const on = text.split(/\n(?:permissions|env|concurrency|jobs):/)[0];
    assert.match(on, /workflow_dispatch:/);
    assert.ok(!/^\s+(pull_request|workflow_run|push|schedule):/m.test(on), 'only workflow_dispatch may trigger it');
  });

  it('does not push from the AI spell check', () => {
    const { text } = workflows.find((w) => w.name === 'build-on-pass.yml');
    const job = text.slice(text.indexOf('\n  ai-spellcheck:\n'));
    assert.ok(job.length > 1, 'ai-spellcheck job exists');
    assert.ok(!/git push/.test(job));
    assert.ok(!/contents:\s*write/.test(job));
  });

  it('reviews a PR with the base branch\'s reviewer, never the PR\'s own copy', () => {
    const { text } = workflows.find((w) => w.name === 'ai-pr-reviewer.yml');
    assert.match(text, /path: \.review-base/);
    assert.match(text, /ref: \$\{\{ steps\.pr\.outputs\.base_ref \}\}/);
    assert.match(text, /cd \.review-base && .*node scripts\/ai-review\.mjs/);
    assert.match(text, /node \.review-base\/scripts\/privacy-scan-diff\.mjs/);
    assert.ok(!/^\s+(ADDRESS_FINDINGS=\S+ )?node scripts\/ai-review\.mjs/m.test(text), 'no review run from the PR checkout');
  });

  it('escalates PRs that change the reviewer or the agents\' rules', () => {
    const { text } = workflows.find((w) => w.name === 'agent-gatekeeper.yml');
    const re = new RegExp(text.match(/SENSITIVE_PATHS='([^']+)'/)[1], 'i');
    for (const f of ['scripts/ai-review.mjs', 'tests/scripts/ai-review.test.mjs', 'scripts/spec-lint.mjs', 'scripts/ai-spellcheck.mjs', 'tests/scripts/dependencies.test.mjs', 'AGENTS.md', 'GEMINI.md', 'scripts/lib/privacy-patterns.mjs', '.github/workflows/x.yml', 'package.json'])
      assert.ok(re.test(f), f);
    assert.ok(!re.test('app/page.tsx'));
    assert.doesNotMatch(text, /needs-human|needs human label/i, 'gatekeeper must not create or depend on a human-review label');
    assert.match(text, /Merge Gatekeeper blocked this PR/);
  });

  it('no workflow creates, applies or waits for the retired needs-human label or NEEDS_HUMAN verdict', () => {
    for (const { name, text } of workflows) assert.doesNotMatch(text, /needs-human|NEEDS_HUMAN/i, name);
  });

  it('workflows only compare against verdicts that ai-review.mjs can return', () => {
    const script = readFileSync(new URL('../../scripts/ai-review.mjs', import.meta.url), 'utf8');
    const icons = script.match(/const icon = \{([^}]+)\}\[decision\.verdict\]/);
    assert.ok(icons, 'verdict icon table found');
    const verdicts = [...icons[1].matchAll(/([A-Z_]+):/g)].map((m) => m[1]);
    assert.ok(verdicts.includes('BLOCKED'));
    const used = workflows.flatMap(({ name, text }) =>
      [...text.matchAll(/(?:verdict\.txt\)"\s*!?=\s*"|verdict:)([A-Z_]{3,})/g)].map((m) => [name, m[1]]),
    );
    assert.ok(used.length > 0, 'at least one workflow reads a verdict');
    for (const [name, verdict] of used) assert.ok(verdicts.includes(verdict), `${name}: ${verdict}`);
  });
});

// T-059: GitHub Actions minutes are billed once the repository is private.
describe('CI minutes (T-059)', () => {
  const bop = workflows.find((w) => w.name === 'build-on-pass.yml').text;
  const job = (name) => {
    const start = bop.indexOf(`\n  ${name}:\n`);
    assert.ok(start > 0, `job ${name} exists`);
    return bop.slice(start, bop.indexOf('steps:', start));
  };

  it('gives every job a time limit', () => {
    for (const { name, text } of workflows) {
      const runsOn = (text.match(/^\s+runs-on:/gm) ?? []).length;
      const limits = (text.match(/^\s+timeout-minutes: \d+$/gm) ?? []).length;
      assert.equal(limits, runsOn, `${name}: every job needs timeout-minutes`);
    }
  });

  it('skips the build (and so e2e, the preview and Lighthouse) for docs-only PRs', () => {
    assert.match(job('build'), /if: needs\.verify\.outputs\.site == 'true'/);
    for (const name of ['e2e', 'report']) assert.match(job(name), /needs: (build|\[verify, build\])/, name);
    // The preview build steps sit in the build job, so docs-only PRs (no build) get no preview either.
    const buildJob = bop.split('\n  build:\n')[1].split(/\n  [a-z][\w-]*:\n/)[0];
    assert.match(buildJob, /- name: Build the Pages Functions bundle \(preview\)/);
    assert.match(job('report'), /needs\.verify\.outputs\.ui == 'true'/);
    assert.match(bop, /grep -qvE '\^\(specs\/\|docs\/\|/, 'only docs paths count as docs');
  });

  it('runs the AI spell check only when CSpell failed', () => {
    assert.match(job('ai-spellcheck'), /needs\.verify\.outputs\.spell_failed == 'true'/);
  });

  it('caches the Playwright browser', () => {
    assert.match(bop, /path: ~\/\.cache\/ms-playwright/);
  });

  it('has no duplicate test or spelling workflows, and the gatekeeper waits only for the last ones', () => {
    for (const gone of ['unit-tests.yml', 'ai-spellcheck.yml']) assert.ok(!workflows.some((w) => w.name === gone), gone);
    const gate = workflows.find((w) => w.name === 'agent-gatekeeper.yml').text;
    const list = gate.match(/workflows:\n((?:\s+- "[^"]+"\n)+)/)[1];
    assert.deepEqual([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]), ['Build on Pass', 'AI PR Reviewer']);
  });
});
