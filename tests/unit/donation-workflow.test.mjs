// T-086 (#160): the donation workflow state model (lib/donation/workflow.ts). Synthetic references only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RETRY_DELAYS_MS,
  TransitionError,
  applyEvent,
  dueStage,
  inRecovery,
  isCaptureId,
  isStageRef,
  isWorkRef,
  newWorkItem,
  newWorkRef,
  payloadRemovable,
  paypalRequestId,
  retryDelayMs,
  workflowComplete,
} from '../../lib/donation/workflow.ts';

const REF = 'DW-0123456789abcdef';
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Applies events in order, at increasing times; returns the final item. */
function run(events, item = newWorkItem({ workRef: REF, amountPence: 5100, payloadRef: 'P-1', now: 0 })) {
  return events.reduce((acc, e, i) => applyEvent(acc, e, (i + 1) * 1000), item);
}
const captured = () =>
  run([
    { type: 'order-created', orderId: 'ORDER-1' },
    { type: 'capture-requested' },
    { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 5100, currency: 'GBP' },
  ]);

describe('work references and idempotency keys (#160)', () => {
  it('are opaque and stable', () => {
    const ref = newWorkRef(() => '0123abcd-4567-89ef-0123-456789abcdef');
    assert.equal(ref, 'DW-0123abcd456789ef');
    assert.ok(isWorkRef(ref) && isWorkRef(newWorkRef()));
    assert.ok(!isWorkRef('DW-123') && !isWorkRef('dw-0123456789abcdef') && !isWorkRef(null));
    assert.equal(paypalRequestId(REF, 'capture'), `${REF}-capture`, 'the same work item always sends the same capture key');
    assert.throws(() => paypalRequestId('x', 'create'), TypeError);
  });

  it('new work items hold no personal data: only references, amounts, states and times', () => {
    const item = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: 'P-9', now: 5 });
    assert.deepEqual(Object.keys(item).sort(), [
      'amountPence', 'audit', 'createdAt', 'currency', 'payloadRef', 'payloadRemoved', 'payment', 'receipt', 'recording', 'schema', 'updatedAt', 'version', 'workRef',
    ]);
    assert.throws(() => newWorkItem({ workRef: REF, amountPence: 0, payloadRef: null, now: 0 }), RangeError);
    assert.throws(() => newWorkItem({ workRef: REF, amountPence: 1.5, payloadRef: null, now: 0 }), RangeError);
    assert.throws(() => newWorkItem({ workRef: 'bad', amountPence: 1, payloadRef: null, now: 0 }), TypeError);
  });
});

