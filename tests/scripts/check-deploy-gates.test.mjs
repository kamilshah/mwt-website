// #135: a Gift Aid script deployment needs the Treasurer's approval, then the owner's. These tests check that no
// input or job path in the workflow reaches the Gift Aid credential without both gates, and that a gate which is
// missing, loosened or skipped stops the run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { approvalProblems, checkGates, expectedAdsGate, expectedGates, gateProblems, orderProblems } from '../../scripts/check-deploy-gates.mjs';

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
// As GitHub reports them while the last job runs: it is created when the job it needs has finished.
const treasurerJob = { name: 'gift-aid-treasurer', status: 'completed', conclusion: 'success', created_at: '2026-01-01T09:00:00Z', completed_at: '2026-01-01T10:00:00Z' };
const ownerJob = { name: 'gift-aid', status: 'in_progress', conclusion: null, created_at: '2026-01-01T10:00:00Z', completed_at: null };
const IN_ORDER = [treasurerJob, ownerJob];

describe('check-deploy-gates.mjs (#135)', () => {
  it('looks for the gates under the job names the workflow really uses', () => {
    for (const gate of PEOPLE) assert.equal(environmentOf(jobs[gate.job]), gate.name);
    for (const { job } of PEOPLE) assert.doesNotMatch(jobs[job], /^ {4}name:/m);
  });

  it('expects the Treasurer at the first gate and the owner at the second', () => {
    assert.deepEqual(PEOPLE, [
      { name: GATES[0], job: 'gift-aid-treasurer', reviewerId: TREASURER },
      { name: GATES[1], job: 'gift-aid', reviewerId: OWNER },
    ]);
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

  it('refuses a repeated approval, one review for both gates, and an approval for anything else', () => {
    assert.match(approvalProblems(PEOPLE, [...BOTH, BOTH[1]]).join('\n'), /gift-aid-deploy: it was approved more than once/);
    const notOne = /not for exactly one of the two gates/;
    const together = { state: 'approved', environments: GATES.map((name) => ({ name })), user: { id: OWNER } };
    assert.match(approvalProblems(PEOPLE, [together]).join('\n'), notOne);
    assert.match(approvalProblems(PEOPLE, [...BOTH, approval('production', 3)]).join('\n'), notOne);
    assert.match(approvalProblems(PEOPLE, [...BOTH, { state: 'approved', user: { id: OWNER } }]).join('\n'), notOne);
  });

  it('accepts the Treasurer’s gate passing before the owner’s opens, even in the same second', () => {
    assert.deepEqual(orderProblems(PEOPLE, IN_ORDER), []);
    assert.deepEqual(orderProblems(PEOPLE, [ownerJob, treasurerJob]), [], 'GitHub’s list order does not matter');
  });

  const outOfOrder = {
    'the owner’s gate opening first': [treasurerJob, { ...ownerJob, created_at: '2026-01-01T09:59:59Z' }],
    'a Treasurer gate still waiting': [{ ...treasurerJob, status: 'waiting', conclusion: null, completed_at: null }, ownerJob],
    'a skipped Treasurer gate': [{ ...treasurerJob, conclusion: 'skipped' }, ownerJob],
    'no Treasurer gate': [ownerJob],
    'no owner job': [treasurerJob],
    'two Treasurer jobs': [treasurerJob, treasurerJob, ownerJob],
    'a missing time': [treasurerJob, { ...ownerJob, created_at: undefined }],
    'no job list': undefined,
  };
  for (const [name, list] of Object.entries(outOfOrder)) {
    it(`refuses ${name}`, () => assert.match(orderProblems(PEOPLE, list).join('\n'), /had not passed|did not open after/));
  }

  const answers = (overrides = {}) => async (url) => {
    const path = url.split('/repos/o/r/')[1];
    const body = { [`environments/${GATES[0]}`]: good(user(TREASURER)), [`environments/${GATES[1]}`]: good(user(OWNER)), 'actions/runs/7/approvals': BOTH, 'actions/runs/7/attempts/1/jobs': { jobs: IN_ORDER }, ...overrides }[path];
    if (path.endsWith('deployment-branch-policies')) return Response.json({ branch_policies: MAIN });
    if (typeof body === 'number') return new Response('', { status: body });
    return Response.json(body);
  };
  const run = (overrides) => checkGates({ gates: PEOPLE, repository: 'o/r', runId: '7', token: 't', fetchImpl: answers(overrides) });

  it('reads both gates and the approvals from GitHub', async () => {
    assert.deepEqual(await run(), []);
    assert.match((await run({ [`environments/${GATES[0]}`]: 404 })).join('\n'), /gift-aid-treasurer: the environment is not set up/);
    assert.match((await run({ [`environments/${GATES[1]}`]: good(user(3)) })).join('\n'), /gift-aid-deploy: its required reviewer/);
    assert.match((await run({ 'actions/runs/7/attempts/1/jobs': { jobs: [ownerJob] } })).join('\n'), /gift-aid-treasurer: it had not passed/);
    assert.match((await run({ 'actions/runs/7/attempts/1/jobs': 404 })).join('\n'), /had not passed/);
    assert.match((await run({ 'actions/runs/7/approvals': 404 })).join('\n'), /no approval/);
  });

  it('fails closed when GitHub refuses or cannot answer', async () => {
    await assert.rejects(run({ 'actions/runs/7/approvals': 403 }), /403/);
    await assert.rejects(run({ 'actions/runs/7/attempts/1/jobs': 500 }), /500/);
  });

  it('stops before asking GitHub when a setting is missing, one account holds both roles, or the run is a re-run', () => {
    const settings = { GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1', TREASURER_ID: '1', OWNER_ID: '2' };
    const cases = [
      [{ GH_TOKEN: '' }, /settings are missing/],
      [{ GITHUB_RUN_ATTEMPT: '2' }, /re-run/],
      [{ GITHUB_RUN_ATTEMPT: '' }, /re-run/],
      [{ TREASURER_ID: '' }, /GIFTAID_TREASURER_GITHUB_ID/],
      [{ OWNER_ID: '' }, /owner is not known/],
      [{ TREASURER_ID: '2' }, /different accounts/],
    ];
    for (const [change, expected] of cases) {
      const cli = spawnSync(process.execPath, ['scripts/check-deploy-gates.mjs'], { encoding: 'utf8', env: { PATH: process.env.PATH, ...settings, ...change } });
      assert.equal(cli.status, 1);
      assert.match(cli.stderr, /could not be checked/);
      assert.match(cli.stderr, expected);
    }
  });
});

describe('check-deploy-gates.mjs for the Google Ads check (T-117, #254)', () => {
  // Called inside each test: Node doesn't count an error thrown in a describe body as a failure.
  const ads = () => expectedAdsGate({ ownerId: String(OWNER) });
  const ok = [approval('google-ads', OWNER)];
  const run = (overrides = {}) =>
    checkGates({
      gates: ads(),
      repository: 'o/r',
      runId: '7',
      token: 't',
      fetchImpl: async (url) => {
        const path = url.split('/repos/o/r/')[1];
        if (path.endsWith('deployment-branch-policies')) return Response.json({ branch_policies: overrides.branches ?? MAIN });
        const body = { 'environments/google-ads': good(user(OWNER)), 'actions/runs/7/approvals': ok, ...overrides }[path];
        if (body === undefined) assert.fail(`unexpected request: ${path}`);
        return typeof body === 'number' ? new Response('', { status: body }) : Response.json(body);
      },
    });

  it('expects one gate, the owner’s, and needs to know who that is', () => {
    assert.deepEqual(ads(), [{ name: 'google-ads', job: 'check', reviewerId: OWNER }]);
    for (const ownerId of [undefined, '', 'a-username', '0']) assert.throws(() => expectedAdsGate({ ownerId }), /owner is not known/);
  });

  it('accepts the gate only when it is the owner’s, on main, without a bypass, and approved in this run', async () => {
    assert.deepEqual(await run(), []);
    const refused = [
      [{ 'environments/google-ads': 404 }, /not set up/],
      [{ 'environments/google-ads': { protection_rules: [], deployment_branch_policy: null, can_admins_bypass: true } }, /no required reviewers[\s\S]*administrators can bypass[\s\S]*main branch/],
      [{ 'environments/google-ads': good(user(3)) }, /not exactly the expected person/],
      [{ 'environments/google-ads': good(user(OWNER), user(3)) }, /not exactly the expected person/],
      [{ 'environments/google-ads': { ...good(user(OWNER)), can_admins_bypass: true } }, /administrators can bypass/],
      [{ branches: [...MAIN, { name: '*' }] }, /main branch/],
      [{ 'actions/runs/7/approvals': [] }, /no approval is recorded/],
      [{ 'actions/runs/7/approvals': 404 }, /no approval is recorded/],
      [{ 'actions/runs/7/approvals': [approval('google-ads', 3)] }, /someone other than the expected person/],
      [{ 'actions/runs/7/approvals': [approval('google-ads', OWNER, 'rejected')] }, /no approval is recorded/],
      [{ 'actions/runs/7/approvals': [...ok, approval('production', OWNER)] }, /not for exactly one of the expected gates/],
    ];
    for (const [overrides, expected] of refused) assert.match((await run(overrides)).join('\n'), expected);
    await assert.rejects(run({ 'environments/google-ads': 403 }), /403/);
  });

  it('refuses a re-run, an unknown owner and an unknown gate set, and never changes which gates Gift Aid needs', () => {
    const settings = { PATH: process.env.PATH, GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1', OWNER_ID: '2' };
    const cli = (args, env) => spawnSync(process.execPath, ['scripts/check-deploy-gates.mjs', ...args], { encoding: 'utf8', env: { ...settings, ...env } });
    for (const [args, env, expected] of [
      [['google-ads'], { GITHUB_RUN_ATTEMPT: '2' }, /re-run/],
      [['google-ads'], { OWNER_ID: '' }, /owner is not known/],
      [['other'], {}, /gates to check are not known/],
      [['google-ads', 'x'], {}, /gates to check are not known/],
      [[], {}, /GIFTAID_TREASURER_GITHUB_ID/],
    ]) {
      const { status, stderr } = cli(args, env);
      assert.equal(status, 1);
      assert.match(stderr, expected);
    }
    assert.match(jobs['gift-aid'], /run: node scripts\/check-deploy-gates\.mjs$/m);
  });
});
