// T-091 (#165): the due-work processor, end to end against the in-memory ledger with a fake clock and synthetic,
// opaque references only. No network, no real data, nothing that can charge.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryLedger, recordEvent } from '../../lib/donation/ledger.ts';
import { DEFAULT_CAPTURE_GRACE_MS, processDue } from '../../lib/donation/processor.ts';
import { applyEvent, inRecovery, newWorkItem, workflowComplete } from '../../lib/donation/workflow.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 0, 1);
const LEASE = 2 * MIN;
const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;
const STEP_NAMES = ['reconcileCapture', 'record', 'lookupRecord', 'sendReceipt', 'lookupReceipt'];

/** Steps with call counters; each answer can be a value, a function of the call number, or a thrown error. */
function fakeSteps(answers = {}) {
  const calls = Object.fromEntries(STEP_NAMES.map((n) => [n, 0]));
  const defaults = {
    reconcileCapture: { status: 'unknown' },
    record: { status: 'done', ref: 'REC-1' },
    lookupRecord: { status: 'not-done' },
    sendReceipt: { status: 'done', ref: 'MSG-1' },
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
  item = applyEvent(item, { type: 'capture-verified', captureId: `CAP-${n}`, amountPence: 2500, currency: 'GBP' }, at);
  await ledger.create(item);
  return item;
}

const run = (ledger, now, steps, worker = 'w1', extra = {}) => processDue({ ledger, now, worker, leaseMs: LEASE, limit: 50, steps, ...extra });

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
    assert.equal(item.recording.ref, 'REC-1');
    assert.equal(item.receipt.ref, 'MSG-1');
    assert.ok(workflowComplete(item));
    assert.deepEqual(calls, { reconcileCapture: 0, record: 1, lookupRecord: 0, sendReceipt: 1, lookupReceipt: 0 });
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
    const { steps, calls } = fakeSteps({ record: { status: 'uncertain' }, lookupRecord: { status: 'done', ref: 'REC-9' } });
    assert.deepEqual((await run(ledger, T0, steps)).counts, { uncertain: 1 });
    assert.equal((await ledger.get(ref(1))).recording.state, 'uncertain');
    assert.equal((await run(ledger, T0 + MIN - 1, steps)).results.length, 0, 'waits for the retry delay');
    assert.deepEqual((await run(ledger, T0 + MIN, steps)).counts, { 'found-done': 1 });
    const item = await ledger.get(ref(1));
    assert.equal(item.recording.state, 'done');
    assert.equal(item.recording.ref, 'REC-9');
    assert.equal(calls.record, 1, 'never written twice');
    assert.equal(calls.lookupRecord, 1);
  });

  it('an uncertain receipt whose lookup says not sent is sent again, once, after the lookup', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const order = [];
    const { steps, calls } = fakeSteps({
      sendReceipt: (n) => (order.push(`send${n}`), n === 1 ? { status: 'uncertain' } : { status: 'done', ref: 'MSG-2' }),
      lookupReceipt: () => (order.push('lookup'), { status: 'not-done' }),
    });
    await run(ledger, T0, steps); // recording done
    await run(ledger, T0, steps); // receipt uncertain
    await run(ledger, T0 + MIN, steps); // lookup, then send
    assert.deepEqual(order, ['send1', 'lookup', 'send2']);
    assert.equal(calls.sendReceipt, 2);
    assert.equal((await ledger.get(ref(1))).receipt.ref, 'MSG-2');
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
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    // Worker A claims and starts the recording, then dies (no result recorded, lease never released).
    assert.equal((await ledger.claim(ref(1), 'A', LEASE, T0)).ok, true);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0);
    const { steps, calls } = fakeSteps({ lookupRecord: { status: 'done', ref: 'REC-A' } });
    assert.deepEqual((await run(ledger, T0 + LEASE - 1, steps, 'B')).counts, { 'skipped-held': 1 }, 'lease still held');
    assert.deepEqual((await run(ledger, T0 + LEASE, steps, 'B')).counts, { 'found-done': 1 });
    assert.equal(calls.record, 0, 'A had written it: B does not write it again');
    assert.equal((await ledger.get(ref(1))).recording.ref, 'REC-A');
  });

  it('a dead worker that had not written anything: the next worker looks it up, then runs the step once', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    await ledger.claim(ref(1), 'A', LEASE, T0);
    await recordEvent(ledger, ref(1), { type: 'stage-started', stage: 'recording' }, T0);
    const { steps, calls } = fakeSteps();
    assert.deepEqual((await run(ledger, T0 + LEASE, steps, 'B')).counts, { done: 1 });
    assert.equal(calls.lookupRecord, 1);
    assert.equal(calls.record, 1);
  });

  it('two overlapping workers: exactly one runs each step', async () => {
    const ledger = new MemoryLedger();
    for (let n = 1; n <= 5; n++) await capturedItem(ledger, n, T0 + n);
    const { steps, calls } = fakeSteps();
    const [a, b] = await Promise.all([run(ledger, T0 + 10, steps, 'A'), run(ledger, T0 + 10, steps, 'B')]);
    assert.equal((a.counts.done ?? 0) + (b.counts.done ?? 0), 5);
    assert.equal(calls.record, 5, 'each recording ran once');
    const [c, d] = await Promise.all([run(ledger, T0 + 20, steps, 'A'), run(ledger, T0 + 20, steps, 'B')]);
    assert.equal((c.counts.done ?? 0) + (d.counts.done ?? 0), 5);
    assert.equal(calls.sendReceipt, 5, 'each receipt sent once');
    for (let n = 1; n <= 5; n++) assert.ok(workflowComplete(await ledger.get(ref(n))));
  });

  it('releases the lease after each item, even when a step throws', async () => {
    const ledger = new MemoryLedger();
    await capturedItem(ledger);
    const { steps } = fakeSteps({ record: new Error('x') });
    await run(ledger, T0, steps, 'A');
    assert.equal((await ledger.claim(ref(1), 'B', LEASE, T0)).ok, true);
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
    const { steps } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'CAP-X', amountPence: 2500, currency: 'GBP' } });
    assert.deepEqual((await run(ledger, later, steps)).counts, { captured: 1 });
    const item = await ledger.get(ref(1));
    assert.equal(item.payment.state, 'captured');
    assert.equal(item.payment.captureId, 'CAP-X');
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
    const { steps } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'CAP-X', amountPence: 1, currency: 'GBP' } });
    assert.deepEqual((await run(ledger, later, steps)).counts, { 'needs-owner': 1 });
    assert.equal((await ledger.get(ref(1))).payment.state, 'capture-unknown');
  });

  it('the processor only ever touches the five injected steps: there is nothing it could call to charge', async () => {
    const ledger = new MemoryLedger();
    await unknownCapture(ledger, 1);
    await capturedItem(ledger, 2);
    const touched = new Set();
    const { steps: base } = fakeSteps({ reconcileCapture: { status: 'captured', captureId: 'CAP-X', amountPence: 2500, currency: 'GBP' } });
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
    assert.deepEqual(summary, { counts: { failed: 1 }, results: [{ workRef: ref(1), step: 'recording', outcome: 'failed' }] });
    assert.equal((await ledger.get(ref(1))).recording.lastFailure, 'invalid-response', 'unknown categories are normalised');
  });
});