describe('payment states (#160)', () => {
  it('pending → order created → capture requested → captured, with an audit entry per change', () => {
    const item = captured();
    assert.equal(item.payment.state, 'captured');
    assert.equal(item.payment.captureId, 'SYNTH0CAPTURE01');
    assert.equal(item.version, 4);
    assert.deepEqual(item.audit.map((a) => a.event), ['order-created', 'capture-requested', 'capture-verified']);
    assert.equal(item.recording.state, 'pending', 'recording becomes due as soon as the payment is verified');
    assert.equal(item.receipt.state, 'not-started', 'the receipt waits for the recording');
  });

  it('a repeated event is a no-op returning the same object (duplicate request, refresh, webhook replay)', () => {
    const item = captured();
    assert.equal(applyEvent(item, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 5100, currency: 'GBP' }, 9), item);
    const ordered = run([{ type: 'order-created', orderId: 'ORDER-1' }]);
    assert.equal(applyEvent(ordered, { type: 'order-created', orderId: 'ORDER-1' }, 9), ordered);
  });

  it('an uncertain capture must be reconciled before any retry: capture-unknown is due as reconcile-capture', () => {
    const unknown = run([{ type: 'order-created', orderId: 'O' }, { type: 'capture-requested' }, { type: 'capture-unknown' }]);
    assert.equal(unknown.payment.state, 'capture-unknown');
    assert.equal(dueStage(unknown, 0), 'reconcile-capture');
    // Reconciliation finds the capture did happen: verified, no second capture request needed.
    const reconciled = applyEvent(unknown, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 5100, currency: 'GBP' }, 99);
    assert.equal(reconciled.payment.state, 'captured');
    assert.equal(reconciled.audit.filter((a) => a.event === 'capture-requested').length, 1);
  });

  it('refuses a second, different capture for one work item, and a capture that does not match the amount', () => {
    assert.throws(() => applyEvent(captured(), { type: 'capture-verified', captureId: 'SYNTH0CAPTURE02', amountPence: 5100, currency: 'GBP' }, 9), TransitionError);
    const pending = run([{ type: 'order-created', orderId: 'O' }, { type: 'capture-requested' }]);
    assert.throws(() => applyEvent(pending, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE03', amountPence: 5000, currency: 'GBP' }, 9), TransitionError);
  });

  it('terminal payments stay terminal: no capture after failure or cancellation, no cancellation after capture', () => {
    const failed = run([{ type: 'order-created', orderId: 'O' }, { type: 'payment-failed' }]);
    assert.throws(() => applyEvent(failed, { type: 'capture-requested' }, 9), TransitionError);
    const cancelled = run([{ type: 'order-created', orderId: 'O' }, { type: 'payment-cancelled' }]);
    assert.throws(() => applyEvent(cancelled, { type: 'capture-requested' }, 9), TransitionError);
    assert.throws(() => applyEvent(captured(), { type: 'payment-cancelled' }, 9), TransitionError);
    assert.throws(() => applyEvent(captured(), { type: 'payment-failed' }, 9), TransitionError);
    assert.ok(!workflowComplete(failed) && !workflowComplete(cancelled), 'still active: the unsuccessful record comes first');
  });
});

describe('recording and receipt stages are independent of the payment (#160)', () => {
  it('a failed recording never changes the payment and is retried on the agreed schedule', () => {
    let item = captured();
    for (const [n, delay] of [[1, MIN], [2, 5 * MIN], [3, 15 * MIN], [4, HOUR], [5, 6 * HOUR], [6, 6 * HOUR]]) {
      item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, n * 10);
      item = applyEvent(item, { type: 'stage-failed', stage: 'recording', failure: 'unavailable' }, n * 10);
      assert.equal(item.recording.attempts, n);
      assert.equal(item.recording.nextAttemptAt, n * 10 + delay, `attempt ${n}`);
      assert.equal(item.payment.state, 'captured', 'payment untouched');
      assert.equal(dueStage(item, n * 10), null, 'not due before the delay');
      assert.equal(dueStage(item, n * 10 + delay), 'recording');
    }
    assert.ok(inRecovery(item), 'shown in the recovery view');
    assert.ok(!workflowComplete(item), 'never discarded automatically');
  });

  it('an uncertain recording (timeout after sending) waits, then is looked up before repeating', () => {
    let item = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, 10);
    item = applyEvent(item, { type: 'stage-uncertain', stage: 'recording' }, 10);
    assert.equal(item.recording.state, 'uncertain');
    assert.equal(dueStage(item, 10 + MIN), 'recording');
    // The lookup finds the row was written: done, without a second write.
    item = applyEvent(item, { type: 'stage-done', stage: 'recording', ref: REF }, 20 + MIN);
    assert.equal(item.recording.state, 'done');
    assert.equal(item.receipt.state, 'pending', 'the receipt becomes due once the donation is recorded');
  });

  it('the receipt cannot start before the recording is settled; a failed receipt leaves payment and recording alone', () => {
    let item = captured();
    assert.throws(() => applyEvent(item, { type: 'stage-started', stage: 'receipt' }, 9), TransitionError);
    item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, 10);
    item = applyEvent(item, { type: 'stage-done', stage: 'recording', ref: REF }, 11);
    item = applyEvent(item, { type: 'stage-started', stage: 'receipt' }, 12);
    item = applyEvent(item, { type: 'stage-failed', stage: 'receipt', failure: 'timeout' }, 13);
    assert.equal(item.payment.state, 'captured');
    assert.equal(item.recording.state, 'done');
    assert.equal(item.receipt.state, 'pending');
    assert.equal(dueStage(item, 13 + MIN), 'receipt');
  });

  it('a stage is done once; a different reference for the same stage is refused', () => {
    let item = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, 10);
    item = applyEvent(item, { type: 'stage-done', stage: 'recording', ref: REF }, 11);
    assert.equal(applyEvent(item, { type: 'stage-done', stage: 'recording', ref: REF }, 12), item);
    assert.throws(() => applyEvent(item, { type: 'stage-done', stage: 'recording', ref: '0000000000000ec2' }, 12), TransitionError);
  });

  it('manual resolution settles a stage, is audited as the owner, and needs a captured payment', () => {
    let item = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, 10);
    item = applyEvent(item, { type: 'stage-failed', stage: 'recording', failure: 'rejected' }, 11);
    item = applyEvent(item, { type: 'stage-resolved-manually', stage: 'recording' }, 12, 'owner');
    assert.equal(item.recording.state, 'manual');
    assert.equal(item.audit.at(-1).actor, 'owner');
    assert.equal(item.receipt.state, 'pending');
    const unpaid = run([{ type: 'order-created', orderId: 'O' }]);
    assert.throws(() => applyEvent(unpaid, { type: 'stage-resolved-manually', stage: 'recording' }, 9, 'owner'), TransitionError);
  });
});

