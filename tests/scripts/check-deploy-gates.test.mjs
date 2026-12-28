// #135: a Gift Aid script deployment needs the owner's approval (the owner is also the Treasurer). These tests check
// that no input or job path in the workflow reaches the Gift Aid credential without it, and that a gate which is
// missing, loosened or skipped stops the run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { approvalProblems, checkGate, gateProblems, giftAidGate } from '../../scripts/check-deploy-gates.mjs';

const workflow = readFileSync('.github/workflows/deploy-apps-script.yml', 'utf8');
const jobs = Object.fromEntries(
  workflow
    .slice(workflow.indexOf('\njobs:\n') + 7)
    .split(/\n(?= {2}[a-z][a-z-]*:\n)/)
    .map((text) => [/^\s*([a-z-]+):/.exec(text)[1], text]),
);
const environmentOf = (job) => /^ {4}environment: (.+)$/m.exec(job)?.[1];
const conditionOf = (job) => /^ {4}if: (.+)$/m.exec(job)?.[1];
const GATE = 'gift-aid-deploy';

describe('Gift Aid deployment gate in the workflow (#135)', () => {
  it('has exactly two jobs, each in its own environment and only from main', () => {
    assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, environmentOf(job)])), {
      queries: 'apps-script',
      'gift-aid': GATE,
    });
    for (const [name, job] of Object.entries(jobs)) {
      const script = name === 'queries' ? 'queries' : 'gift-aid';
      // The whole condition: no mode or other input can switch the gate off.
      assert.equal(conditionOf(job), `github.event.inputs.script == '${script}' && github.ref == 'refs/heads/main'`, name);
    }
  });

  it('never carries on past a refused or failed gate', () => {
    for (const job of Object.values(jobs)) assert.doesNotMatch(job, /^ {4}if: .*(always|failure|cancelled)\(\)|continue-on-error/m);
  });

  it('checks the gate before the Gift Aid credential is touched', () => {
    const check = jobs['gift-aid'].indexOf('node scripts/check-deploy-gates.mjs');
    assert.ok(check > 0 && check < jobs['gift-aid'].indexOf('secrets.CLASP_CREDENTIALS'));
  });

  it('takes the owner from GitHub, never from a setting or an input', () => {
    assert.match(jobs['gift-aid'], /^ {10}OWNER_ID: \$\{\{ github\.repository_owner_id \}\}$/m);
  });

  it('queries deployments never wait for the Gift Aid gate and never see the Gift Aid settings', () => {
    assert.doesNotMatch(jobs.queries, /needs:|GIFTAID|gift-aid/);
    assert.match(jobs.queries, /^ {10}SCRIPT: queries$/m);
    assert.doesNotMatch(jobs['gift-aid'], /QUERIES/);
    assert.match(jobs['gift-aid'], /^ {10}SCRIPT: gift-aid$/m);
  });
});

const OWNER = 2;
const EXPECTED = giftAidGate(String(OWNER));
const user = (id) => ({ type: 'User', reviewer: { id } });
const good = (...reviewers) => ({
  can_admins_bypass: false,
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  protection_rules: [{ type: 'required_reviewers', reviewers }, { type: 'branch_policy' }],
});
const MAIN = [{ name: 'main' }];
const approval = (id, state = 'approved', gate = GATE) => ({ state, environments: [{ name: gate }], user: { id } });

describe('check-deploy-gates.mjs (#135)', () => {
  it('expects the owner at the gate, and refuses to run when the owner is unknown', () => {
    assert.deepEqual(EXPECTED, { name: GATE, reviewerId: OWNER });
    for (const id of [undefined, '', 'a-username', '0', '1,3']) assert.throws(() => giftAidGate(id), /owner is not known/, String(id));
  });

  it('accepts a gate with only the owner as reviewer, main only and no administrator bypass', () => {
    assert.deepEqual(gateProblems(EXPECTED, good(user(OWNER)), MAIN), []);
  });

  const loose = {
    'an environment that does not exist': [null, MAIN, /not set up/],
    'the empty environment GitHub creates by itself': [{ protection_rules: [], deployment_branch_policy: null, can_admins_bypass: true }, null, /no required reviewers/],
    'an empty reviewer list': [good(), MAIN, /no required reviewers/],
    'the wrong reviewer': [good(user(3)), MAIN, /not exactly the expected person/],
    'an extra reviewer beside the right one': [good(user(OWNER), user(3)), MAIN, /not exactly the expected person/],
    'an extra reviewer in a second rule': [{ ...good(user(OWNER)), protection_rules: [...good(user(OWNER)).protection_rules, ...good(user(3)).protection_rules] }, MAIN, /not exactly the expected person/],
    'a team, even one with the same ID': [good({ type: 'Team', reviewer: { id: OWNER } }), MAIN, /not exactly the expected person/],
    'administrator bypass': [{ ...good(user(OWNER)), can_admins_bypass: true }, MAIN, /administrators can bypass/],
    'an answer that does not say whether administrators can bypass': [{ ...good(user(OWNER)), can_admins_bypass: undefined }, MAIN, /administrators can bypass/],
    'any branch': [{ ...good(user(OWNER)), deployment_branch_policy: null }, null, /main branch/],
    'another branch as well as main': [good(user(OWNER)), [...MAIN, { name: 'release/*' }], /main branch/],
  };
  for (const [name, [environment, branches, expected]] of Object.entries(loose)) {
    it(`refuses ${name}`, () => assert.match(gateProblems(EXPECTED, environment, branches).join('\n'), expected));
  }

  it('needs the owner’s approval in this run, and nobody else’s', () => {
    assert.deepEqual(approvalProblems(EXPECTED, [approval(OWNER)]), []);
    for (const none of [[], null, [approval(OWNER, 'rejected')], [approval(OWNER, 'approved', 'apps-script')]]) {
      assert.match(approvalProblems(EXPECTED, none).join('\n'), /gift-aid-deploy: no approval/);
    }
    for (const wrong of [[approval(3)], [approval(OWNER), approval(3)], [{ ...approval(OWNER), user: null }]]) {
      assert.match(approvalProblems(EXPECTED, wrong).join('\n'), /someone other than the expected person/);
    }
  });

  const answers = (overrides = {}) => async (url) => {
    const path = url.split('/repos/o/r/')[1];
    const body = { [`environments/${GATE}`]: good(user(OWNER)), 'actions/runs/7/approvals': [approval(OWNER)], ...overrides }[path];
    if (path.endsWith('deployment-branch-policies')) return Response.json({ branch_policies: MAIN });
    if (typeof body === 'number') return new Response('', { status: body });
    return Response.json(body);
  };
  const run = (overrides) => checkGate({ gate: EXPECTED, repository: 'o/r', runId: '7', token: 't', fetchImpl: answers(overrides) });

  it('reads the gate and the approvals from GitHub', async () => {
    assert.deepEqual(await run(), []);
    assert.match((await run({ [`environments/${GATE}`]: 404 })).join('\n'), /the environment is not set up/);
    assert.match((await run({ [`environments/${GATE}`]: good(user(3)) })).join('\n'), /its required reviewer/);
    assert.match((await run({ 'actions/runs/7/approvals': [] })).join('\n'), /no approval/);
  });

  it('fails closed when GitHub refuses or cannot answer', async () => {
    await assert.rejects(run({ 'actions/runs/7/approvals': 403 }), /403/);
    const cli = spawnSync(process.execPath, ['scripts/check-deploy-gates.mjs'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /could not be checked/);
  });
});
