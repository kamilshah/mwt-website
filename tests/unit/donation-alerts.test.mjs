// T-091 (#165): alert threshold, coalescing and privacy-minimised content. Synthetic opaque references only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALERT_KEYS, PROPOSED_ALERT_POLICY, alertRecipient, alertsToSend, formatAlertEmail, recordAlerts } from '../../lib/donation/alerts.ts';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { processDue } from '../../lib/donation/processor.ts';
import { resolveManually } from '../../lib/donation/recovery.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 0, 1);
const REF = 'DW-00000000000000a1';
const fail = {
  reconcileCapture: async () => ({ status: 'unknown' }),
  record: async () => ({ status: 'failed', failure: 'unavailable' }),
  lookupRecord: async () => ({ status: 'not-done' }),
  sendReceipt: async () => ({ status: 'failed', failure: 'unavailable' }),
  lookupReceipt: async () => ({ status: 'not-done' }),
};

async function failingItem() {
  const ledger = new MemoryLedger();
  let item = newWorkItem({ workRef: REF, amountPence: 1000, payloadRef: 'P-1', now: T0 });
  item = applyEvent(item, { type: 'order-created', orderId: 'O-1' }, T0);
  item = applyEvent(item, { type: 'capture-verified', captureId: 'C-1', amountPence: 1000, currency: 'GBP' }, T0);
  await ledger.create(item);
  return ledger;
}
const tick = (ledger, now) => processDue({ ledger, now, worker: 'w', leaseMs: MIN, limit: 10, steps: fail });

describe('alert policy (#165): PROPOSED default, awaiting the owner', () => {
  it('the proposed default is 3 failed attempts, then at most one repeat per item every 6 hours', () => {
    assert.deepEqual(PROPOSED_ALERT_POLICY, { threshold: 3, repeatEveryMs: 6 * HOUR });
  });

  it('first alert at the third failure (after the 15-minute retry), repeat suppressed within 6 h, repeated after 6 h', async () => {
    const ledger = await failingItem();
    let history = [];
    const check = async (now) => {
      const alerts = alertsToSend([await ledger.get(REF)], history, now);
      history = recordAlerts(history, alerts, now);
      return alerts;
    };
    await tick(ledger, T0); // attempt 1
    assert.equal((await check(T0)).length, 0);
    await tick(ledger, T0 + MIN); // attempt 2
    assert.equal((await check(T0 + MIN)).length, 0);
    await tick(ledger, T0 + 6 * MIN); // attempt 3
    const first = await check(T0 + 6 * MIN);
    assert.equal(first.length, 1);
    assert.equal(first[0].attempts, 3);
    await tick(ledger, T0 + 21 * MIN); // attempt 4
    assert.equal((await check(T0 + 21 * MIN)).length, 0, 'suppressed within 6 hours');
    await tick(ledger, T0 + 81 * MIN); // attempt 5
    assert.equal((await check(T0 + 6 * MIN + 6 * HOUR - 1)).length, 0);
    const repeat = await check(T0 + 6 * MIN + 6 * HOUR);
    assert.equal(repeat.length, 1, 'repeat after 6 hours while unresolved');
    assert.equal(history.length, 2);
    assert.deepEqual(Object.keys(history[0]).sort(), ['sentAt', 'stage', 'workRef']);
  });

  it('no alert once the stage is resolved by the owner, however long it has been', async () => {
    const ledger = await failingItem();
    for (const t of [T0, T0 + MIN, T0 + 6 * MIN]) await tick(ledger, t);
    assert.equal(alertsToSend([await ledger.get(REF)], [], T0 + 7 * MIN).length, 1);
    const r = await resolveManually({ ledger, workRef: REF, stage: 'recording', reason: 'recorded-manually', actor: 'owner', now: T0 + 8 * MIN });
    assert.equal(r.ok, true);
    assert.equal(alertsToSend([await ledger.get(REF)], [], T0 + 30 * HOUR).length, 0);
  });

  it('a policy is a parameter and is validated', async () => {
    const ledger = await failingItem();
    await tick(ledger, T0);
    const item = await ledger.get(REF);
    assert.equal(alertsToSend([item], [], T0, { threshold: 1, repeatEveryMs: HOUR }).length, 1);
    assert.throws(() => alertsToSend([item], [], T0, { threshold: 0, repeatEveryMs: HOUR }), RangeError);
    assert.throws(() => alertsToSend([item], [], T0, { threshold: 1, repeatEveryMs: 0 }), RangeError);
  });
});

describe('alert content is PII-free (#165)', () => {
  it('carries exactly the allowed keys, with ISO timestamps and no email-like or name-like strings', async () => {
    const ledger = await failingItem();
    for (const t of [T0, T0 + MIN, T0 + 6 * MIN]) await tick(ledger, t);
    const [alert] = alertsToSend([await ledger.get(REF)], [], T0 + 6 * MIN);
    assert.deepEqual(Object.keys(alert).sort(), [...ALERT_KEYS].sort());
    assert.deepEqual(Object.keys(alert).sort(), ['alertedAt', 'attempts', 'failure', 'lastChangeAt', 'nextAttemptAt', 'stage', 'workRef']);
    assert.equal(alert.workRef, REF);
    assert.equal(alert.failure, 'unavailable');
    for (const k of ['alertedAt', 'lastChangeAt', 'nextAttemptAt']) assert.match(alert[k], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const { subject, body } = formatAlertEmail([alert]);
    for (const text of [JSON.stringify(alert), subject, body]) {
      assert.doesNotMatch(text, /@/, 'no email-like strings');
      assert.doesNotMatch(text, /\b(Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z]/, 'no name-like strings');
      assert.doesNotMatch(text, /P-1|O-1|C-1/, 'no payload, order or capture references');
      assert.doesNotMatch(text, /1000|£/, 'no amount');
    }
    assert.ok(body.includes(REF));
  });

  it('the recipient comes only from DONATION_ALERT_TO; missing or malformed means no recipient', () => {
    const addr = ['ops', 'example.org'].join('@'); // assembled at runtime: no address in the repository
    assert.equal(alertRecipient({ DONATION_ALERT_TO: addr }), addr);
    assert.equal(alertRecipient({ DONATION_ALERT_TO: ` ${addr} ` }), addr);
    assert.equal(alertRecipient({}), null);
    assert.equal(alertRecipient({ DONATION_ALERT_TO: '' }), null);
    assert.equal(alertRecipient({ DONATION_ALERT_TO: 'not-an-address' }), null);
    assert.equal(alertRecipient({ DONATION_ALERT_TO: `${addr},${addr}` }), null);
  });
});
