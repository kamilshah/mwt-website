// #135: a Gift Aid script deployment needs the Treasurer's approval, then the owner's. These tests check that no
// input or job path in the workflow reaches the Gift Aid credential without both gates, and that a gate which is
// missing, loosened or skipped stops the run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { approvalProblems, checkGates, expectedGates, gateProblems } from '../../scripts/check-deploy-gates.mjs';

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
    const check = jobs['gift-aid'].indexOf('node scripts/check-deploy-gates.mjs');
    assert.ok(check > 0 && check < jobs['gift-aid'].indexOf('secrets.CLASP_CREDENTIALS'));
  });

  it('takes the owner from GitHub and the Treasurer from the owner-gated environment, never from an input', () => {
    assert.match(jobs['gift-aid'], /^ {10}OWNER_ID: \$\{\{ github\.repository_owner_id \}\}$/m);
    assert.match(jobs['gift-aid'], /^ {10}TREASURER_ID: \$\{\{ vars\.GIFTAID_TREASURER_GITHUB_ID \}\}$/m);
  });

  it('queries deployments never wait for the Treasurer and never see the Gift Aid settings', () => {
    assert.doesNotMatch(jobs.queries, /needs:|GIFTAID|gift-aid/);
    assert.match(jobs.queries, /^ {10}SCRIPT: queries$/m);
    assert.doesNotMatch(jobs['gift-aid'], /QUERIES/);
    assert.match(jobs['gift-aid'], /^ {10}SCRIPT: gift-aid$/m);
  });
});

const TREASURER = 1;
const OWNER = 2;
const PEOPLE = expectedGates({ treasurerId: String(TREASURER), ownerId: String(OWNER) });
const user = (id) => ({ type: 'User', reviewer: { id } });
const good = (...reviewers) => ({
  can_admins_bypass: false,
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  protection_rules: [{ type: 'required_reviewers', reviewers }, { type: 'branch_policy' }],
});
const MAIN = [{ name: 'main' }];
const approval = (gate, id, state = 'approved') => ({ state, environments: [{ name: gate }], user: { id } });
const BOTH = [approval(GATES[0], TREASURER), approval(GATES[1], OWNER)];