describe('downstream references are opaque ids, never free text or PII (#165 QA)', () => {
  it('stage references: the work reference, the receipt key or a 16-hex provider id only', () => {
    for (const ok of [REF, `${REF}-receipt`, '18c2f0a1b2c3d4e5']) assert.ok(isStageRef(ok), ok);
    for (const bad of ['', 'R-1', 'MWT-D-1', `${REF}-Receipt`, `${REF}-receipt-x`, 'donor' + '@' + 'example.org', 'Jane Smith', '07700900123', '18c2f0a1b2c3d4e', 7, null])
      assert.ok(!isStageRef(bad), String(bad));
  });

  it('capture ids: 10–32 upper-case letters and digits with at least one letter', () => {
    for (const ok of ['SYNTH0CAPTURE01', '1AB23456CD789012E']) assert.ok(isCaptureId(ok), ok);
    for (const bad of ['C-1', 'CAPTURE-1', 'cap0000000001', '07700900123', '1234567890123456', 'A'.repeat(33), 'SHORT1', 'donor' + '@' + 'example.org', null])
      assert.ok(!isCaptureId(bad), String(bad));
  });

  it('applyEvent refuses a malformed capture id or stage reference, storing nothing', () => {
    const pending = run([{ type: 'order-created', orderId: 'O' }, { type: 'capture-requested' }]);
    assert.throws(() => applyEvent(pending, { type: 'capture-verified', captureId: 'donor' + '@' + 'example.org', amountPence: 5100, currency: 'GBP' }, 9), TransitionError);
    const started = applyEvent(captured(), { type: 'stage-started', stage: 'recording' }, 10);
    assert.throws(() => applyEvent(started, { type: 'stage-done', stage: 'recording', ref: 'Jane Smith' }, 11), TransitionError);
    assert.equal(started.recording.ref, null);
  });
});

