// Workflow-run `path` parsing in Deploy Preview and Deploy Production (T-034 review fix).
// GitHub's REST description (github/rest-api-description, `workflow-run.path`) documents the path as "the full path of
// the workflow", with examples ".github/workflows/build.yml@main" and "<owner>/<repo>/.github/workflows/ci.yml@main".
// Live runs of this repository (2,000 checked on 2026-12-05) return the bare ".github/workflows/<file>.yml". Both
// workflows must accept every documented form, or previews silently stop and promotions are refused. These tests run
// the helper functions exactly as written in the workflow files, under bash.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const REPO = 'kamilshah/mwt-website';
const read = (f) => readFileSync(`.github/workflows/${f}`, 'utf8');
const helpers = (text) => {
  const file = text.match(/^\s*(wf_file\(\) \{.*\})$/m)?.[1];
  const ref = text.match(/^\s*(wf_ref\(\) \{.*\})$/m)?.[1];
  assert.ok(file && ref, 'both helpers are defined on one line each');
  return `${file}\n${ref}`;
};
const preview = helpers(read('deploy-preview.yml'));
const production = helpers(read('deploy-production.yml'));
const run = (fns, call, path) =>
  execFileSync('bash', ['-c', `set -eu\n${fns}\n${call} "$1"`, 'test', path], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, GITHUB_REPOSITORY: REPO },
  });

describe('workflow-run path parsing', () => {
  it('is the same code in both workflows', () => {
    assert.equal(preview, production);
  });

  it('finds the workflow file in every documented and observed form, including PR refs', () => {
    const cases = [
      ['.github/workflows/build-on-pass.yml', '.github/workflows/build-on-pass.yml', ''],
      ['.github/workflows/build-on-pass.yml@refs/pull/107/merge', '.github/workflows/build-on-pass.yml', 'refs/pull/107/merge'],
      ['.github/workflows/build-on-pass.yml@refs/heads/security/cloudflare-credential-isolation', '.github/workflows/build-on-pass.yml', 'refs/heads/security/cloudflare-credential-isolation'],
      [`${REPO}/.github/workflows/build-on-pass.yml@refs/pull/107/merge`, '.github/workflows/build-on-pass.yml', 'refs/pull/107/merge'],
      ['.github/workflows/deploy-test.yml@main', '.github/workflows/deploy-test.yml', 'main'],
      [`${REPO}/.github/workflows/deploy-test.yml@refs/heads/main`, '.github/workflows/deploy-test.yml', 'refs/heads/main'],
    ];
    for (const [path, file, ref] of cases) {
      assert.equal(run(preview, 'wf_file', path), file, path);
      assert.equal(run(preview, 'wf_ref', path), ref, path);
    }
  });

  it('never turns another workflow, repository or file into a match', () => {
    const cases = [
      ['.github/workflows/ai-pr-reviewer.yml@refs/pull/107/merge', '.github/workflows/ai-pr-reviewer.yml'],
      ['someone/fork/.github/workflows/build-on-pass.yml@refs/heads/main', 'someone/fork/.github/workflows/build-on-pass.yml'],
      [`${REPO}-copy/.github/workflows/build-on-pass.yml`, `${REPO}-copy/.github/workflows/build-on-pass.yml`],
      ['.github/workflows/build-on-pass.yml.bak', '.github/workflows/build-on-pass.yml.bak'],
      ['dynamic/dependabot/dependabot-updates', 'dynamic/dependabot/dependabot-updates'],
      ['', ''],
    ];
    for (const [path, file] of cases) assert.equal(run(preview, 'wf_file', path), file, path);
  });

  it('uses the helpers in both checks, and production also requires main when a ref is named', () => {
    assert.match(read('deploy-preview.yml'), /\[ "\$\(wf_file "\$path"\)" = "\.github\/workflows\/build-on-pass\.yml" \] \|\| skip/);
    const prod = read('deploy-production.yml');
    assert.match(prod, /ref="\$\(wf_ref "\$path"\)"/);
    assert.match(prod, /\[ "\$\(wf_file "\$path"\)" != "\.github\/workflows\/deploy-test\.yml" \] \|\| \{ \[ -n "\$ref" \] && \[ "\$ref" != "main" \] && \[ "\$ref" != "refs\/heads\/main" \]; \}/);
    for (const text of [read('deploy-preview.yml'), prod]) assert.doesNotMatch(text, /"\$path" !?= "\.github/, 'no exact comparison of the raw path');
  });
});
