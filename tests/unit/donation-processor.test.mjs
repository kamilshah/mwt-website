// T-091 (#165): the due-work processor, end to end against the in-memory ledger with a fake clock and synthetic,
// opaque references only. No network, no real data, nothing that can charge.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryLedger, recordEvent } from '../../lib/donation/ledger.ts';
import { DEFAULT_CAPTURE_GRACE_MS, newWorkerId, processDue } from '../../lib/donation/processor.ts';
import { applyEvent, inRecovery, newWorkItem, payloadRemovable, workflowComplete } from '../../lib/donation/workflow.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 0, 1);
const LEASE = 2 * MIN;
const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;
const STEP_NAMES = ['resendOrder', 'reconcileCapture', 'detailsHeld', 'record', 'recordUnsuccessful', 'lookupRecord', 'sendReceipt', 'lookupReceipt'];

/** Steps with call counters; each answer can be a value, a function of the call number, or a thrown error. */
function fakeSteps(answers = {}) {
  const calls = Object.fromEntries(STEP_NAMES.map((n) => [n, 0]));
  const defaults = {
    resendOrder: { status: 'unknown' },
    reconcileCapture: { status: 'unknown' },
    detailsHeld: 'held',
    record: { status: 'done', ref: '000000000000ec01' },
    recordUnsuccessful: { status: 'done', ref: '000000000000ec0e' },
    lookupRecord: { status: 'not-done' },
    sendReceipt: { status: 'done', ref: '000000000000a5e1' },
    lookupReceipt: { status: 'not-done' },
  };
  const steps = {};
  for (const name of STEP_NAMES) {
    steps[name] = async () => {
      calls[name] += 1;
      const a = name in answers ? answers[name] : defaults[name];
      const v = typeof a === 'function' ? a(calls[name]) : a;
      if (v instanceof Error) throw v;
      return v;
    };
  }
  return { steps, calls };
}

async function capturedItem(ledger, n = 1, at = T0) {
  let item = newWorkItem({ workRef: ref(n), amountPence: 2500, payloadRef: `P-${n}`, now: at });
  item = applyEvent(item, { type: 'order-created', orderId: `ORDER-${n}` }, at);
  item = applyEvent(item, { type: 'capture-requested' }, at);
  item = applyEvent(item, { type: 'capture-verified', captureId: `SYNTH0CAPTURE${String(n).padStart(4, '0')}`, amountPence: 2500, currency: 'GBP' }, at);
  await ledger.create(item);
  return item;
}

const run = (ledger, now, steps, extra = {}) => processDue({ ledger, now, leaseMs: LEASE, limit: 50, steps, ...extra });

describe('processDue: retries on the agreed schedule (#165)', () => {
  it('a failing recording is retried after 1 min, 5 min, 15 min, 1 h, then every 6 h, never early and never discarded', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps, calls } = fakeSteps({ record: { status: 'failed', failure: 'unavailable' } });
    let t = T0;
    assert.equal((await run(ledger, t, steps)).counts.failed, 1);
    const delays = [MIN, 5 * MIN, 15 * MIN, HOUR, 6 * HOUR, 6 * HOUR, 6 * HOUR, 6 * HOUR];
    for (const [i, delay] of delays.entries()) {
      const early = await run(ledger, t + delay - 1, steps);
      assert.equal(early.results.length, 0, `not due before ${delay} ms (attempt ${i + 2})`);
      t += delay;
      const summary = await run(ledger, t, steps);
      assert.deepEqual(summary.counts, { failed: 1 });
      const item = await ledger.get(ref(1));
      assert.equal(item.recording.attempts, i + 2);
      assert.equal(item.recording.nextAttemptAt, t + (i + 2 <= 4 ? [MIN, 5 * MIN, 15 * MIN, HOUR][i + 1] : 6 * HOUR));
    }
    assert.equal(calls.record, delays.length + 1, 'one attempt per due time');
    const item = await ledger.get(ref(1));
    assert.ok(inRecovery(item) && !workflowComplete(item), 'still there, in the recovery view: no automatic discard');
    assert.equal(item.payment.state, 'captured');
    assert.equal(calls.reconcileCapture, 0);
  });

  it('a thrown step error counts as the service being unavailable', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps } = fakeSteps({ record: new Error('boom with details that must not leak') });
    const summary = await run(ledger, T0, steps);
    assert.deepEqual(summary.counts, { failed: 1 });
    assert.equal((await ledger.get(ref(1))).recording.lastFailure, 'unavailable');
    assert.ok(!JSON.stringify(summary).includes('boom'), 'error messages never reach the summary');
  });

  it('a recording that succeeds moves on to the receipt in the next run; the item is then complete', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps, calls } = fakeSteps();
    assert.deepEqual((await run(ledger, T0, steps)).counts, { done: 1 });
    assert.deepEqual((await run(ledger, T0 + 1, steps)).results, [{ workRef: ref(1), step: 'receipt', outcome: 'done' }]);
    const item = await ledger.get(ref(1));
    assert.equal(item.recording.ref, '000000000000ec01');
    assert.equal(item.receipt.ref, '000000000000a5e1');
    assert.ok(workflowComplete(item));
    assert.deepEqual(calls, { resendOrder: 0, reconcileCapture: 0, detailsHeld: 0, record: 1, recordUnsuccessful: 0, lookupRecord: 0, sendReceipt: 1, lookupReceipt: 0 });
    assert.equal((await run(ledger, T0 + 7 * HOUR, steps)).results.length, 0, 'nothing more to do');
  });
});

