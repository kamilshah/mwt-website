// T-114 (#201): lets the shared ledger contract (ledger-contract.mjs) run against a deployed, long-lived donations script.
// The contract was written for a ledger that starts empty for every test. A real Sheet keeps its rows, so this:
//   - swaps the contract's fixed references for random ones, new for every ledger, and back again in the answers;
//   - finishes every item it made once the test is over, so that the next test's lists hold none of them;
//   - refuses to start while the Sheet already lists work.
// Used by scripts/trial-ledger-check.mjs, and tested against the sandboxed script in tests/unit/trial-ledger.test.mjs.
import { randomBytes } from 'node:crypto';
import { DonationScriptError, donationScriptConfigured } from '../../lib/donation/appsScriptLedger.ts';

const HOUR = 3_600_000;
/** Tries for a clean-up call: the script can be busy, and a lost answer is looked up on the next try. */
const RETIRE_TRIES = 4;

/** The trial script's settings. Names of their own, so the website's settings, trial or live, are never picked up. */
export function trialSettings(env) {
  if (env.CI) throw new Error('Refused: this check is run by hand, never in CI. Nothing was contacted.');
  const settings = { DONATION_LEDGER_URL: env.TRIAL_LEDGER_URL, DONATION_LEDGER_SECRET: env.TRIAL_LEDGER_SECRET };
  if (!donationScriptConfigured(settings))
    throw new Error('Set TRIAL_LEDGER_URL (the trial script’s https://script.google.com/ web app address) and TRIAL_LEDGER_SECRET in .dev.vars. Nothing was contacted.');
  return settings;
}

/** What a failed first call most likely means, in fixed words: never an address, a secret or an answer from the script. */
export function explainFailure(error) {
  if (!(error instanceof DonationScriptError)) return 'The check stopped on an unexpected error.';
  return {
    misconfigured: 'The script refused the signature. Check that TRIAL_LEDGER_SECRET matches the script’s WEBHOOK_SECRET, and that this computer’s clock is right.',
    'invalid-response': 'The answer wasn’t from the donations script. Check the web app address, and that the deployment allows access to anyone.',
    rejected: 'The script didn’t accept the request. Check that the deployed copy is the current Donations.gs.',
    timeout: 'The script didn’t answer in time. Try again.',
    unavailable: 'The script couldn’t be reached. Check the web app address, then try again.',
  }[error.failure];
}

/**
 * Refuses unless the ledger has no work, now or at the made-up times the contract uses. That also catches a run that was
 * stopped before it could finish its own items.
 */
export async function assertNoWork(ledger, now = Date.now()) {
  for (const at of [now, now - (now % HOUR), 500 * HOUR])
    for (const list of ['due', 'settled'])
      if ((await ledger[list](at, 1)).length > 0) throw new Error('Refused: this Sheet already has donation work in it. Use a trial Sheet with no unfinished donations. Nothing was changed.');
}

/** `make()` gives the contract one ledger per test; `retire()` finishes the items that ledger made. */
export function trialLedgers(ledger, wait = (ms) => new Promise((done) => setTimeout(done, ms))) {
  let made = new Set();
  const make = () => {
    const real = new Map();
    const fixed = new Map();
    const out = (workRef) => {
      if (!real.has(workRef)) {
        const random = `DW-${randomBytes(8).toString('hex')}`;
        real.set(workRef, random);
        fixed.set(random, workRef);
      }
      return real.get(workRef);
    };
    const back = (item) => item && { ...item, workRef: fixed.get(item.workRef) ?? item.workRef };
    const list = (name) => async (now, limit, start) => (await ledger[name](now, limit, start)).map(back);
    return {
      async create(item) {
        const workRef = out(item.workRef);
        made.add(workRef); // before the call: a lost answer may still have made it
        const r = await ledger.create({ ...item, workRef });
        return { ...r, item: back(r.item) };
      },
      get: async (workRef) => back(await ledger.get(out(workRef))),
      async update(workRef, version, next) {
        const r = await ledger.update(out(workRef), version, { ...next, workRef: out(next.workRef) });
        return r.ok ? { ...r, item: back(r.item) } : r;
      },
      claim: (workRef, ...rest) => ledger.claim(out(workRef), ...rest),
      release: (workRef, worker) => ledger.release(out(workRef), worker),
      due: list('due'),
      settled: list('settled'),
    };
  };

  /** Marks one item finished with nothing left to remove. True once the Sheet says so. */
  const finish = async (workRef) => {
    const item = await ledger.get(workRef);
    if (!item || item.payloadRemoved) return true;
    const done = (stage) => ({ ...stage, state: 'done', nextAttemptAt: null });
    const next = { ...item, version: item.version + 1, payment: { ...item.payment, state: 'captured' }, recording: done(item.recording), receipt: done(item.receipt), payloadRemoved: true };
    return (await ledger.update(workRef, item.version, next)).ok;
  };
  const retire = async () => {
    const left = made;
    made = new Set();
    for (const workRef of left)
      for (let tries = 1; ; tries++) {
        const ok = await finish(workRef).catch(() => false);
        if (ok) break;
        if (tries === RETIRE_TRIES) throw new Error('A test item could not be marked finished. Clear the rows of the trial Sheet’s Workflow tab, below its headings, before running this again.');
        await wait(2000 * tries);
      }
  };
  return { make, retire };
}
