// T-091 (#165): owner-controlled recovery: manual resolution with a fixed reason code, replay of only the
// unresolved stage, the recovery view, and the additive workflow events behind them. Synthetic data only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { processDue } from '../../lib/donation/processor.ts';
import { RESOLUTION_REASONS, recoveryView, replayStage, resolveManually } from '../../lib/donation/recovery.ts';
import { TransitionError, applyEvent, dueStage, newWorkItem, reasonFits } from '../../lib/donation/workflow.ts';

const MIN = 60_000;
const T0 = Date.UTC(2026, 0, 1);
const REF = 'DW-00000000000000b1';

function captured() {
  let item = newWorkItem({ workRef: REF, amountPence: 1500, payloadRef: 'P-1', now: T0 });
  item = applyEvent(item, { type: 'order-created', orderId: 'O-1' }, T0);
  return applyEvent(item, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 1500, currency: 'GBP' }, T0);
}

/** A ledger whose item has a recorded donation and a receipt that has failed `n` times. */
async function receiptFailing(n = 2) {
  const ledger = new MemoryLedger();
  let item = captured();
  item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, T0);
  item = applyEvent(item, { type: 'stage-done', stage: 'recording', ref: '000000000000ec01' }, T0);
  for (let i = 0; i < n; i++) {
    item = applyEvent(item, { type: 'stage-started', stage: 'receipt' }, T0 + i);
    item = applyEvent(item, { type: 'stage-failed', stage: 'receipt', failure: 'rejected' }, T0 + i);
  }
  await ledger.create(item);
  return ledger;
}