describe('processDue: partial success and uncertain outcomes (#165)', () => {
  it('recorded but the receipt keeps failing: only the receipt is retried, the recording never runs again', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps, calls } = fakeSteps({ sendReceipt: { status: 'failed', failure: 'rejected' } });
    let t = T0;
    await run(ledger, t, steps);
    for (const delay of [0, MIN, 5 * MIN, 15 * MIN, HOUR, 6 * HOUR]) {
      t += delay;
      await run(ledger, t, steps);
    }
    const item = await ledger.get(ref(1));
    assert.equal(calls.record, 1, 'recording ran once');
    assert.equal(calls.lookupRecord, 0);
    assert.equal(calls.sendReceipt, 6);
    assert.equal(item.recording.state, 'done');
    assert.equal(item.receipt.attempts, 6);
    assert.equal(item.payment.state, 'captured');
  });

  it('an uncertain recording is looked up first and not repeated when the lookup finds it done', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps, calls } = fakeSteps({ record: { status: 'uncertain' }, lookupRecord: { status: 'done', ref: '000000000000ec09' } });
    assert.deepEqual((await run(ledger, T0, steps)).counts, { uncertain: 1 });
    assert.equal((await ledger.get(ref(1))).recording.state, 'uncertain');
    assert.equal((await run(ledger, T0 + MIN - 1, steps)).results.length, 0, 'waits for the retry delay');
    assert.deepEqual((await run(ledger, T0 + MIN, steps)).counts, { 'found-done': 1 });
    const item = await ledger.get(ref(1));
    assert.equal(item.recording.state, 'done');
    assert.equal(item.recording.ref, '000000000000ec09');
    assert.equal(calls.record, 1, 'never written twice');
    assert.equal(calls.lookupRecord, 1);
  });

  it('an uncertain receipt whose lookup says not sent is sent again, once, after the lookup', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const order = [];
    const { steps, calls } = fakeSteps({
      sendReceipt: (n) => (order.push(`send${n}`), n === 1 ? { status: 'uncertain' } : { status: 'done', ref: '000000000000a5e2' }),
      lookupReceipt: () => (order.push('lookup'), { status: 'not-done' }),
    });
    await run(ledger, T0, steps); // recording done
    await run(ledger, T0, steps); // receipt uncertain
    await run(ledger, T0 + MIN, steps); // lookup, then send
    assert.deepEqual(order, ['send1', 'lookup', 'send2']);
    assert.equal(calls.sendReceipt, 2);
    assert.equal((await ledger.get(ref(1))).receipt.ref, '000000000000a5e2');
  });

  it('a lookup that cannot tell never repeats the step; it is looked up again on the schedule', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps, calls } = fakeSteps({ record: { status: 'uncertain' }, lookupRecord: { status: 'failed', failure: 'timeout' } });
    await run(ledger, T0, steps);
    assert.deepEqual((await run(ledger, T0 + MIN, steps)).counts, { 'lookup-failed': 1 });
    const item = await ledger.get(ref(1));
    assert.equal(item.recording.state, 'uncertain');
    assert.equal(item.recording.attempts, 2);
    assert.equal(item.recording.nextAttemptAt, T0 + MIN + 5 * MIN);
    assert.equal(calls.record, 1);
    await run(ledger, T0 + 6 * MIN, steps);
    assert.equal(calls.lookupRecord, 2);
    assert.equal(calls.record, 1);
  });

  it('a malformed "done" answer is treated as uncertain, so it is looked up rather than repeated', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps } = fakeSteps({ record: { status: 'done' } });
    assert.deepEqual((await run(ledger, T0, steps)).counts, { uncertain: 1 });
  });
});

