// T-114 (#201): the by-hand check of the deployed trial script (scripts/trial-ledger-check.mjs), run here against the
// sandboxed Donations.gs with one Sheet kept for every test, as the real one is. Synthetic data only; no network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, afterEach, describe, it } from 'node:test';
import { DonationScriptError, appsScriptLedger } from '../../lib/donation/appsScriptLedger.ts';
import { newWorkItem } from '../../lib/donation/workflow.ts';
import { LEDGER_ENV, LEDGER_SECRET, LEDGER_URL, loadDonationsScript } from '../helpers/donations-apps-script.mjs';
import { ledgerContract } from '../helpers/ledger-contract.mjs';
import { assertNoWork, explainFailure, trialLedgers, trialSettings } from '../helpers/trial-ledger.mjs';

const NOW = Date.UTC(2026, 11, 29, 12, 30);
const ITEM = (n) => newWorkItem({ workRef: `DW-${String(n).padStart(16, '0')}`, amountPence: 100, payloadRef: 'DP-0000000000000001', now: n });

function sandbox() {
  const script = loadDonationsScript({ clock: { now: NOW } });
  const { ledger } = appsScriptLedger(LEDGER_ENV, script.fetch, { now: () => script.clock.now });
  return { script, ledger };
}

describe('the ledger contract against one Sheet that keeps its rows (T-114)', () => {
  const { script, ledger } = sandbox();
  const trial = trialLedgers(ledger);
  afterEach(trial.retire);
  after(async () => {
    await assertNoWork(ledger, NOW); // a second run can start
    const refs = script.sheets.Workflow.data.slice(1).map((row) => row[0]);
    assert.ok(refs.length > 30, 'every test wrote to the same Sheet');
    assert.equal(new Set(refs).size, refs.length);
  });
  ledgerContract(trial.make, { realClock: { leaseMs: 45_000, wait: async (ms) => void (script.clock.now += ms) } });
});

describe('starting the trial ledger check (T-114)', () => {
  const TRIAL = { TRIAL_LEDGER_URL: LEDGER_URL, TRIAL_LEDGER_SECRET: LEDGER_SECRET };

  it('needs its own settings, never the website’s, and refuses to run in CI', () => {
    assert.deepEqual(trialSettings(TRIAL), LEDGER_ENV);
    for (const env of [{}, LEDGER_ENV, { ...TRIAL, TRIAL_LEDGER_SECRET: '' }, { ...TRIAL, TRIAL_LEDGER_URL: 'https://example.org/exec' }])
      assert.throws(() => trialSettings(env), /Set TRIAL_LEDGER_URL/);
    assert.throws(() => trialSettings({ ...TRIAL, CI: 'true' }), /never in CI/);
  });

  it('the command stops with exit code 2 before contacting anything when it is not set up', () => {
    const r = spawnSync(process.execPath, ['scripts/trial-ledger-check.mjs'], { encoding: 'utf8', env: { PATH: process.env.PATH, CI: 'true', ...TRIAL } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Nothing was contacted/);
    assert.ok(!`${r.stdout}${r.stderr}`.includes(LEDGER_SECRET));
  });

  it('is no part of any workflow or of npm test', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    for (const name of ['test', 'check', 'build']) assert.ok(!scripts[name].includes('trial'), name);
  });

  it('refuses a Sheet that already has work, real or left by a run that was stopped, and changes nothing', async () => {
    for (const createdAt of [NOW - 60_000, 5]) {
      const { script, ledger } = sandbox();
      const { item } = await ledger.create({ ...ITEM(1), createdAt, updatedAt: createdAt });
      await ledger.update(item.workRef, 1, { ...item, version: 2, payment: { ...item.payment, state: 'capture-unknown' } });
      const before = JSON.stringify(script.sheets.Workflow.data);
      await assert.rejects(assertNoWork(ledger, NOW), /Refused: this Sheet already has donation work/);
      assert.equal(JSON.stringify(script.sheets.Workflow.data), before);
    }
    await assertNoWork(sandbox().ledger, NOW);
  });

  it('explains a failed first call in fixed words', () => {
    for (const failure of ['misconfigured', 'invalid-response', 'rejected', 'timeout', 'unavailable'])
      assert.ok(explainFailure(new DonationScriptError(failure, false)).length > 20, failure);
    assert.equal(explainFailure(new Error('SYNTHETIC-DETAIL')).includes('SYNTHETIC-DETAIL'), false);
  });
});

describe('finishing the check’s own items (T-114)', () => {
  it('tries again when an answer is lost, and says so when it can’t finish one', async () => {
    const { script, ledger } = sandbox();
    const waits = [];
    const trial = trialLedgers(ledger, async (ms) => void waits.push(ms));
    await trial.make().create(ITEM(1));
    let lost = 1;
    script.transport.after = () => {
      if (lost-- > 0) throw new Error('simulated lost answer');
    };
    await trial.retire();
    assert.deepEqual(waits, [2000]);
    await trial.make().create(ITEM(2));
    script.transport.before = () => {
      throw new Error('simulated outage');
    };
    await assert.rejects(trial.retire(), /could not be marked finished/);
  });
});
