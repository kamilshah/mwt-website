// Trial site (specs/11 §5.2): .github/workflows/deploy-test.yml deploys main only, after tests and the
// privacy scan, and keeps that exact build as the artifact production promotes (specs/09 §2).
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

  it('builds one environment-neutral site and scans it for personal data before deploying', () => {
    assert.doesNotMatch(yaml, /NEXT_PUBLIC_SITE_ENV/, 'the test banner is decided at run time, so the build can be promoted');
    const scan = yaml.indexOf('node scripts/privacy-scan.mjs dist');
    const tests = yaml.indexOf('npm test');
    const deploy = yaml.indexOf('pages deploy dist');
    assert.ok(tests > 0 && scan > tests && deploy > scan, 'tests, then privacy scan, then deploy');
  });

  it('keeps the deployed build, its commit and a checksum manifest for promotion, after the deploy', () => {
    const upload = yaml.indexOf('actions/upload-artifact@');
    assert.ok(upload > yaml.indexOf('pages deploy dist'), 'only a successfully deployed build is kept');
    assert.match(yaml, /name: site\n/);
    assert.match(yaml, /echo "\$GITHUB_SHA" > site-commit\.txt/);
    assert.match(yaml, /echo "\$GITHUB_RUN_ID" > site-run\.txt/);
    assert.match(yaml, /\n\s+site-run\.txt\n/);
    assert.match(yaml, /sha256sum\) > site-manifest\.sha256/);
    assert.match(yaml, /include-hidden-files: true/);
  });

  it('deploys to its own Pages project, can be switched off, and keeps the token out of .git', () => {
    assert.match(yaml, /PROJECT: \$\{\{ vars\.CF_TEST_PROJECT \|\| 'mwt-website-test' \}\}/);
    assert.match(yaml, /if: vars\.TEST_DEPLOY_ENABLED != 'false'/);
    assert.match(yaml, /persist-credentials: false/);
    assert.match(yaml, /permissions:\n\s+contents: read/);
    assert.doesNotMatch(yaml, /CLOUDFLARE_PRODUCTION_API_TOKEN/, 'the production token is never available to the trial deploy');
  });
});
