// Production releases (specs/09 §2, decided 2026-12-05): manual promotion of a build already tested on the
// trial site, approved through the "production" GitHub environment, never automatic and never rebuilt. The
// promoted artifact includes the Pages Functions bundle built once by the trial run (T-034 security fix): this
// workflow neither checks out functions/ nor bundles anything, and uploads with --no-bundle.
// The behaviour of the artifact check itself is tested in tests/scripts/site-artifact.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const yaml = readFileSync('.github/workflows/deploy-production.yml', 'utf8');
const on = yaml.split('\npermissions:')[0];
const steps = yaml.slice(yaml.indexOf('    steps:'));
const deployStep = steps.slice(steps.indexOf('- name: Deploy to Cloudflare Pages (production)'));

describe('Deploy Production workflow', () => {
  it('runs only by hand, never on a push, pull request, schedule or another workflow', () => {
    assert.match(on, /workflow_dispatch:/);
    assert.ok(!/^\s+(push|pull_request|pull_request_target|schedule|workflow_run):/m.test(on), 'only workflow_dispatch');
    assert.match(on, /trial_run_id:\n[\s\S]*?required: true/);
  });

  it('needs the production environment (human approval), stays off until switched on, and runs only from main', () => {
    assert.match(yaml, /environment: production\n/);
    assert.match(yaml, /if: vars\.PRODUCTION_DEPLOY_ENABLED == 'true' && github\.ref == 'refs\/heads\/main'\n/);
  });

  it('accepts only this repository\'s own trial runs, started by a push or by hand, for a commit on main', () => {
    assert.match(steps, /"\$repo" != "\$GITHUB_REPOSITORY"/);
    assert.match(steps, /"\$event" != "push" \] && \[ "\$event" != "workflow_dispatch"/);
    assert.match(steps, /compare\/\$sha\.\.\.main" --jq \.status/);
    assert.match(steps, /"\$status" != "ahead" \] && \[ "\$status" != "identical"/);
    assert.match(steps, /\*\[!0-9a-f\]\*/, 'the commit ID is checked before use');
    assert.match(steps, /\$\{#sha\}" -eq 40/, 'a full commit ID');
  });

  it('never builds: it deploys the trial run\'s artifact after checking where it came from', () => {
    for (const build of ['npm run build', 'next build', 'npm test', 'npm install', 'npx', 'pages functions build', 'esbuild'])
      assert.ok(!steps.includes(build), `no "${build}" in a promotion`);
    assert.deepEqual(steps.match(/npm ci\b.*/g), ['npm ci --prefix tools/deploy --ignore-scripts --no-audit --no-fund'], 'only the pinned deploy toolchain is installed');
    assert.match(steps, /actions\/download-artifact@[0-9a-f]{40} # v/);
    assert.match(steps, /run-id: \$\{\{ inputs\.trial_run_id \}\}/);
    assert.match(steps, /\[!0-9\]/, 'the run ID must be numeric');
    assert.match(steps, /\[ "\$\(wf_file "\$path"\)" != "\.github\/workflows\/deploy-test\.yml" \]/);
    assert.match(steps, /"\$branch" != "main"/);
    assert.match(steps, /"\$conclusion" != "success"/);
  });

  it('checks out only the tested commit\'s scripts and pinned toolchain, never the Functions source', () => {
    assert.equal((steps.match(/uses: actions\/checkout@/g) ?? []).length, 1);
    assert.match(steps, /ref: \$\{\{ steps\.trial\.outputs\.sha \}\}\n\s+persist-credentials: false\n\s+sparse-checkout: \|\n\s+scripts\n\s+tools\/deploy\n\n/);
    assert.doesNotMatch(steps, /\n\s+functions\n/, 'functions/ is not checked out: the bundle comes from the artifact');
  });

  it('checks the artifact, including the Functions bundle, against its commit, run and checksums before deploying', () => {
    const deploy = steps.indexOf('"$wrangler" pages deploy');
    for (const check of [
      'sha256sum --check --quiet --strict',
      'extra files',
      'symbolic links',
      'node scripts/site-artifact.mjs verify --dir "$SITE" --commit "$EXPECTED_SHA" --run "$TRIAL_RUN_ID" --require-bundle',
      'node scripts/privacy-scan.mjs dist',
    ]) {
      const at = steps.indexOf(check);
      assert.ok(at > 0 && at < deploy, `"${check}" runs before the deploy`);
    }
    assert.match(steps, /site-commit\.txt"\)" = "\$EXPECTED_SHA"/);
    assert.match(steps, /site-run\.txt"\)" = "\$TRIAL_RUN_ID"/, 'the artifact is bound to the run it is promoted from');
  });

  it('uploads exactly the verified build: --no-bundle, from an empty folder, with the pinned Wrangler', () => {
    assert.match(deployStep, /wrangler="\$GITHUB_WORKSPACE\/tools\/deploy\/node_modules\/\.bin\/wrangler"/);
    assert.match(deployStep, /cd "\$\(mktemp -d\)"/);
    assert.match(deployStep, /"\$wrangler" pages deploy "\$site" --project-name="\$PROJECT" --branch=main --commit-hash="\$SHA" --no-bundle\n/);
  });

  it('uses the production-only token and account, never the preview or trial ones, and keeps permissions read-only', () => {
    assert.match(deployStep, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_PRODUCTION_API_TOKEN \}\}/);
    assert.match(deployStep, /CLOUDFLARE_ACCOUNT_ID: \$\{\{ secrets\.CLOUDFLARE_PRODUCTION_ACCOUNT_ID \}\}/);
    for (const other of ['CLOUDFLARE_API_TOKEN }}', 'CLOUDFLARE_PREVIEW_API_TOKEN', 'CLOUDFLARE_TRIAL_API_TOKEN', 'secrets.CLOUDFLARE_ACCOUNT_ID'])
      assert.ok(!yaml.includes(other), `never ${other}`);
    assert.match(yaml, /permissions:\n\s+contents: read\n\s+actions: read\n/);
    assert.doesNotMatch(yaml, /write/);
    assert.match(yaml, /persist-credentials: false/);
    assert.doesNotMatch(yaml, /pages project create/, 'a promotion never creates Cloudflare resources');
  });

  it('passes the run ID to the shell through the environment, not by expression', () => {
    for (const line of yaml.split('\n').filter((l) => /^\s+(run: |.*\$TRIAL_RUN_ID)/.test(l)))
      assert.ok(!line.includes('${{ inputs.'), line.trim());
  });
});