describe('check-deploy-gates.mjs (#135)', () => {
  it('expects the Treasurer at the first gate and the owner at the second', () => {
    assert.deepEqual(PEOPLE, [{ name: GATES[0], reviewerId: TREASURER }, { name: GATES[1], reviewerId: OWNER }]);
  });

  it('refuses to run when either person is unknown, or when both are the same account', () => {
    for (const treasurerId of [undefined, '', 'a-username', '0', '1,3']) {
      assert.throws(() => expectedGates({ treasurerId, ownerId: '2' }), /GIFTAID_TREASURER_GITHUB_ID/, String(treasurerId));
    }
    assert.throws(() => expectedGates({ treasurerId: '1', ownerId: '' }), /owner is not known/);
    assert.throws(() => expectedGates({ treasurerId: '2', ownerId: '2' }), /different accounts/);
  });

  it('accepts a gate with only the expected reviewer, main only and no administrator bypass', () => {
    assert.deepEqual(gateProblems(PEOPLE[0], good(user(TREASURER)), MAIN), []);
    assert.deepEqual(gateProblems(PEOPLE[1], good(user(OWNER)), MAIN), []);
  });

  const loose = {
    'an environment that does not exist': [null, MAIN, /not set up/],
    'the empty environment GitHub creates by itself': [{ protection_rules: [], deployment_branch_policy: null, can_admins_bypass: true }, null, /no required reviewers/],
    'an empty reviewer list': [good(), MAIN, /no required reviewers/],
    'the wrong reviewer': [good(user(3)), MAIN, /not exactly the expected person/],
    'the owner as the Treasurer gate’s reviewer': [good(user(OWNER)), MAIN, /not exactly the expected person/],
    'an extra reviewer beside the right one': [good(user(TREASURER), user(3)), MAIN, /not exactly the expected person/],
    'an extra reviewer in a second rule': [{ ...good(user(TREASURER)), protection_rules: [...good(user(TREASURER)).protection_rules, ...good(user(3)).protection_rules] }, MAIN, /not exactly the expected person/],
    'a team, even one with the same ID': [good({ type: 'Team', reviewer: { id: TREASURER } }), MAIN, /not exactly the expected person/],
    'administrator bypass': [{ ...good(user(TREASURER)), can_admins_bypass: true }, MAIN, /administrators can bypass/],
    'an answer that does not say whether administrators can bypass': [{ ...good(user(TREASURER)), can_admins_bypass: undefined }, MAIN, /administrators can bypass/],
    'any branch': [{ ...good(user(TREASURER)), deployment_branch_policy: null }, null, /main branch/],
    'another branch as well as main': [good(user(TREASURER)), [...MAIN, { name: 'release/*' }], /main branch/],
  };
  for (const [name, [environment, branches, expected]] of Object.entries(loose)) {
    it(`refuses ${name}`, () => assert.match(gateProblems(PEOPLE[0], environment, branches).join('\n'), expected));
  }

  it('needs each gate approved in this run by its own person, and nobody else', () => {
    assert.deepEqual(approvalProblems(PEOPLE, BOTH), []);
    assert.match(approvalProblems(PEOPLE, []).join('\n'), /gift-aid-treasurer: no approval[\s\S]*gift-aid-deploy: no approval/);
    assert.match(approvalProblems(PEOPLE, null).join('\n'), /no approval/);
    assert.match(approvalProblems(PEOPLE, [approval(GATES[0], 1, 'rejected'), BOTH[1]]).join('\n'), /gift-aid-treasurer: no approval/);
    const other = /someone other than the expected person/;
    assert.match(approvalProblems(PEOPLE, [approval(GATES[0], 3), BOTH[1]]).join('\n'), other, 'a stranger');
    assert.match(approvalProblems(PEOPLE, [approval(GATES[0], OWNER), BOTH[1]]).join('\n'), other, 'the owner approving both');
    assert.match(approvalProblems(PEOPLE, [BOTH[1], approval(GATES[1], TREASURER), BOTH[0]]).join('\n'), other, 'an extra approver');
    assert.match(approvalProblems(PEOPLE, [{ ...BOTH[0], user: null }, BOTH[1]]).join('\n'), other, 'an unknown approver');
  });

  const answers = (overrides = {}) => async (url) => {
    const path = url.split('/repos/o/r/')[1];
    const body = { [`environments/${GATES[0]}`]: good(user(TREASURER)), [`environments/${GATES[1]}`]: good(user(OWNER)), 'actions/runs/7/approvals': BOTH, ...overrides }[path];
    if (path.endsWith('deployment-branch-policies')) return Response.json({ branch_policies: MAIN });
    if (typeof body === 'number') return new Response('', { status: body });
    return Response.json(body);
  };
  const run = (overrides) => checkGates({ gates: PEOPLE, repository: 'o/r', runId: '7', token: 't', fetchImpl: answers(overrides) });

  it('reads both gates and the approvals from GitHub', async () => {
    assert.deepEqual(await run(), []);
    assert.match((await run({ [`environments/${GATES[0]}`]: 404 })).join('\n'), /gift-aid-treasurer: the environment is not set up/);
    assert.match((await run({ [`environments/${GATES[1]}`]: good(user(3)) })).join('\n'), /gift-aid-deploy: its required reviewer/);
  });

  it('fails closed when GitHub refuses or cannot answer', async () => {
    await assert.rejects(run({ 'actions/runs/7/approvals': 403 }), /403/);
    const cli = spawnSync(process.execPath, ['scripts/check-deploy-gates.mjs'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /could not be checked/);
  });
});
