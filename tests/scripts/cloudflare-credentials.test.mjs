// Cloudflare credential isolation (T-034, specs/09 §2 and §7).
// The old repository-wide CLOUDFLARE_API_TOKEN reached every workflow on every branch, including pull-request
// code. These tests prove the replacement design from the workflow files themselves:
// - no workflow refers to the old token;
// - every Cloudflare secret is used only in an allow-listed workflow whose triggers a pull request can't start;
// - every Cloudflare token is used only in a job running in its own GitHub environment, and only from main;
// - credential-bearing jobs never check out, install or run pull-request code, never use npx, and upload with
//   --no-bundle from the lockfile-pinned Wrangler in tools/deploy;
// - the pull-request build job, which runs PR code, has no Cloudflare secret at all.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const DIR = '.github/workflows';
const workflows = readdirSync(DIR)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((name) => ({ name, text: readFileSync(join(DIR, name), 'utf8') }));
const byName = (n) => workflows.find((w) => w.name === n).text;

/** The `on:` block of a workflow. */
const triggersOf = (text) => text.split(/\n(?:permissions|env|concurrency|jobs):/)[0].split(/\non:\n/)[1] ?? '';
const triggerNames = (text) => [...triggersOf(text).matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);

/** Splits a workflow into jobs: [{ id, text }]. */
function jobsOf(text) {
  const body = text.split(/\njobs:\n/)[1] ?? '';
  return body
    .split(/\n(?= {2}[a-z][\w-]*:\n)/)
    .map((block) => ({ id: block.match(/^ {2}([a-z][\w-]*):/m)?.[1], text: block }))
    .filter((j) => j.id);
}

const CF_SECRET_RE = /secrets\.(CLOUDFLARE_[A-Z0-9_]+)/g;
const cfSecrets = (text) => [...new Set([...text.matchAll(CF_SECRET_RE)].map((m) => m[1]))];

// Each token lives only in its own environment. The non-production account ID may be repository-level.
const TOKEN_ENVIRONMENT = {
  CLOUDFLARE_PREVIEW_API_TOKEN: 'preview',
  CLOUDFLARE_TRIAL_API_TOKEN: 'trial',
  CLOUDFLARE_TRIAL_D1_TOKEN: 'trial', // T-124: updates the telemetry database
  CLOUDFLARE_PRODUCTION_API_TOKEN: 'production',
  CLOUDFLARE_PRODUCTION_ACCOUNT_ID: 'production',
};
// The only workflows allowed to use a Cloudflare secret, and the only triggers each may have.
const ALLOWED = {
  'deploy-preview.yml': ['workflow_run'],
  'cleanup-cloudflare-preview.yml': ['schedule', 'workflow_dispatch'],
  'deploy-test.yml': ['push', 'workflow_dispatch'],
  'deploy-production.yml': ['workflow_dispatch'],
};
const PR_TRIGGERS = ['pull_request', 'pull_request_target', 'pull_request_review', 'pull_request_review_comment', 'issue_comment', 'merge_group'];

const credentialJobs = () =>
  workflows.flatMap((w) => jobsOf(w.text).filter((j) => cfSecrets(j.text).length).map((j) => ({ workflow: w.name, ...j })));