describe('processDue: restarts and overlapping workers (#165)', () => {
  it('a worker that dies mid-step: once its lease expires another worker looks it up and finishes it without repeating', async () => {
    const clock = { now: T0 };
    const ledger = new MemoryLedger(() => clock.now);
    await capturedItem(ledger);
    // Worker A claims and starts the recording, then dies (no result recorded, lease never released).
    assert.equal((await ledger.claim(ref(1), 'A', LEASE)).ok, true);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0);
    const { steps, calls } = fakeSteps({ lookupRecord: { status: 'done', ref: '000000000000ec0a' } });
    clock.now = T0 + LEASE - 1;
    assert.deepEqual((await run(ledger, T0 + LEASE - 1, steps)).counts, { 'skipped-held': 1 }, 'lease still held');
    clock.now = T0 + LEASE;
    assert.deepEqual((await run(ledger, T0 + LEASE, steps)).counts, { 'found-done': 1 });
    assert.equal(calls.record, 0, 'A had written it: B does not write it again');
    assert.equal((await ledger.get(ref(1))).recording.ref, '000000000000ec0a');
  });

  it('a dead worker that had not written anything: the next worker looks it up, then runs the step once', async () => {
    const clock = { now: T0 };
    const ledger = new MemoryLedger(() => clock.now);
    await capturedItem(ledger);
    await ledger.claim(ref(1), 'A', LEASE);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0);
    const { steps, calls } = fakeSteps();
    clock.now = T0 + LEASE;
    assert.deepEqual((await run(ledger, T0 + LEASE, steps)).counts, { done: 1 });
    assert.equal(calls.lookupRecord, 1);
    assert.equal(calls.record, 1);
  });

  it('a run whose own clock is an hour fast cannot take over a step another worker still holds (T-103)', async () => {
    const ledger = new MemoryLedger(() => T0);
    await capturedItem(ledger);
    assert.equal((await ledger.claim(ref(1), 'A', LEASE)).ok, true);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0);
    const { steps, calls } = fakeSteps();
    assert.deepEqual((await run(ledger, T0 + 60 * MIN, steps)).counts, { 'skipped-held': 1 });
    assert.equal(calls.lookupRecord + calls.record, 0);
  });

  it('two overlapping workers: exactly one runs each step', async () => {
    const ledger = new MemoryLedger();
    for (let n = 1; n <= 5; n++) await capturedItem(ledger, n, T0 + n);
    const { steps, calls } = fakeSteps();
    const [a, b] = await Promise.all([run(ledger, T0 + 10, steps), run(ledger, T0 + 10, steps)]);
    assert.equal((a.counts.done ?? 0) + (b.counts.done ?? 0), 5);
    assert.equal(calls.record, 5, 'each recording ran once');
    const [c, d] = await Promise.all([run(ledger, T0 + 20, steps), run(ledger, T0 + 20, steps)]);
    assert.equal((c.counts.done ?? 0) + (d.counts.done ?? 0), 5);
    assert.equal(calls.sendReceipt, 5, 'each receipt sent once');
    for (let n = 1; n <= 5; n++) assert.ok(workflowComplete(await ledger.get(ref(n))));
  });

  it('each invocation takes its own random lease-holder id; a caller cannot choose it', async () => {
    const ids = new Set(Array.from({ length: 50 }, () => newWorkerId()));
    assert.equal(ids.size, 50);
    for (const id of ids) assert.match(id, /^W-[0-9a-f]{32}$/);
    const ledger = new MemoryLedger();
    const { steps } = fakeSteps();
    // A scheduler passing the same name to two overlapping runs (the old \`worker\` option) is ignored.
    const [a, b] = await Promise.all([run(ledger, T0, steps, { worker: 'same' }), run(ledger, T0, steps, { worker: 'same' })]);
    assert.notEqual(a.worker, b.worker);
    assert.notEqual(a.worker, 'same');
  });

  it('concurrent invocations at the same moment (default ids): each item is processed by exactly one of them', async () => {
    const ledger = new MemoryLedger();
    for (let n = 1; n <= 8; n++) await capturedItem(ledger, n, T0 + n);
    const { steps, calls } = fakeSteps();
    const runs = await Promise.all(Array.from({ length: 4 }, () => run(ledger, T0 + 10, steps)));
    assert.equal(new Set(runs.map((r) => r.worker)).size, 4);
    assert.equal(calls.record, 8, 'every recording ran exactly once');
    assert.equal(runs.reduce((n, r) => n + (r.counts.done ?? 0), 0), 8);
    const doneBy = runs.flatMap((r) => r.results.filter((x) => x.outcome === 'done').map((x) => x.workRef));
    assert.equal(new Set(doneBy).size, 8, 'no item processed twice');
  });

  it('same-identity hazard: the ledger lets a lease holder renew its own lease, which is why ids are never shared', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    // The WorkLedger contract (claim): the holder can extend. Two runs sharing one id would both hold the item.
    assert.equal((await ledger.claim(ref(1), 'W-shared', LEASE)).ok, true);
    assert.equal((await ledger.claim(ref(1), 'W-shared', LEASE)).ok, true, 'renewal by the same id');
    assert.deepEqual(await ledger.claim(ref(1), 'W-other', LEASE), { ok: false, reason: 'held' });
    await ledger.release(ref(1), 'W-shared');
    // processDue never shares: forcing a shared id is possible only through the test hook, and default runs differ.
    const { steps, calls } = fakeSteps({ record: async () => ({ status: 'done', ref: '000000000000ec01' }) });
    const [a, b] = await Promise.all([run(ledger, T0, steps), run(ledger, T0, steps)]);
    assert.notEqual(a.worker, b.worker);
    assert.equal(calls.record, 1, 'recorded once');
    assert.deepEqual([a.counts, b.counts].map((c) => c.done ?? 0).sort(), [0, 1]);
  });

  it('releases the lease after each item, even when a step throws', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps } = fakeSteps({ record: new Error('x') });
    await run(ledger, T0, steps);
    assert.equal((await ledger.claim(ref(1), 'B', LEASE)).ok, true);
  });
});

