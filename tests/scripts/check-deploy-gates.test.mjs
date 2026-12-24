// #135: a Gift Aid script deployment needs the Treasurer's approval, then the owner's. These tests check that no
// input or job path in the workflow reaches the Gift Aid credential without both gates, and that a gate which is
// missing, loosened or skipped stops the run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { approvalProblems, checkGates, gateProblems } from '../../scripts/check-deploy-gates.mjs';

const workflow = readFileSync('.github/workflows/deploy-apps-script.yml', 'utf8');
const jobs = Object.fromEntries(
  workflow
    .slice(workflow.indexOf('\njobs:\n') + 7)
    .split(/\n(?= {2}[a-z][a-z-]*:\n)/)
    .map((text) => [/^\s*([a-z-]+):/.exec(text)[1], text]),
);
const environmentOf = (job) => /^ {4}environment: (.+)$/m.exec(job)?.[1];
const conditionOf = (job) => /^ {4}if: (.+)$/m.exec(job)?.[1];
const GATES = ['gift-aid-treasurer', 'gift-aid-deploy'];

describe('Gift Aid deployment gates in the workflow (#135)', () => {
  it('has exactly three jobs, each in its own environment and only from main', () => {
    assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, environmentOf(job)])), {
      queries: 'apps-script',
      'gift-aid-treasurer': GATES[0],
      'gift-aid': GATES[1],
    });
    for (const [name, job] of Object.entries(jobs)) {
      const script = name === 'queries' ? 'queries' : 'gift-aid';
      // The whole condition: no mode or other input can switch a gate off.
      assert.equal(conditionOf(job), `github.event.inputs.script == '${script}' && github.ref == 'refs/heads/main'`, name);
    }
  });

  it('puts the Treasurer first and the owner last, and never carries on past a refused or failed gate', () => {
    assert.match(jobs['gift-aid'], /^ {4}needs: gift-aid-treasurer$/m);
    for (const job of Object.values(jobs)) assert.doesNotMatch(job, /^ {4}if: .*(always|failure|cancelled)\(\)|continue-on-error/m);
  });

  it('gives the Treasurer gate no secrets, no settings and no token permissions', () => {
    assert.doesNotMatch(jobs['gift-aid-treasurer'], /secrets\.|vars\.|github\.token|uses:/);
    assert.match(jobs['gift-aid-treasurer'], /^ {4}permissions: \{\}$/m);
  });

  it('checks both gates before the Gift Aid credential is touched', () => {
    const check = jobs['gift-aid'].indexOf(`node scripts/check-deploy-gates.mjs ${GATES.join(' ')}`);
    assert.ok(check > 0 && check < jobs['gift-aid'].indexOf('secrets.CLASP_CREDENTIALS'));
  });

  it('queries deployments never wait for the Treasurer and never see the Gift Aid settings', () => {
    assert.doesNotMatch(jobs.queries, /needs:|GIFTAID|gift-aid/);
    assert.match(jobs.queries, /^ {10}SCRIPT: queries$/m);
    assert.doesNotMatch(jobs['gift-aid'], /QUERIES/);
    assert.match(jobs['gift-aid'], /^ {10}SCRIPT: gift-aid$/m);
  });
});

const REVIEWERS = [{ type: 'User', reviewer: { id: 1 } }];
const good = () => ({
  can_admins_bypass: false,
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  protection_rules: [{ type: 'required_reviewers', reviewers: REVIEWERS }, { type: 'branch_policy' }],
});
const MAIN = [{ name: 'main' }];
const approval = (gate, id, state = 'approved') => ({ state, environments: [{ name: gate }], user: { id } });
const BOTH = [approval(GATES[0], 1), approval(GATES[1], 2)];

describe('check-deploy-gates.mjs (#135)', () => {
  it('accepts a gate with reviewers, main only and no administrator bypass', () => {
    assert.deepEqual(gateProblems('gate', good(), MAIN), []);
  });

  const loose = {
    'an environment that does not exist': [null, MAIN, /not set up/],
    'the empty environment GitHub creates by itself': [{ protection_rules: [], deployment_branch_policy: null, can_admins_bypass: true }, null, /no required reviewers/],
    'an empty reviewer list': [{ ...good(), protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }, MAIN, /no required reviewers/],
    'administrator bypass': [{ ...good(), can_admins_bypass: true }, MAIN, /administrators can bypass/],
    'an answer that does not say whether administrators can bypass': [{ ...good(), can_admins_bypass: undefined }, MAIN, /administrators can bypass/],
    'any branch': [{ ...good(), deployment_branch_policy: null }, null, /main branch/],
    'another branch as well as main': [good(), [...MAIN, { name: 'release/*' }], /main branch/],
  };
  for (const [name, [environment, branches, expected]] of Object.entries(loose)) {
    it(`refuses ${name}`, () => assert.match(gateProblems('gate', environment, branches).join('\n'), expected));
  }

  it('needs an approval of each gate in this run, by two different accounts', () => {
    assert.deepEqual(approvalProblems(GATES, BOTH), []);
    assert.match(approvalProblems(GATES, []).join('\n'), /gift-aid-treasurer: no approval[\s\S]*gift-aid-deploy: no approval/);
    assert.match(approvalProblems(GATES, null).join('\n'), /no approval/);
    assert.match(approvalProblems(GATES, [approval(GATES[0], 1, 'rejected'), BOTH[1]]).join('\n'), /gift-aid-treasurer: no approval/);
    assert.match(approvalProblems(GATES, [approval(GATES[0], 1), approval(GATES[1], 1)]).join('\n'), /same account/);
  });

  const answers = (overrides = {}) => async (url) => {
    const path = url.split('/repos/o/r/')[1];
    const body = { [`environments/${GATES[0]}`]: good(), [`environments/${GATES[1]}`]: good(), 'actions/runs/7/approvals': BOTH, ...overrides }[path];
    if (path.endsWith('deployment-branch-policies')) return Response.json({ branch_policies: MAIN });
    if (typeof body === 'number') return new Response('', { status: body });
    return Response.json(body);
  };
  const run = (overrides) => checkGates({ gates: GATES, repository: 'o/r', runId: '7', token: 't', fetchImpl: answers(overrides) });

  it('reads both gates and the approvals from GitHub', async () => {
    assert.deepEqual(await run(), []);
    assert.match((await run({ [`environments/${GATES[0]}`]: 404 })).join('\n'), /gift-aid-treasurer: the environment is not set up/);
  });

  it('fails closed when GitHub refuses or cannot answer', async () => {
    await assert.rejects(run({ 'actions/runs/7/approvals': 403 }), /403/);
    const cli = spawnSync(process.execPath, ['scripts/check-deploy-gates.mjs', ...GATES], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /could not be checked/);
  });
});