describe('temporary payload lifecycle (#160)', () => {
  it('the payload is removable only when payment, recording and receipt are all settled', () => {
    let item = captured();
    assert.equal(payloadRemovable(item), false);
    assert.throws(() => applyEvent(item, { type: 'payload-removed' }, 9), TransitionError);
    item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, 10);
    item = applyEvent(item, { type: 'stage-done', stage: 'recording', ref: REF }, 11);
    assert.equal(payloadRemovable(item), false, 'still needed for the receipt');
    item = applyEvent(item, { type: 'stage-started', stage: 'receipt' }, 12);
    item = applyEvent(item, { type: 'stage-done', stage: 'receipt', ref: `${REF}-receipt` }, 13);
    assert.equal(payloadRemovable(item), true);
    item = applyEvent(item, { type: 'payload-removed' }, 14);
    assert.equal(item.payloadRemoved, true);
    assert.equal(item.payment.captureId, 'SYNTH0CAPTURE01', 'the PII-free metadata stays for audit and reconciliation');
    assert.equal(applyEvent(item, { type: 'payload-removed' }, 15), item);
  });

  it('a failed or cancelled payment keeps its payload until the unsuccessful record is confirmed (#165 owner direction)', () => {
    for (const ending of [{ type: 'payment-failed' }, { type: 'payment-cancelled' }]) {
      let item = run([{ type: 'order-created', orderId: 'O' }, ending]);
      assert.equal(item.recording.state, 'pending', 'the failed/abandoned record is due');
      assert.equal(dueStage(item, item.updatedAt), 'recording');
      assert.equal(payloadRemovable(item), false);
      assert.throws(() => applyEvent(item, { type: 'payload-removed' }, 9), TransitionError);
      item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, 10);
      assert.equal(payloadRemovable(item), false, 'not while the write is in progress');
      item = applyEvent(item, { type: 'stage-done', stage: 'recording', ref: REF }, 11);
      assert.equal(item.receipt.state, 'not-started', 'never a receipt for an unpaid donation');
      assert.ok(workflowComplete(item));
      assert.equal(dueStage(item, 99), null);
      item = applyEvent(item, { type: 'payload-removed' }, 12);
      assert.equal(item.payloadRemoved, true);
    }
  });

  it('an unsuccessful payment with no donor details (no payload) has nothing to record and is complete', () => {
    let item = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: 0 });
    item = applyEvent(item, { type: 'payment-cancelled' }, 1);
    assert.equal(item.recording.state, 'not-started');
    assert.ok(workflowComplete(item));
    assert.equal(dueStage(item, 1), null);
  });

  it('a failing unsuccessful record is retried on the schedule, stays in recovery, never starts a receipt or a capture', () => {
    let item = run([{ type: 'order-created', orderId: 'O' }, { type: 'payment-failed' }]);
    for (let n = 1; n <= 5; n++) {
      item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, n * 100);
      item = applyEvent(item, { type: 'stage-failed', stage: 'recording', failure: 'unavailable' }, n * 100);
      assert.equal(item.recording.nextAttemptAt, n * 100 + retryDelayMs(n));
    }
    assert.ok(inRecovery(item) && !workflowComplete(item) && !payloadRemovable(item));
    assert.throws(() => applyEvent(item, { type: 'stage-started', stage: 'receipt' }, 9999), TransitionError);
    assert.throws(() => applyEvent(item, { type: 'capture-requested' }, 9999), TransitionError);
    assert.equal(item.payment.state, 'failed');
  });

  it('the owner can resolve the unsuccessful record manually (audited); then the payload may go, still no receipt', () => {
    let item = run([{ type: 'order-created', orderId: 'O' }, { type: 'payment-cancelled' }]);
    item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, 10);
    item = applyEvent(item, { type: 'stage-failed', stage: 'recording', failure: 'rejected' }, 11);
    item = applyEvent(item, { type: 'stage-resolved-manually', stage: 'recording', reason: 'recorded-manually' }, 12, 'owner');
    assert.equal(item.recording.state, 'manual');
    assert.equal(item.audit.at(-1).actor, 'owner');
    assert.equal(item.receipt.state, 'not-started');
    assert.ok(payloadRemovable(item));
  });
});

describe('retry schedule (#121, owner 2026-12-06)', () => {
  it('is 1 min, 5 min, 15 min, 1 h, then every 6 h, forever', () => {
    assert.deepEqual(RETRY_DELAYS_MS, [MIN, 5 * MIN, 15 * MIN, HOUR]);
    assert.deepEqual([1, 2, 3, 4, 5, 6, 50].map(retryDelayMs), [MIN, 5 * MIN, 15 * MIN, HOUR, 6 * HOUR, 6 * HOUR, 6 * HOUR]);
    assert.throws(() => retryDelayMs(0), RangeError);
  });
});
