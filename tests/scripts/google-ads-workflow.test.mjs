// REQ-ADS-001, REQ-ADS-002 (T-117, T-119): the Google Ads Check workflow is manual, waits for the owner, proves that gate before it
// signs in, and gives GitHub's identity to that one job only.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const FILE = 'google-ads-check.yml';
const DIR = '.github/workflows';
const workflow = readFileSync(`${DIR}/${FILE}`, 'utf8');
const guide = readFileSync('docs/GOOGLE-ADS-SETUP.md', 'utf8');
const [before, jobs] = workflow.split('\njobs:\n');
const job = (name) => new RegExp(`(?:^|\\n)  ${name}:\\n([\\s\\S]*?)(?=\\n  (?:#|[a-z])|$)`).exec(jobs)?.[1] ?? '';
const [preview, check] = [job('preview'), job('check')];
const stepsOf = (text) => text.split(/\n {6}- name: /).slice(1);
const steps = stepsOf(check);
const step = (name) => steps.findIndex((s) => s.startsWith(name));

describe('Google Ads Check workflow (REQ-ADS-001)', () => {
  it('starts only by hand, and only from main', () => {
    const on = /\non:\n([\s\S]*?)\npermissions:/.exec(workflow)[1];
    assert.deepEqual([...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]), ['workflow_dispatch']);
    for (const text of [preview, check]) assert.match(text, /^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
  });

  it('shows the campaign first, then checks it in the google-ads environment, and never carries on past a failure', () => {
    assert.deepEqual([...jobs.matchAll(/^ {2}([a-z][a-z-]*):$/gm)].map((m) => m[1]), ['preview', 'check']);
    assert.match(check, /^ {4}needs: preview$/m);
    assert.match(check, /^ {4}environment: google-ads$/m);
    assert.doesNotMatch(workflow, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/);
  });

  it('shows the campaign without an environment, a secret, a sign-in or any other permission', () => {
    assert.doesNotMatch(preview, /environment:|\bsecrets\b|\bvars\b|id-token|\btoken\b/);
    assert.match(preview, /^ {4}permissions:\n {6}contents: read\n {4}steps:$/m);
    assert.match(stepsOf(preview).at(-1), /run: node scripts\/ads-check\.mjs --show$/m);
    // The same inputs reach both jobs, so what is shown is what is checked.
    const inputs = (text) => text.match(/^ {10}ADS_[A-Z]+: .*$/gm);
    assert.equal(inputs(preview).length, 3);
    assert.deepEqual(inputs(preview), inputs(check));
  });

  it('checks the approval gate before anything that can sign in, with no secrets in reach', () => {
    const gate = step('Check the approval gate');
    const compare = step('Check the file, or create its campaign');
    assert.ok(gate > 0 && compare === gate + 1 && compare === steps.length - 1);
    assert.match(steps[gate], /run: node scripts\/check-deploy-gates\.mjs google-ads$/m);
    assert.match(steps[gate], /OWNER_ID: \$\{\{ github\.repository_owner_id \}\}/);
    for (const s of steps.slice(0, compare)) assert.doesNotMatch(s, /secrets\.|vars\./);
  });

  it('gives id-token: write to this one job, and no other permission to write', () => {
    assert.match(before, /^permissions: \{\}$/m);
    assert.match(check, /^ {4}permissions:\n {6}actions: read\n {6}contents: read\n {6}id-token: write\n {4}steps:$/m);
    const holders = readdirSync(DIR).filter((f) => /id-token/.test(readFileSync(`${DIR}/${f}`, 'utf8').replace(/^\s*#.*$/gm, '')));
    assert.deepEqual(holders, [FILE]);
  });

  it('keeps the account settings as secrets, because GitHub prints variables in the public log', () => {
    assert.doesNotMatch(workflow, /vars\./);
    const names = [...workflow.matchAll(/^ {10}([A-Z_]+): \$\{\{ secrets\.([A-Z_]+) \}\}$/gm)];
    assert.equal(names.length, 6);
    for (const [, setting, secret] of names) assert.equal(setting, secret);
    assert.equal(workflow.match(/secrets\./g).length, names.length, 'no test setting standing in for a live one');
  });

  it('checks unless "create" is chosen, says which in the run’s title, and passes the inputs as settings, never into a command', () => {
    assert.match(before, /options: \[check, create\]\n {8}default: check\n/);
    assert.match(before, /^run-name: Google Ads \$\{\{ inputs\.action \}\}, \$\{\{ inputs\.file \}\}, \$\{\{ inputs\.account \}\} account$/m);
    assert.match(check, /^ {10}ADS_ACTION: \$\{\{ github\.event\.inputs\.action \}\}$/m);
    assert.match(before, /options: \[test, live\]\n {8}default: test/);
    assert.deepEqual([...before.matchAll(/^ {6}([a-z]+):$/gm)].map((m) => m[1]), ['action', 'account', 'file']);
    for (const m of workflow.matchAll(/run: (.*)/g)) assert.doesNotMatch(m[1], /\$\{\{|create|apply/);
  });

  describe('the trust condition in the setup guide', () => {
    const REPO = 'kamilshah/mwt-website';
    // The claims GitHub signs for a real run of this workflow.
    const ours = {
      repository_id: '1476366514',
      workflow_ref: `${REPO}/${DIR}/${FILE}@refs/heads/main`,
      event_name: 'workflow_dispatch',
      environment: 'google-ads',
      ref: 'refs/heads/main',
    };
    // Read inside each test: Node doesn't count an error thrown in a describe body as a failure.
    const terms = () => {
      const conditions = [...guide.matchAll(/--attribute-condition="([^"]*)"/g)].map((m) => m[1]);
      assert.equal(conditions.length, 1, 'the condition is set exactly once');
      return conditions[0].split(' && ').map((term) => {
        const m = /^assertion\.([a-z_]+) == '([^']+)'$/.exec(term);
        assert.ok(m, `not a plain "claim equals value" term: ${term}`);
        return m.slice(1);
      });
    };
    const trusts = (claims) => terms().every(([claim, value]) => claims[claim] === value);

    it('is set once, and requires exactly these claims, each once', () => {
      assert.equal(terms().length, Object.keys(ours).length);
      assert.deepEqual(Object.fromEntries(terms()), ours);
      assert.ok(trusts(ours));
    });

    it('refuses every other workflow, event, branch, environment and repository', () => {
      for (const other of [
        { workflow_ref: `${REPO}/${DIR}/other.yml@refs/heads/main` },
        { workflow_ref: `${REPO}/${DIR}/${FILE}@refs/heads/feature` },
        { event_name: 'push' },
        { event_name: 'schedule' },
        { event_name: 'pull_request_target' },
        { ref: 'refs/heads/feature' },
        { environment: 'production' },
        { environment: undefined },
        { repository_id: '1' },
      ]) assert.equal(trusts({ ...ours, ...other }), false, JSON.stringify(other));
    });

    it('comes with one role only, on the two service accounts and not the project', () => {
      assert.deepEqual([...guide.matchAll(/--role=(\S+)/g)].map((m) => m[1]), ['roles/iam.workloadIdentityUser']);
      assert.equal(guide.match(/add-iam-policy-binding/g).length, 1);
      assert.match(guide, /gcloud iam service-accounts add-iam-policy-binding/);
    });
  });
});