describe('processDue: downstream references must be opaque ids (#165 QA)', () => {
  const MALFORMED = [
    '', 'REC-1', 'x'.repeat(16), 'token' + '@' + 'example.org', 'Token Alpha', '99999999999', '9999999999999999x',
    'DW-0123456789abcdef-Receipt', 'DW-0123', '<b>ref</b>', 42, null, undefined, { ref: 'DW-0123456789abcdef' },
  ];

  for (const [stage, step] of [['recording', 'record'], ['receipt', 'sendReceipt']]) {
    it(`a "done" from ${step} with a malformed or PII-like reference is uncertain, never success`, async () => {
      for (const [i, bad] of MALFORMED.entries()) {
        const ledger = new MemoryLedger();
        let item = await capturedItem(ledger, i + 1);
        if (stage === 'receipt') {
          await recordEvent(ledger, item.workRef, { type: 'stage-started', stage: 'recording' }, T0);
          item = (await recordEvent(ledger, item.workRef, { type: 'stage-done', stage: 'recording', ref: item.workRef }, T0)).item;
        }
        const { steps } = fakeSteps({ [step]: { status: 'done', ref: bad } });
        assert.deepEqual((await run(ledger, T0, steps)).counts, { uncertain: 1 }, String(bad));
        const stored = await ledger.get(item.workRef);
        assert.equal(stored[stage].state, 'uncertain');
        assert.equal(stored[stage].ref, null, 'nothing stored');
        assert.doesNotMatch(JSON.stringify(stored), /@|Token|99999999999/);
      }
    });
  }

  it('a lookup "done" with a malformed reference is a failed lookup: the step is not repeated and not marked done', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0);
    await recordEvent(ledger, ref(1), { type: 'stage-uncertain', stage: 'recording' }, T0);
    const { steps, calls } = fakeSteps({ lookupRecord: { status: 'done', ref: 'Token Alpha' } });
    assert.deepEqual((await run(ledger, T0 + MIN, steps)).counts, { 'lookup-failed': 1 });
    assert.equal(calls.record, 0, 'never repeated on a malformed answer');
    const stored = await ledger.get(ref(1));
    assert.notEqual(stored.recording.state, 'done');
    assert.equal(stored.recording.lastFailure, 'invalid-response');
  });

  it('accepts the real formats: the work reference (#162), the receipt key (#163) and a 16-hex provider id (#142)', async () => {
    for (const [i, good] of [(n) => ref(n), (n) => `${ref(n)}-receipt`, () => '18c2f0a1b2c3d4e5'].entries()) {
      const ledger = new MemoryLedger();
      await capturedItem(ledger, i + 1);
      const { steps } = fakeSteps({ record: { status: 'done', ref: good(i + 1) } });
      assert.deepEqual((await run(ledger, T0, steps)).counts, { done: 1 });
      assert.equal((await ledger.get(ref(i + 1))).recording.ref, good(i + 1));
    }
  });

  it('a reconciled capture with a malformed or PII-like capture id stays unknown: never captured, never failed', async () => {
    for (const bad of ['CAP-X', 'cap0000000001', '99999999999', '12345678901234', 'A'.repeat(33), 'donor' + '@' + 'example.org']) {
      const ledger = new MemoryLedger();
      let item = newWorkItem({ workRef: ref(1), amountPence: 2500, payloadRef: null, now: T0 });
      item = applyEvent(item, { type: 'order-created', orderId: 'ORDER' }, T0);
      item = applyEvent(item, { type: 'capture-requested' }, T0);
      item = applyEvent(item, { type: 'capture-unknown' }, T0);
      await ledger.create(item);
      const { steps } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: bad, amountPence: 2500, currency: 'GBP' } });
      assert.deepEqual((await run(ledger, T0 + DEFAULT_CAPTURE_GRACE_MS, steps)).counts, { 'capture-unknown': 1 }, bad);
      const stored = await ledger.get(ref(1));
      assert.equal(stored.payment.state, 'capture-unknown');
      assert.equal(stored.payment.captureId, null);
    }
  });
});

