// Trial site (specs/11 §5.2): .github/workflows/deploy-test.yml deploys main only, after tests and the
// privacy scan, and keeps that exact build, including the Pages Functions bundle, as the artifact production
// promotes (specs/09 §2). Off unless TEST_DEPLOY_ENABLED is exactly "true" (T-034 security fix, fails closed).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const yaml = readFileSync('.github/workflows/deploy-test.yml', 'utf8');
const on = yaml.split('\npermissions:')[0];

describe('Deploy Trial Site workflow', () => {
  it('runs only for main (and by hand), never for pull requests', () => {
    assert.match(on, /push:\n\s+branches: \[main\]/);
    assert.match(on, /workflow_dispatch:/);
    assert.doesNotMatch(on, /pull_request/);
  });

  it('fails closed: off unless TEST_DEPLOY_ENABLED is "true", and only from main', () => {
    assert.match(yaml, /\n {4}if: vars\.TEST_DEPLOY_ENABLED == 'true' && github\.ref == 'refs\/heads\/main'\n/);
    assert.doesNotMatch(yaml, /TEST_DEPLOY_ENABLED != /, 'an unset variable must not deploy');
  });

  it('refuses a manual run for a commit that is not on main, before checking anything out', () => {
    const compare = yaml.indexOf('compare/$GITHUB_SHA...main');
    assert.ok(compare > 0 && compare < yaml.indexOf('actions/checkout@'), 'checked first');
    assert.match(yaml, /"\$status" != "ahead" \] && \[ "\$status" != "identical"/);
    assert.match(yaml, /\*\[!0-9a-f\]\*/);
  });

  it('runs in the main-only trial environment with the trial-only token', () => {
    assert.match(yaml, /\n {4}environment: trial\n/);
    assert.match(yaml, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_TRIAL_API_TOKEN \}\}/);
    assert.doesNotMatch(yaml, /secrets\.CLOUDFLARE_API_TOKEN\b/, 'never the old repository-wide token');
    assert.doesNotMatch(yaml, /CLOUDFLARE_PRODUCTION_/, 'the production credentials are never available to the trial deploy');
  });

  it('builds one environment-neutral site, bundles the Functions once, and scans everything before deploying', () => {
    assert.doesNotMatch(yaml, /NEXT_PUBLIC_SITE_ENV/, 'the test banner is decided at run time, so the build can be promoted');
    const tests = yaml.indexOf('npm test');
    const bundle = yaml.indexOf('pages functions build functions --outdir dist/_worker.js --output-routes-path dist/_routes.json');
    const scan = yaml.indexOf('node scripts/privacy-scan.mjs dist');
    const record = yaml.indexOf('node scripts/site-artifact.mjs record');
    const deploy = yaml.indexOf('"$wrangler" pages deploy');
    assert.ok(tests > 0 && bundle > tests && scan > bundle && record > scan && deploy > record, 'test, bundle, scan, record, deploy');
    assert.equal((yaml.match(/pages functions build/g) ?? []).length, 1, 'bundled exactly once');
  });

  it('deploys exactly what it recorded: --no-bundle, from an empty folder, with the pinned Wrangler', () => {
    assert.match(yaml, /"\$wrangler" pages deploy "\$site" --project-name="\$PROJECT" --branch=main --commit-hash="\$GITHUB_SHA" --no-bundle/);
    assert.match(yaml, /cd "\$\(mktemp -d\)"/);
    assert.match(yaml, /npm ci --prefix tools\/deploy --ignore-scripts/);
    assert.doesNotMatch(yaml, /\bnpx\b/);
    assert.doesNotMatch(yaml, /pages project create/, 'the owner creates the project; a deploy never does');
  });

  it('keeps the deployed build, its commit and a checksum manifest for promotion, after the deploy', () => {
    const upload = yaml.indexOf('actions/upload-artifact@');
    assert.ok(upload > yaml.indexOf('"$wrangler" pages deploy'), 'only a successfully deployed build is kept');
    assert.match(yaml, /name: site\n/);
    assert.match(yaml, /record --dir \. --commit "\$GITHUB_SHA" --run "\$GITHUB_RUN_ID"/);
    for (const f of ['dist', 'site-commit.txt', 'site-run.txt', 'site-manifest.sha256']) assert.match(yaml, new RegExp(`\\n\\s+${f.replace('.', '\\.')}\\n`), f);
    assert.match(yaml, /include-hidden-files: true/);
    assert.match(yaml, /retention-days: 30/);
  });

  it('deploys to its own Pages project and keeps the checkout token out of .git', () => {
    assert.match(yaml, /PROJECT: \$\{\{ vars\.CF_TEST_PROJECT \|\| 'mwt-website-test' \}\}/);
    assert.match(yaml, /persist-credentials: false/);
    assert.match(yaml, /permissions:\n\s+contents: read\n/);
  });
});