describe('resolveManually (#165)', () => {
  it('needs the owner and a valid reason code; the audit records the actor, time and reason code only', async () => {
    const ledger = await receiptFailing();
    const base = { ledger, workRef: REF, stage: 'receipt', now: T0 + MIN };
    assert.deepEqual(await resolveManually({ ...base, actor: 'system', reason: 'receipt-sent-manually' }), { ok: false, reason: 'not-owner' });
    assert.deepEqual(await resolveManually({ ...base, actor: undefined, reason: 'receipt-sent-manually' }), { ok: false, reason: 'not-owner' });
    assert.deepEqual(await resolveManually({ ...base, actor: 'owner' }), { ok: false, reason: 'invalid-reason' });
    assert.deepEqual(await resolveManually({ ...base, actor: 'owner', reason: 'sent it to them by hand' }), { ok: false, reason: 'invalid-reason' });
    assert.deepEqual(await resolveManually({ ...base, actor: 'owner', reason: 'recorded-manually' }), { ok: false, reason: 'invalid-reason' }, 'reason must fit the stage');
    assert.deepEqual(await resolveManually({ ...base, actor: 'owner', stage: 'payment', reason: 'other' }), { ok: false, reason: 'invalid-stage' });
    assert.equal((await ledger.get(REF)).receipt.state, 'pending', 'nothing changed by the refusals');

    const r = await resolveManually({ ...base, actor: 'owner', reason: 'receipt-sent-manually' });
    assert.equal(r.ok, true);
    const item = await ledger.get(REF);
    assert.equal(item.receipt.state, 'manual');
    assert.deepEqual(item.audit.at(-1), { at: T0 + MIN, event: 'stage-resolved-manually', actor: 'owner', reason: 'receipt-sent-manually' });
    assert.equal(item.payment.state, 'captured');
    assert.equal(item.recording.ref, '000000000000ec01');
    assert.ok(await ledger.get(REF), 'never deleted');
  });

  it('every reason code fits at least one stage, and the codes are a fixed set', () => {
    assert.deepEqual(Object.keys(RESOLUTION_REASONS).sort(), [
      'duplicate-of-existing-record', 'other', 'receipt-not-required', 'receipt-sent-manually', 'recorded-manually',
    ]);
    for (const reason of Object.keys(RESOLUTION_REASONS)) assert.ok(reasonFits(reason, 'recording') || reasonFits(reason, 'receipt'));
  });

  it('is refused for an unpaid item, a stage already done, or a stage not yet started', async () => {
    const ledger = new MemoryLedger();
    let unpaid = newWorkItem({ workRef: REF, amountPence: 1500, payloadRef: null, now: T0 });
    unpaid = applyEvent(unpaid, { type: 'order-created', orderId: 'O-1' }, T0);
    await ledger.create(unpaid);
    assert.deepEqual(await resolveManually({ ledger, workRef: REF, stage: 'recording', reason: 'other', actor: 'owner', now: T0 }), { ok: false, reason: 'not-allowed' });

    const paid = await receiptFailing();
    assert.deepEqual(await resolveManually({ ledger: paid, workRef: REF, stage: 'recording', reason: 'recorded-manually', actor: 'owner', now: T0 }), { ok: false, reason: 'not-allowed' }, 'already recorded');

    const fresh = new MemoryLedger();
    await fresh.create(captured());
    assert.deepEqual(await resolveManually({ ledger: fresh, workRef: REF, stage: 'receipt', reason: 'receipt-not-required', actor: 'owner', now: T0 }), { ok: false, reason: 'not-allowed' }, 'receipt not started');
    assert.deepEqual(await resolveManually({ ledger: fresh, workRef: 'DW-ffffffffffffffff', stage: 'receipt', reason: 'other', actor: 'owner', now: T0 }), { ok: false, reason: 'not-found' });
  });

  it('cannot run while a worker holds the item', async () => {
    const ledger = await receiptFailing();
    await ledger.claim(REF, 'processor', MIN, T0);
    assert.deepEqual(await resolveManually({ ledger, workRef: REF, stage: 'receipt', reason: 'other', actor: 'owner', now: T0 + 1 }), { ok: false, reason: 'busy' });
    assert.equal((await resolveManually({ ledger, workRef: REF, stage: 'receipt', reason: 'other', actor: 'owner', now: T0 + MIN })).ok, true, 'after the lease');
  });

  it('a resolved recording lets the receipt proceed; the workflow refuses a reason that does not fit the stage', () => {
    let item = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, T0);
    item = applyEvent(item, { type: 'stage-failed', stage: 'recording', failure: 'rejected' }, T0);
    assert.throws(() => applyEvent(item, { type: 'stage-resolved-manually', stage: 'recording', reason: 'receipt-not-required' }, T0, 'owner'), TransitionError);
    assert.throws(() => applyEvent(item, { type: 'stage-resolved-manually', stage: 'recording', reason: 'free text' }, T0, 'owner'), TransitionError);
    item = applyEvent(item, { type: 'stage-resolved-manually', stage: 'recording', reason: 'duplicate-of-existing-record' }, T0, 'owner');
    assert.equal(item.receipt.state, 'pending');
  });
});