describe('processDue: failed or cancelled payments write the unsuccessful record first (#165 owner direction)', () => {
  async function unsuccessful(ledger, n, ending, at = T0, payloadRef = `P-${n}`) {
    let item = newWorkItem({ workRef: ref(n), amountPence: 2500, payloadRef, now: at });
    item = applyEvent(item, { type: 'order-created', orderId: `ORDER-${n}` }, at);
    item = applyEvent(item, { type: ending }, at);
    await ledger.create(item);
    return item;
  }

  it('due selection: failed and cancelled items are due for recordUnsuccessful, never record, receipt or capture', async () => {
    const ledger = new MemoryLedger();
    await unsuccessful(ledger, 1, 'payment-failed', T0 + 1);
    await unsuccessful(ledger, 2, 'payment-cancelled', T0 + 2);
    await unsuccessful(ledger, 3, 'payment-cancelled', T0 + 3, null); // no donor details: nothing to record
    const { steps, calls } = fakeSteps();
    const summary = await run(ledger, T0 + 10, steps);
    assert.deepEqual(summary.results.map((r) => [r.workRef, r.step, r.outcome]), [
      [ref(1), 'recording', 'done'],
      [ref(2), 'recording', 'done'],
    ], 'oldest first; the item with no payload is not listed');
    assert.equal(calls.recordUnsuccessful, 2);
    assert.equal(calls.record + calls.sendReceipt + calls.reconcileCapture, 0);
    for (const n of [1, 2]) {
      const item = await ledger.get(ref(n));
      assert.ok(workflowComplete(item) && payloadRemovable(item));
      assert.equal(item.receipt.state, 'not-started', 'no receipt');
    }
    assert.equal((await run(ledger, T0 + 20, steps)).results.length, 0, 'nothing more to do');
  });

  it('payload retention: until the record is confirmed, the payload cannot be removed; a failing write is retried on the schedule', async () => {
    const ledger = new MemoryLedger();
    await unsuccessful(ledger, 1, 'payment-failed');
    const { steps, calls } = fakeSteps({ recordUnsuccessful: (n) => (n < 3 ? { status: 'failed', failure: 'unavailable' } : { status: 'done', ref: ref(1) }) });
    assert.deepEqual((await run(ledger, T0, steps)).counts, { failed: 1 });
    let item = await ledger.get(ref(1));
    assert.ok(!payloadRemovable(item) && inRecovery(item));
    assert.deepEqual(await recordEvent(ledger, ref(1), { type: 'payload-removed' }, T0).catch((e) => e.name), 'TransitionError');
    assert.equal((await run(ledger, T0 + MIN - 1, steps)).results.length, 0, 'not early');
    assert.deepEqual((await run(ledger, T0 + MIN, steps)).counts, { failed: 1 });
    assert.deepEqual((await run(ledger, T0 + 6 * MIN, steps)).counts, { done: 1 });
    assert.equal(calls.recordUnsuccessful, 3);
    item = await ledger.get(ref(1));
    assert.ok(payloadRemovable(item));
    assert.equal((await recordEvent(ledger, ref(1), { type: 'payload-removed' }, T0 + 7 * MIN)).ok, true);
  });

  it('restart: an uncertain or abandoned unsuccessful write is looked up first and never written twice', async () => {
    const clock = { now: T0 };
    const ledger = new MemoryLedger(() => clock.now);
    await unsuccessful(ledger, 1, 'payment-cancelled');
    await ledger.claim(ref(1), 'W-dead', LEASE);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0); // the worker dies here
    const { steps, calls } = fakeSteps({ lookupRecord: { status: 'done', ref: ref(1) } });
    clock.now = T0 + LEASE - 1;
    assert.deepEqual((await run(ledger, T0 + LEASE - 1, steps)).counts, { 'skipped-held': 1 });
    clock.now = T0 + LEASE;
    assert.deepEqual((await run(ledger, T0 + LEASE, steps)).counts, { 'found-done': 1 });
    assert.equal(calls.recordUnsuccessful, 0, 'found already written: not written again');
    assert.ok(payloadRemovable(await ledger.get(ref(1))));
  });

  it('ordering: a capture found not-captured on reconciliation becomes failed, then its unsuccessful record is written', async () => {
    const ledger = new MemoryLedger();
    let item = newWorkItem({ workRef: ref(1), amountPence: 2500, payloadRef: 'P-1', now: T0 });
    item = applyEvent(item, { type: 'order-created', orderId: 'ORDER' }, T0);
    item = applyEvent(item, { type: 'capture-requested' }, T0);
    item = applyEvent(item, { type: 'capture-unknown' }, T0);
    await ledger.create(item);
    const { steps, calls } = fakeSteps({ reconcileCapture: { status: 'not-captured' } });
    const later = T0 + DEFAULT_CAPTURE_GRACE_MS;
    assert.deepEqual((await run(ledger, later, steps)).counts, { 'not-captured': 1 });
    assert.ok(!payloadRemovable(await ledger.get(ref(1))), 'kept for the unsuccessful record');
    assert.deepEqual((await run(ledger, later, steps)).counts, { done: 1 });
    assert.equal(calls.recordUnsuccessful, 1);
    assert.equal(calls.record + calls.sendReceipt, 0);
    assert.ok(workflowComplete(await ledger.get(ref(1))));
  });
});

