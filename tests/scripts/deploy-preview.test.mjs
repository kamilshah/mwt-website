// PR previews without exposing a Cloudflare credential to pull-request code (T-034, specs/09 §1 and §2).
// Build on Pass builds the PR with no secrets and keeps "preview-site"; Deploy Preview (main's copy, via
// workflow_run) checks where it came from with GitHub's API, verifies it, and uploads it with the preview token.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const yaml = readFileSync('.github/workflows/deploy-preview.yml', 'utf8');
const bop = readFileSync('.github/workflows/build-on-pass.yml', 'utf8');
const on = yaml.split('\npermissions:')[0];
const checkJob = yaml.slice(yaml.indexOf('\n  check:\n'), yaml.indexOf('\n  deploy:\n'));
const deployJob = yaml.slice(yaml.indexOf('\n  deploy:\n'));
const SAME_REPO_PR = "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.user.login != 'dependabot[bot]'";

describe('Deploy Preview workflow', () => {
  it('runs only from main\'s copy, after Build on Pass finishes (workflow_run), never on a pull request', () => {
    assert.match(on, /on:\n {2}workflow_run:\n {4}workflows: \["Build on Pass"\]\n {4}types: \[completed\]\n$/);
    assert.match(yaml, /\npermissions: \{\}\n/, 'no default permissions');
    assert.match(yaml, /group: deploy-preview-\$\{\{ github\.event\.workflow_run\.head_repository\.full_name \}\}-\$\{\{ github\.event\.workflow_run\.head_branch \}\}\n/, 'a fork branch of the same name cannot cancel a preview');
  });

  it('checks the run\'s workflow, event, result and repository with GitHub\'s API, not the event payload', () => {
    assert.match(checkJob, /if: github\.event\.workflow_run\.event == 'pull_request' && github\.event\.workflow_run\.conclusion == 'success'/);
    assert.match(checkJob, /gh api "repos\/\$GITHUB_REPOSITORY\/actions\/runs\/\$RUN_ID"/);
    assert.match(checkJob, /\[ "\$\(wf_file "\$path"\)" = "\.github\/workflows\/build-on-pass\.yml" \]/, 'the workflow file, not just its name');
    assert.match(checkJob, /\[ "\$event" = "pull_request" \]/);
    assert.match(checkJob, /\[ "\$conclusion" = "success" \]/);
    assert.match(checkJob, /\[ "\$repo" = "\$GITHUB_REPOSITORY" \]/, 'no forks');
    assert.doesNotMatch(checkJob, /secrets\./, 'the check job has no secrets');
  });

  it('checks the commit is the head of exactly one open same-repository PR into main', () => {
    assert.match(checkJob, /\$\{#sha\}" -eq 40/);
    assert.match(checkJob, /commits\/\$sha\/pulls/);
    for (const cond of ['.state == \\"open\\"', '.base.ref == \\"main\\"', '.head.sha == \\"$sha\\"', '.head.repo.full_name == \\"$GITHUB_REPOSITORY\\"', '.user.login != \\"dependabot[bot]\\"'])
      assert.ok(checkJob.includes(cond), cond);
    assert.match(checkJob, /jq length <<< "\$prs"\)" = "1"/);
    assert.match(checkJob, /\^\[A-Za-z0-9\]\[A-Za-z0-9\._\/-\]\{0,99\}\$/, 'only plain branch names become preview addresses');
  });

  it('deploys only after the check, from main, in the preview environment, with the preview-only token', () => {
    assert.match(deployJob, /needs: check\n/);
    assert.match(deployJob, /if: needs\.check\.outputs\.deploy == 'true' && github\.ref == 'refs\/heads\/main'/);
    assert.match(deployJob, /\n {4}environment: preview\n/);
    assert.match(deployJob, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_PREVIEW_API_TOKEN \}\}/);
    assert.doesNotMatch(yaml, /CLOUDFLARE_(TRIAL|PRODUCTION)_|secrets\.CLOUDFLARE_API_TOKEN\b/);
  });

  it('never checks out or runs pull-request code: main\'s scripts and the pinned toolchain only', () => {
    assert.match(deployJob, /sparse-checkout: \|\n\s+scripts\n\s+tools\/deploy\n\n/);
    assert.doesNotMatch(deployJob, /\n\s+ref: /, 'the default (main) checkout');
    assert.match(deployJob, /npm ci --prefix tools\/deploy --ignore-scripts/);
    assert.doesNotMatch(yaml, /\bnpx\b|npm (install|run|test|exec)\b|pages functions build|unzip/);
  });

  it('downloads the artifact outside the workspace, verifies every file and the bundle, then uploads it unchanged', () => {
    assert.match(deployJob, /name: preview-site\n\s+path: \$\{\{ runner\.temp \}\}\/preview-site\n\s+run-id: \$\{\{ needs\.check\.outputs\.run_id \}\}/);
    const verify = deployJob.indexOf('node scripts/site-artifact.mjs verify --dir "$SITE" --commit "$SHA" --run "$RUN_ID" --require-bundle');
    const deploy = deployJob.indexOf('"$wrangler" pages deploy');
    assert.ok(verify > 0 && deploy > verify, 'verify, then deploy');
    assert.match(deployJob, /"\$wrangler" pages deploy "\$SITE\/dist" --project-name="\$PROJECT" --branch="\$BRANCH_NAME" --commit-hash="\$SHA" --no-bundle/);
    assert.match(deployJob, /empty="\$\(mktemp -d\)"; cd "\$empty"/);
    assert.match(deployJob, /PROJECT: mwt-website-preview\n/);
  });

  it('passes every value to the shell through the environment', () => {
    assert.match(deployJob, /BRANCH_NAME: \$\{\{ needs\.check\.outputs\.branch \}\}/);
    // Each run script: the `run:` line plus the lines indented deeper than it.
    const lines = yaml.split('\n');
    let scripts = 0;
    lines.forEach((line, i) => {
      const m = line.match(/^(\s+)(?:- )?run: (.*)$/);
      if (!m) return;
      scripts += 1;
      const body = [m[2]];
      for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > m[1].length); j += 1) body.push(lines[j]);
      assert.ok(!body.join('\n').includes('${{'), `no expressions inside the run script at line ${i + 1}`);
    });
    assert.ok(scripts >= 5);
  });
});

describe('Build on Pass packages the preview with no secrets', () => {
  it('has no deploy job and no Cloudflare secret', () => {
    assert.doesNotMatch(bop, /deploy-preview-comment|secrets\.CLOUDFLARE|pages deploy/);
  });

  it('bundles the Functions, scans, records and keeps "preview-site" for same-repository, non-Dependabot PRs', () => {
    const steps = ['Build the Pages Functions bundle (preview)', 'Record the preview build', 'Keep the preview build for Deploy Preview'];
    let last = 0;
    for (const name of steps) {
      const at = bop.indexOf(`- name: ${name}\n`);
      assert.ok(at > last, `${name} (in order)`);
      assert.ok(bop.slice(at).split('\n')[1].includes(SAME_REPO_PR), `${name} runs only for same-repository, non-Dependabot PRs`);
      last = at;
    }
    assert.match(bop, /pages functions build functions --outdir dist\/_worker\.js --output-routes-path dist\/_routes\.json\n\s+node scripts\/privacy-scan\.mjs dist/);
    assert.match(bop, /record --dir preview-site --commit "\$PR_HEAD_SHA" --run "\$GITHUB_RUN_ID"/);
    assert.match(bop, /PR_HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
    assert.match(bop, /name: preview-site\n\s+path: preview-site\n/);
  });
});