describe('replayStage (#165)', () => {
  it('makes only the failed, unsettled stage due now; payment and recording untouched; owner only', async () => {
    const ledger = await receiptFailing(5);
    const before = await ledger.get(REF);
    const now = T0 + 2 * MIN;
    assert.ok(before.receipt.nextAttemptAt > now);
    assert.equal(dueStage(before, now), null);
    assert.deepEqual(await replayStage({ ledger, workRef: REF, stage: 'receipt', actor: 'system', now }), { ok: false, reason: 'not-owner' });
    assert.deepEqual(await replayStage({ ledger, workRef: REF, stage: 'recording', actor: 'owner', now }), { ok: false, reason: 'not-allowed' }, 'recording is done: never replayed');
    const r = await replayStage({ ledger, workRef: REF, stage: 'receipt', actor: 'owner', now });
    assert.equal(r.ok, true);
    const after = await ledger.get(REF);
    assert.equal(after.receipt.nextAttemptAt, now);
    assert.equal(after.receipt.attempts, 5, 'attempt count kept');
    assert.deepEqual(after.payment, before.payment);
    assert.deepEqual(after.recording, before.recording);
    assert.equal(after.audit.at(-1).event, 'stage-replay-requested');
    assert.equal(after.audit.at(-1).actor, 'owner');

    const calls = { record: 0, sendReceipt: 0 };
    const steps = {
      reconcileCapture: async () => assert.fail('no capture work'),
      record: async () => (calls.record++, { status: 'done', ref: '000000000000ec0f' }),
      recordUnsuccessful: async () => ({ status: 'done', ref: '000000000000ec0e' }),
      lookupRecord: async () => assert.fail('recording is done'),
      sendReceipt: async () => (calls.sendReceipt++, { status: 'done', ref: '000000000000a5e1' }),
      lookupReceipt: async () => ({ status: 'not-done' }),
    };
    await processDue({ ledger, now, leaseMs: MIN, limit: 5, steps });
    assert.deepEqual(calls, { record: 0, sendReceipt: 1 });
    assert.equal((await ledger.get(REF)).receipt.state, 'done');
  });

  it('is refused for a stage that never failed, a settled stage, or an unpaid item', async () => {
    const fresh = new MemoryLedger();
    await fresh.create(captured());
    assert.deepEqual(await replayStage({ ledger: fresh, workRef: REF, stage: 'recording', actor: 'owner', now: T0 }), { ok: false, reason: 'not-allowed' });
    const resolved = await receiptFailing();
    await resolveManually({ ledger: resolved, workRef: REF, stage: 'receipt', reason: 'receipt-not-required', actor: 'owner', now: T0 });
    assert.deepEqual(await replayStage({ ledger: resolved, workRef: REF, stage: 'receipt', actor: 'owner', now: T0 }), { ok: false, reason: 'not-allowed' });
    let unpaid = newWorkItem({ workRef: REF, amountPence: 1500, payloadRef: null, now: T0 });
    assert.throws(() => applyEvent(unpaid, { type: 'stage-replay-requested', stage: 'recording' }, T0, 'owner'), TransitionError);
    unpaid = applyEvent(unpaid, { type: 'order-created', orderId: 'O' }, T0);
    assert.throws(() => applyEvent(unpaid, { type: 'stage-replay-requested', stage: 'recording' }, T0, 'owner'), TransitionError);
  });
});

describe('recoveryView and lookup events (#165)', () => {
  it('lists failed, unsettled stages as PII-free rows; settled and untouched items are absent', async () => {
    const failing = await (await receiptFailing(2)).get(REF);
    const ok = captured();
    const rows = recoveryView([ok, failing]);
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0]).sort(), ['attempts', 'failure', 'nextAttemptAt', 'stage', 'state', 'updatedAt', 'workRef']);
    assert.deepEqual([rows[0].workRef, rows[0].stage, rows[0].failure, rows[0].attempts], [REF, 'receipt', 'rejected', 2]);
    assert.doesNotMatch(JSON.stringify(rows), /@|P-1|O-1|C-1|REC-1|1500/);
  });

  it('stage-lookup-failed keeps an uncertain stage uncertain, counts the attempt and reschedules it', () => {
    let item = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, T0);
    item = applyEvent(item, { type: 'stage-uncertain', stage: 'recording' }, T0);
    item = applyEvent(item, { type: 'stage-lookup-failed', stage: 'recording', failure: 'unavailable' }, T0 + MIN);
    assert.deepEqual([item.recording.state, item.recording.attempts, item.recording.lastFailure, item.recording.nextAttemptAt], ['uncertain', 2, 'unavailable', T0 + 6 * MIN]);
    assert.throws(() => applyEvent(captured(), { type: 'stage-lookup-failed', stage: 'recording', failure: 'timeout' }, T0), TransitionError);
  });

  it('a stage left in progress is listed as due so an expired lease can be taken over', () => {
    const item = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, T0);
    assert.equal(dueStage(item, T0), 'recording');
  });
});