describe('Cloudflare credentials never reach pull-request code (T-034)', () => {
  it('no workflow refers to the old repository-wide CLOUDFLARE_API_TOKEN', () => {
    for (const { name, text } of workflows) assert.doesNotMatch(text, /secrets\.CLOUDFLARE_API_TOKEN\b/, name);
  });

  it('no workflow a pull request can start has any Cloudflare secret', () => {
    for (const { name, text } of workflows) {
      const prTriggered = triggerNames(text).some((t) => PR_TRIGGERS.includes(t));
      if (prTriggered) assert.deepEqual(cfSecrets(text), [], `${name} runs for pull requests`);
    }
    assert.ok(triggerNames(byName('build-on-pass.yml')).includes('pull_request'), 'the PR build is checked by this test');
    assert.deepEqual(cfSecrets(byName('build-on-pass.yml')), []);
  });

  it('only the four deploy workflows use Cloudflare secrets, each with only its allowed triggers', () => {
    const users = workflows.filter((w) => cfSecrets(w.text).length).map((w) => w.name).sort();
    assert.deepEqual(users, Object.keys(ALLOWED).sort());
    for (const [name, allowed] of Object.entries(ALLOWED)) {
      const triggers = triggerNames(byName(name));
      assert.ok(triggers.length > 0, `${name} has triggers`);
      for (const t of triggers) assert.ok(allowed.includes(t), `${name}: trigger ${t} is not allowed`);
    }
    // A push trigger is main only (no other branch's copy of the workflow ever runs on push).
    assert.match(triggersOf(byName('deploy-test.yml')), /push:\n\s+branches: \[main\]\n/);
  });

  it('each Cloudflare token is used only in a job in its own environment, and only from main', () => {
    const jobs = credentialJobs();
    assert.ok(jobs.length >= 4, 'preview deploy, preview cleanup, trial deploy, production promotion');
    for (const job of jobs) {
      const label = `${job.workflow} → ${job.id}`;
      const env = job.text.match(/^ {4}environment: ([a-z]+)$/m)?.[1];
      assert.ok(env, `${label}: a job with a Cloudflare secret must declare a GitHub environment`);
      for (const secret of cfSecrets(job.text)) {
        if (secret === 'CLOUDFLARE_ACCOUNT_ID') {
          assert.notEqual(env, 'production', `${label}: production uses CLOUDFLARE_PRODUCTION_ACCOUNT_ID (separate account)`);
          continue;
        }
        assert.ok(secret in TOKEN_ENVIRONMENT, `${label}: unknown Cloudflare secret ${secret}`);
        assert.equal(env, TOKEN_ENVIRONMENT[secret], `${label}: ${secret} belongs in the ${TOKEN_ENVIRONMENT[secret]} environment`);
      }
      assert.match(job.text, /^ {4}if: .*github\.ref == 'refs\/heads\/main'/m, `${label}: runs only from main`);
    }
  });

  it('credential-bearing jobs never check out, install or run pull-request code', () => {
    const prRefs = /github\.head_ref|github\.event\.pull_request|github\.event\.workflow_run\.head_(sha|branch)|github\.event\.workflow_run\.pull_requests/;
    for (const job of credentialJobs()) {
      const label = `${job.workflow} → ${job.id}`;
      for (const checkout of job.text.split(/uses: actions\/checkout@/).slice(1)) {
        const withBlock = checkout.split(/\n\s+- (?:name|uses|run):/)[0];
        assert.doesNotMatch(withBlock, prRefs, `${label}: checks out pull-request code`);
        const ref = withBlock.match(/ref: (.+)/)?.[1];
        // Only production checks out a specific commit: the trial run's commit, validated to be on main first.
        if (ref) assert.equal(`${job.workflow}:${ref}`, 'deploy-production.yml:${{ steps.trial.outputs.sha }}', label);
      }
      assert.doesNotMatch(job.text, prRefs, `${label}: no pull-request values in a credential-bearing job`);
      assert.doesNotMatch(job.text, /\bnpx\b/, `${label}: npx fetches code at run time`);

      // The secret is only in the step that deploys (or cleans up), never in a step that installs or runs code.
      const steps = job.text.split(/\n(?= {6}- )/).slice(1);
      for (const step of steps.filter((s) => cfSecrets(s).length)) {
        assert.doesNotMatch(step, /\bnpm\b|pages functions build|actions\/checkout|download-artifact/, `${label}: a step with a Cloudflare secret only deploys`);
      }
      // The trial job builds and tests main's own code (main only, before the secret is used). No other
      // credential-bearing job runs npm scripts; installs come only from the pinned tools/deploy lockfile.
      if (job.workflow !== 'deploy-test.yml') assert.doesNotMatch(job.text, /npm (install|i|exec|run|test)\b/, `${label}: no npm scripts or installs`);
      for (const ci of job.text.match(/npm ci\b.*/g) ?? []) {
        if (job.workflow === 'deploy-test.yml' && ci.trim() === 'npm ci') continue;
        assert.match(ci, /^npm ci --prefix tools\/deploy --ignore-scripts\b/, `${label}: ${ci}`);
      }
    }
  });

  it('the preview deploy and cleanup check out only main\'s scripts, never functions or the PR', () => {
    for (const name of ['deploy-preview.yml', 'cleanup-cloudflare-preview.yml']) {
      const job = credentialJobs().find((j) => j.workflow === name);
      const sparse = job.text.match(/sparse-checkout: (?:\|\n((?: {12}\S+\n)+)|(\S+))/);
      assert.ok(sparse, `${name}: sparse checkout`);
      const paths = (sparse[1] ?? sparse[2]).split('\n').map((p) => p.trim()).filter(Boolean);
      for (const p of paths) assert.ok(['scripts', 'tools/deploy'].includes(p), `${name}: checks out ${p}`);
    }
  });

  it('preview cleanup keeps previews only for open same-repository, non-Dependabot PRs (a fork PR reusing a branch name keeps none)', () => {
    const list = byName('cleanup-cloudflare-preview.yml').split('- name: List the branches of open pull requests')[1].split('- name:')[0];
    assert.ok(list.includes('select(.head.repo.full_name == \\"$GITHUB_REPOSITORY\\"'), 'fork PRs are excluded');
    assert.ok(list.includes('.user.login != \\"dependabot[bot]\\"'), 'Dependabot PRs are excluded');
    assert.doesNotMatch(list, /--jq '\.\[\]\.head\.ref'/, 'not every open PR');
  });

  it('every Pages deploy uploads a pre-built bundle (--no-bundle) with the pinned Wrangler, and none creates a project', () => {
    let deploys = 0;
    for (const { name, text } of workflows) {
      assert.doesNotMatch(text, /pages project create/, `${name}: projects are created by the owner, never by a deploy`);
      for (const line of text.split('\n').filter((l) => /pages deploy\b/.test(l) && !/^\s*#/.test(l) && !l.includes('echo'))) {
        deploys += 1;
        assert.match(line, /"\$wrangler" pages deploy /, `${name}: ${line.trim()}`);
        assert.match(line, /--no-bundle/, `${name}: ${line.trim()}`);
      }
      if (/"\$wrangler" pages deploy/.test(text)) {
        assert.match(text, /wrangler="\$GITHUB_WORKSPACE\/tools\/deploy\/node_modules\/\.bin\/wrangler"/, name);
        assert.match(text, /cd "\$\(mktemp -d\)"|empty="\$\(mktemp -d\)"; cd "\$empty"/, `${name}: deploys from an empty folder`);
      }
    }
    assert.equal(deploys, 3, 'preview, trial and production');
  });

  it('pins the deploy toolchain exactly, with a lockfile, and Dependabot watches it', () => {
    const pkg = JSON.parse(readFileSync('tools/deploy/package.json', 'utf8'));
    const lock = JSON.parse(readFileSync('tools/deploy/package-lock.json', 'utf8'));
    assert.match(pkg.dependencies.wrangler, /^\d+\.\d+\.\d+$/, 'exact version');
    assert.equal(lock.packages['node_modules/wrangler'].version, pkg.dependencies.wrangler);
    assert.match(lock.packages['node_modules/wrangler'].integrity, /^sha512-/);
    for (const [name, entry] of Object.entries(lock.packages)) if (name) assert.ok(entry.integrity || entry.link, `${name} has an integrity hash`);
    assert.match(readFileSync('.github/dependabot.yml', 'utf8'), /directory: \/tools\/deploy\n/);
  });
});
