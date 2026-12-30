#!/usr/bin/env node
// Runs the shared ledger contract against the deployed TRIAL donations script (T-114, #201). By hand only, never in CI:
//   npm run trial:ledger
// Reads TRIAL_LEDGER_URL and TRIAL_LEDGER_SECRET from the environment or the git-ignored .dev.vars, and never prints them.
// It writes made-up work items (references, amounts and times, no donor details) to the trial Sheet's Workflow tab and
// marks each one finished afterwards. Run it before startProcessing. Guide: docs/DONATION-WORKFLOW.md.
// Exit codes: 0 every test passed, 1 a test failed, 2 it refused to start.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe } from 'node:test';
import { parseEnv } from 'node:util';
import { appsScriptLedger } from '../lib/donation/appsScriptLedger.ts';
import { ledgerContract } from '../tests/helpers/ledger-contract.mjs';
import { assertNoWork, explainFailure, trialLedgers, trialSettings } from '../tests/helpers/trial-ledger.mjs';

const LEASE_MS = 45_000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function start() {
  const file = existsSync('.dev.vars') ? parseEnv(readFileSync('.dev.vars', 'utf8')) : {};
  const { ledger } = appsScriptLedger(trialSettings({ ...file, ...process.env }), fetch);
  try {
    await assertNoWork(ledger);
  } catch (error) {
    throw new Error(error.message.startsWith('Refused') ? error.message : explainFailure(error), { cause: error });
  }
  return ledger;
}

let ledger;
try {
  ledger = await start();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const trial = trialLedgers(ledger);
describe('The deployed trial donations script meets the WorkLedger contract (#201)', () => {
  afterEach(trial.retire);
  ledgerContract(trial.make, { realClock: { leaseMs: LEASE_MS, wait } });
});
