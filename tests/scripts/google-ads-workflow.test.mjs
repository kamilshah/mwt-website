// REQ-ADS-001 (T-117, #254): the Google Ads Check workflow is manual, waits for the owner, proves that gate before it
// signs in, and gives GitHub's identity to that one job only.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const FILE = 'google-ads-check.yml';
const DIR = '.github/workflows';
const workflow = readFileSync(`${DIR}/${FILE}`, 'utf8');
const [before, jobs] = workflow.split('\njobs:\n');
const steps = jobs.split(/\n {6}- name: /).slice(1);
const step = (name) => steps.findIndex((s) => s.startsWith(name));

describe('Google Ads Check workflow (REQ-ADS-001)', () => {
  it('starts only by hand, and only from main', () => {
    const on = /\non:\n([\s\S]*?)\npermissions:/.exec(workflow)[1];
    assert.deepEqual([...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]), ['workflow_dispatch']);
    assert.match(jobs, /^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
  });

  it('has one job, in the google-ads environment, that never carries on past a failed step', () => {
    assert.deepEqual([...jobs.matchAll(/^ {2}([a-z][a-z-]*):$/gm)].map((m) => m[1]), ['check']);
    assert.match(jobs, /^ {4}environment: google-ads$/m);
    assert.doesNotMatch(workflow, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/);
  });

  it('checks the approval gate before anything that can sign in, with no secrets in reach', () => {
    const gate = step('Check the approval gate');
    const compare = step('Compare with the account');
    assert.ok(gate > 0 && compare === gate + 1 && compare === steps.length - 1);
    assert.match(steps[gate], /run: node scripts\/check-deploy-gates\.mjs google-ads$/m);
    assert.match(steps[gate], /OWNER_ID: \$\{\{ github\.repository_owner_id \}\}/);
    for (const s of steps.slice(0, compare)) assert.doesNotMatch(s, /secrets\.|vars\./);
  });

  it('gives id-token: write to this one job, and no other permission to write', () => {
    assert.match(before, /^permissions: \{\}$/m);
    assert.match(jobs, /^ {4}permissions:\n {6}actions: read\n {6}contents: read\n {6}id-token: write\n {4}steps:$/m);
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

  it('has no apply mode, and passes the inputs as settings, never into a command', () => {
    assert.match(before, /options: \[test, live\]\n {8}default: test/);
    assert.deepEqual([...before.matchAll(/^ {6}([a-z]+):$/gm)].map((m) => m[1]), ['account', 'file']);
    for (const m of workflow.matchAll(/run: (.*)/g)) assert.doesNotMatch(m[1], /\$\{\{|apply/);
  });

  it('says in the setup guide exactly which job Google may trust', () => {
    const guide = readFileSync('docs/GOOGLE-ADS-SETUP.md', 'utf8');
    assert.ok(guide.includes("assertion.repository_id == '1476366514' && assertion.environment == 'google-ads' && assertion.ref == 'refs/heads/main'"));
  });
});
