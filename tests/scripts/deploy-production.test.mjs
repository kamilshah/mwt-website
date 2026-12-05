// Production releases (specs/09 §2, decided 2026-12-05): manual promotion of a build already tested on the
// trial site, approved through the "production" GitHub environment, never automatic and never rebuilt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const yaml = readFileSync('.github/workflows/deploy-production.yml', 'utf8');
const on = yaml.split('\npermissions:')[0];
const steps = yaml.slice(yaml.indexOf('    steps:'));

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
  });

  it('never builds: it deploys the trial run\'s artifact after checking where it came from', () => {
    for (const build of ['npm ci', 'npm run build', 'next build', 'npm test', 'npm install'])
      assert.ok(!steps.includes(build), `no "${build}" in a promotion`);
    assert.match(steps, /actions\/download-artifact@[0-9a-f]{40} # v/);
    assert.match(steps, /run-id: \$\{\{ inputs\.trial_run_id \}\}/);
    assert.match(steps, /\[!0-9\]/, 'the run ID must be numeric');
    assert.match(steps, /"\$path" != "\.github\/workflows\/deploy-test\.yml"/);
    assert.match(steps, /"\$branch" != "main"/);
    assert.match(steps, /"\$conclusion" != "success"/);
  });

  it('checks the artifact against its commit and checksums, then deploys that commit\'s functions', () => {
    const check = steps.indexOf('sha256sum --check');
    const deploy = steps.indexOf('pages deploy dist');
    assert.ok(check > 0 && deploy > check, 'verify before deploy');
    assert.match(steps, /site-commit\.txt"\)" = "\$EXPECTED_SHA"/);
    assert.match(steps, /site-run\.txt"\)" = "\$TRIAL_RUN_ID"/, 'the artifact is bound to the run it is promoted from');
    assert.match(steps, /extra files/);
    assert.match(steps, /ref: \$\{\{ steps\.trial\.outputs\.sha \}\}/);
    assert.ok(steps.indexOf('node scripts/privacy-scan.mjs dist') < deploy, 'privacy scan before deploy');
  });

  it('uses a production-only Cloudflare token, never the preview one, and keeps permissions read-only', () => {
    assert.match(yaml, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_PRODUCTION_API_TOKEN \}\}/);
    assert.doesNotMatch(yaml, /secrets\.CLOUDFLARE_API_TOKEN\b/);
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