describe('processDue: capture reconciliation only reads, never charges (#165)', () => {
  async function unknownCapture(ledger, n = 1) {
    let item = newWorkItem({ workRef: ref(n), amountPence: 2500, payloadRef: null, now: T0 });
    item = applyEvent(item, { type: 'order-created', orderId: 'ORDER' }, T0);
    item = applyEvent(item, { type: 'capture-requested' }, T0);
    item = applyEvent(item, { type: 'capture-unknown' }, T0);
    await ledger.create(item);
  }
  const later = T0 + DEFAULT_CAPTURE_GRACE_MS;

  it('found captured: the capture is recorded and recording becomes due', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger);
    const { steps } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'SYNTH0CAPTURE9X1', amountPence: 2500, currency: 'GBP' } });
    assert.deepEqual((await run(ledger, later, steps)).counts, { captured: 1 });
    const item = await ledger.get(ref(1));
    assert.equal(item.payment.state, 'captured');
    assert.equal(item.payment.captureId, 'SYNTH0CAPTURE9X1');
    assert.equal(item.recording.state, 'pending');
  });

  it('found not captured: the payment is marked failed and nothing else happens', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger);
    const { steps, calls } = fakeSteps({ reconcileCapture: { status: 'not-captured' } });
    assert.deepEqual((await run(ledger, later, steps)).counts, { 'not-captured': 1 });
    assert.equal((await ledger.get(ref(1))).payment.state, 'failed');
    assert.equal(calls.record, 0);
    assert.equal((await run(ledger, later + 6 * HOUR, steps)).results.length, 0);
  });

  it('still unknown: left as it is and asked again on the next run', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger);
    const { steps, calls } = fakeSteps({ reconcileCapture: { status: 'unknown' } });
    assert.deepEqual((await run(ledger, later, steps)).counts, { 'capture-unknown': 1 });
    assert.equal((await ledger.get(ref(1))).payment.state, 'capture-unknown');
    await run(ledger, later + MIN, steps);
    assert.equal(calls.reconcileCapture, 2);
  });

  it('within the grace period a capture may still be completing: not reconciled yet', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger);
    const { steps, calls } = fakeSteps({ reconcileCapture: { status: 'not-captured' } });
    assert.deepEqual((await run(ledger, later - 1, steps)).counts, { 'capture-wait': 1 });
    assert.equal(calls.reconcileCapture, 0);
    assert.equal((await ledger.get(ref(1))).payment.state, 'capture-unknown');
  });

  it('a capture that does not match the amount is refused and left for the owner', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger);
    const { steps } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'SYNTH0CAPTURE9X1', amountPence: 1, currency: 'GBP' } });
    assert.deepEqual((await run(ledger, later, steps)).counts, { 'needs-owner': 1 });
    assert.equal((await ledger.get(ref(1))).payment.state, 'capture-unknown');
  });

  it('the processor only ever touches the injected steps: there is nothing it could call to charge', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger, 1);
    await capturedItem(ledger, 2);
    const touched = new Set();
    const { steps: base } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'SYNTH0CAPTURE9X1', amountPence: 2500, currency: 'GBP' } });
    const steps = new Proxy(
      { ...base, capture: () => assert.fail('capture must never be called'), createOrder: () => assert.fail('never') },
      { get: (target, key) => (touched.add(key), target[key]) },
    );
    for (let i = 0; i < 4; i++) await run(ledger, later + i * HOUR, steps);
    for (const key of touched) assert.ok(STEP_NAMES.includes(key), `unexpected step: ${String(key)}`);
    assert.ok(touched.has('reconcileCapture'));
    for (const n of [1, 2]) {
      const item = await ledger.get(ref(n));
      assert.equal(item.audit.filter((a) => a.event === 'capture-requested').length, 1, 'no second capture request');
    }
  });
});

describe('processDue: summary is PII-free (#165)', () => {
  it('holds only opaque references and fixed codes', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps } = fakeSteps({ record: { status: 'failed', failure: 'not-a-category' } });
    const summary = await run(ledger, T0, steps);
    assert.match(summary.worker, /^W-[0-9a-f]{32}$/, 'the run id is random and opaque');
    assert.deepEqual({ ...summary, worker: 'W' }, { worker: 'W', counts: { failed: 1 }, results: [{ workRef: ref(1), step: 'recording', outcome: 'failed' }], unreadable: 0 });
    assert.equal((await ledger.get(ref(1))).recording.lastFailure, 'invalid-response', 'unknown categories are normalised');
  });
});

describe('processDue: closing a checkout without an outcome (T-099, #191)', () => {
  const late = T0 + 24 * HOUR;
  const checkout = async (events = [], payloadRef = 'P-1') => {
    const ledger = new MemoryLedger();
    await ledger.create(events.reduce((i, e) => applyEvent(i, e, T0), newWorkItem({ workRef: ref(1), amountPence: 2500, payloadRef, now: T0 })));
    return ledger;
  };
  const ordered = [{ type: 'order-created', orderId: 'ORDER-1' }];

  it('an answer that isn’t clear closes nothing', async () => {
    const answers = [new Error('down'), { status: 'unknown' }, null, {}, { status: 'captured', captureId: 'not an id', amountPence: 2500, currency: 'GBP' }];
    for (const reconcileCapture of answers) {
      const ledger = await checkout(ordered);
      const { steps, calls } = fakeSteps({ reconcileCapture });
      assert.deepEqual((await run(ledger, late, steps)).counts, { 'checkout-unknown': 1 });
      assert.equal((await ledger.get(ref(1))).payment.state, 'order-created');
      assert.equal(calls.record + calls.recordUnsuccessful, 0);
    }
    for (const detailsHeld of [new Error('down'), 'unknown', null, true]) {
      const ledger = await checkout();
      assert.deepEqual((await run(ledger, late, fakeSteps({ detailsHeld }).steps)).counts, { 'checkout-unknown': 1 });
      assert.equal((await ledger.get(ref(1))).payment.state, 'pending');
    }
  });

  it('a capture for another amount is never accepted and never closed', async () => {
    const ledger = await checkout(ordered);
    const { steps } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'SYNTH0CAPTURE9X1', amountPence: 1, currency: 'GBP' } });
    assert.deepEqual((await run(ledger, late, steps)).counts, { 'needs-owner': 1 });
    assert.equal((await ledger.get(ref(1))).payment.state, 'order-created');
  });

  it('nothing is done while another worker, such as the capture endpoint, holds the item', async () => {
    const clock = { now: late };
    const ledger = new MemoryLedger(() => clock.now);
    await ledger.create(applyEvent(newWorkItem({ workRef: ref(1), amountPence: 2500, payloadRef: 'P-1', now: T0 }), ordered[0], T0));
    assert.equal((await ledger.claim(ref(1), 'capture-worker', MIN)).ok, true);
    const { steps, calls } = fakeSteps({ reconcileCapture: { status: 'not-captured' } });
    assert.deepEqual((await run(ledger, late, steps)).counts, { 'skipped-held': 1 });
    assert.equal(calls.reconcileCapture, 0);
  });

  it('with no donor details at all there is nothing to record', async () => {
    for (const [payloadRef, asked] of [[null, 0], ['P-1', 1]]) {
      const ledger = await checkout([], payloadRef);
      const { steps, calls } = fakeSteps({ detailsHeld: 'never-saved' });
      assert.deepEqual((await run(ledger, late, steps)).counts, { 'checkout-closed': 1 });
      const item = await ledger.get(ref(1));
      assert.deepEqual([item.payment.state, item.payloadRef, item.recording.state], ['cancelled', null, 'not-started']);
      assert.ok(workflowComplete(item));
      assert.equal(calls.detailsHeld, asked);
      assert.equal(calls.reconcileCapture + calls.recordUnsuccessful, 0);
    }
  });

  it('only a checkout without an order can be closed as having no details', async () => {
    const item = await (await checkout(ordered)).get(ref(1));
    assert.throws(() => applyEvent(item, { type: 'payment-cancelled', detailsHeld: false }, late));
  });
});
