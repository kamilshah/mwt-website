// T-086 (#160): the behaviour every WorkLedger adapter must have (lib/donation/ledger.ts). The in-memory ledger
// runs it in tests/unit/donation-ledger.test.mjs; the Apps Script adapter runs the same suite against the sandboxed
// Donations.gs in tests/unit/donation-apps-script-ledger.test.mjs. `npm run trial:ledger` (T-114) runs it against the
// deployed trial script, whose clock can't be moved: with `realClock`, the lease tests wait for a short lease to end.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { CHECKOUT_EXPIRY_MS, ORDER_CHECKS_MS, ORDER_SEND_LIMIT_MS, applyEvent, dueStage, newWorkItem, workflowComplete } from '../../lib/donation/workflow.ts';

const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;

/** `realClock`: { leaseMs, wait }. `leaseMs` must be much longer than a few calls take; `wait(ms)` lets that time pass. */
export function ledgerContract(makeLedger, { realClock = null } = {}) {
  it('create is idempotent on workRef: a repeated create returns the stored item', async () => {
    const ledger = await makeLedger();
    const first = await ledger.create(newWorkItem({ workRef: ref(1), amountPence: 2500, payloadRef: 'P-1', now: 1 }));
    const again = await ledger.create(newWorkItem({ workRef: ref(1), amountPence: 9999, payloadRef: 'P-2', now: 2 }));
    assert.equal(first.created, true);
    assert.equal(again.created, false);
    assert.equal(again.item.amountPence, 2500, 'the stored item wins; a repeat cannot change the amount');
    assert.equal(again.item.payloadRef, 'P-1');
  });

  it('update is compare-and-set on version: a stale writer gets a conflict, not a lost update', async () => {
    const ledger = await makeLedger();
    const { item } = await ledger.create(newWorkItem({ workRef: ref(2), amountPence: 100, payloadRef: null, now: 1 }));
    const a = { ...item, version: item.version + 1, updatedAt: 2 };
    const b = { ...item, version: item.version + 1, updatedAt: 3 };
    assert.equal((await ledger.update(ref(2), item.version, a)).ok, true);
    assert.deepEqual(await ledger.update(ref(2), item.version, b), { ok: false, reason: 'conflict' });
    assert.equal((await ledger.get(ref(2))).updatedAt, 2);
    assert.deepEqual(await ledger.update(ref(99), 1, a), { ok: false, reason: 'not-found' });
  });

  it('returns copies: changing a returned item does not change the stored one', async () => {
    const ledger = await makeLedger();
    const { item } = await ledger.create(newWorkItem({ workRef: ref(3), amountPence: 100, payloadRef: null, now: 1 }));
    item.payment.state = 'captured';
    assert.equal((await ledger.get(ref(3))).payment.state, 'pending');
  });

  if (realClock) realClockLeases(makeLedger, realClock);
  else movedClockLeases(makeLedger);

  it('due lists only unfinished items with work due, oldest first, up to the limit', async () => {
    const ledger = await makeLedger();
    const make = async (n, createdAt, patch) => {
      const { item } = await ledger.create(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef: null, now: createdAt }));
      if (patch) await ledger.update(ref(n), item.version, { ...item, ...patch(item), version: item.version + 1 });
    };
    const captured = (nextAttemptAt) => (item) => ({
      payment: { ...item.payment, state: 'captured', captureId: 'SYNTH0CAPTURE01' },
      recording: { ...item.recording, state: 'pending', nextAttemptAt },
    });
    await make(10, 30, captured(100)); // due at 100
    await make(11, 10, captured(100)); // due at 100, older
    await make(12, 20, captured(5000)); // not due yet
    await make(13, 5, null); // payment pending: nothing for a worker to do
    await make(14, 1, (item) => ({ payment: { ...item.payment, state: 'capture-unknown' } })); // must be reconciled
    await make(15, 2, (item) => ({ payment: { ...item.payment, state: 'failed' } })); // finished
    assert.deepEqual((await ledger.due(100, 10)).map((i) => i.workRef), [ref(14), ref(11), ref(10)]);
    assert.deepEqual((await ledger.due(100, 2)).map((i) => i.workRef), [ref(14), ref(11)]);
    assert.deepEqual((await ledger.due(5000, 10)).map((i) => i.workRef), [ref(14), ref(11), ref(12), ref(10)]);
  });

  it('due lists abandoned steps and the record of a failed or cancelled payment, by the same rules as dueStage (T-091)', async () => {
    const ledger = await makeLedger();
    const all = [];
    const make = async (n, payloadRef, patch) => {
      const { item } = await ledger.create(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef, now: n }));
      const next = { ...item, ...patch(item), version: item.version + 1 };
      assert.equal((await ledger.update(ref(n), item.version, next)).ok, true);
      all.push(next);
    };
    const pay = (item, state) => ({ ...item.payment, state, captureId: state === 'captured' ? 'SYNTH0CAPTURE01' : null });
    const stage = (item, state, nextAttemptAt = null) => ({ ...item.recording, state, nextAttemptAt });
    const P = 'DP-0000000000000001';
    await make(20, P, (i) => ({ payment: pay(i, 'failed'), recording: stage(i, 'pending', 50) })); // the failed record is due
    await make(21, P, (i) => ({ payment: pay(i, 'cancelled'), recording: stage(i, 'uncertain', 50) })); // looked up next
    await make(22, P, (i) => ({ payment: pay(i, 'failed'), recording: stage(i, 'pending', 5000) })); // not yet
    await make(23, P, (i) => ({ payment: pay(i, 'failed'), recording: stage(i, 'done') })); // recorded: finished, no receipt
    await make(24, null, (i) => ({ payment: pay(i, 'failed') })); // no donor details to record: finished
    await make(25, P, (i) => ({ payment: pay(i, 'captured'), recording: stage(i, 'in-progress') })); // the worker may have died
    await make(26, P, (i) => ({ payment: pay(i, 'captured'), recording: stage(i, 'done'), receipt: stage(i, 'in-progress') }));
    await make(27, P, (i) => ({ payment: pay(i, 'captured'), recording: stage(i, 'manual'), receipt: stage(i, 'done') })); // finished
    const due = (await ledger.due(100, 50)).map((i) => i.workRef);
    assert.deepEqual(due, [ref(20), ref(21), ref(25), ref(26)]);
    assert.deepEqual(due, all.filter((i) => !workflowComplete(i) && dueStage(i, 100) !== null).map((i) => i.workRef));
  });

  it('due and settled can start further on and wrap round, so every item is reachable however short the list (T-096)', async () => {
    const ledger = await makeLedger();
    for (let n = 50; n < 57; n++) {
      const { item } = await ledger.create(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef: 'DP-0000000000000001', now: n }));
      const payment = { ...item.payment, state: n < 53 ? 'capture-unknown' : 'failed' };
      const recording = { ...item.recording, state: n < 53 ? 'not-started' : 'done' };
      assert.equal((await ledger.update(ref(n), item.version, { ...item, payment, recording, version: item.version + 1 })).ok, true);
    }
    for (const [list, all] of [['due', [50, 51, 52]], ['settled', [53, 54, 55, 56]]]) {
      const at = async (limit, start) => (await ledger[list](1000, limit, start)).map((i) => i.workRef);
      for (let start = 0; start < 10; start++) {
        const turned = [...all.slice(start % all.length), ...all.slice(0, start % all.length)].map(ref);
        assert.deepEqual(await at(2, start), turned.slice(0, 2), `${list} ${start}`);
        assert.deepEqual(await at(10, start), turned);
      }
      assert.deepEqual(await at(10), all.map(ref));
    }
  });

  // Several hundred calls: minutes of work for a deployed script, and nothing in it depends on Google.
  const skip = realClock ? 'too many calls for a deployed script; it runs against the sandboxed one in npm test' : false;
  it('with 56 items waiting, both lists hold 50 and a later start reaches the newest (T-096)', { skip }, async () => {
    const ledger = await makeLedger();
    const lists = { due: [], settled: [] };
    for (let n = 100; n < 212; n++) {
      const stuck = n < 156;
      const { item } = await ledger.create(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef: 'DP-0000000000000001', now: n }));
      const payment = { ...item.payment, state: stuck ? 'capture-unknown' : 'failed' };
      const recording = { ...item.recording, state: stuck ? 'not-started' : 'done' };
      assert.equal((await ledger.update(ref(n), item.version, { ...item, payment, recording, version: item.version + 1 })).ok, true);
      lists[stuck ? 'due' : 'settled'].push(ref(n));
    }
    for (const [list, all] of Object.entries(lists)) {
      assert.equal(all.length, 56);
      const at = async (start) => (await ledger[list](1000, 50, start)).map((i) => i.workRef);
      assert.deepEqual(await at(0), all.slice(0, 50), `${list}: the oldest 50, without the newest`);
      assert.deepEqual(await at(55), [all[55], ...all.slice(0, 49)], `${list}: the newest, then round to the oldest`);
      const reached = new Set();
      for (let start = 0; start < 56; start++) for (const workRef of await at(start)) reached.add(workRef);
      assert.deepEqual([...reached].sort(), [...all].sort(), `${list}: every item`);
    }
  });

  it('settled lists finished items whose details are still held, freely for an hour and then hourly (T-096)', async () => {
    const ledger = await makeLedger();
    const HOUR = 3_600_000;
    const P = 'DP-0000000000000001';
    const make = async (n, payloadRef, patch) => {
      const { item } = await ledger.create(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef, now: n }));
      assert.equal((await ledger.update(ref(n), item.version, { ...item, ...patch(item), version: item.version + 1 })).ok, true);
    };
    const paid = (i, recording, receipt, more = {}) => ({ payment: { ...i.payment, state: 'captured', captureId: 'SYNTH0CAPTURE01' }, recording: { ...i.recording, state: recording }, receipt: { ...i.receipt, state: receipt }, ...more });
    await make(41, P, (i) => paid(i, 'done', 'manual'));
    await make(40, P, (i) => ({ payment: { ...i.payment, state: 'failed' }, recording: { ...i.recording, state: 'done' } }));
    await make(42, P, (i) => paid(i, 'done', 'done', { payloadRemoved: true }));
    await make(43, null, (i) => paid(i, 'done', 'done'));
    await make(44, P, (i) => paid(i, 'done', 'pending'));
    await make(45, P, (i) => paid(i, 'done', 'done', { updatedAt: 10 * HOUR }));
    const at = async (now, limit = 10) => (await ledger.settled(now, limit)).map((i) => i.workRef);
    assert.deepEqual(await at(1000, 1), [ref(40)]);
    assert.deepEqual(await at(HOUR), [ref(40), ref(41), ref(45)]);
    assert.deepEqual(await at(2 * HOUR + 60_000), [ref(40), ref(41), ref(45)]);
    assert.deepEqual(await at(2 * HOUR + 600_000), [ref(45)], 'between the hourly tries');
  });

  it('an order whose creation is unknown is due at each check and once sending must stop, and an unresolved one never (T-098)', async () => {
    const ledger = await makeLedger();
    const store = async (item) => {
      const { item: first } = await ledger.create(newWorkItem({ workRef: item.workRef, amountPence: 100, payloadRef: null, now: 0 }));
      assert.equal((await ledger.update(item.workRef, first.version, { ...item, version: first.version + 1 })).ok, true);
    };
    const unknown = (n, at) => applyEvent(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef: null, now: 0 }), { type: 'order-unknown' }, at);
    const items = [unknown(30, 1)];
    ORDER_CHECKS_MS.forEach((ms) => items.push(applyEvent(items[0], { type: 'order-check-failed' }, ms)));
    items.slice(1).forEach((item, i) => (item.workRef = ref(31 + i)));
    const last = { ...applyEvent(items[0], { type: 'order-unresolved' }, ORDER_CHECKS_MS[4]), workRef: ref(39) };
    for (const item of [...items, last]) await store(item);
    for (const t of [...ORDER_CHECKS_MS, ORDER_SEND_LIMIT_MS].flatMap((ms) => [ms - 1, ms])) {
      const due = (await ledger.due(t, 50)).map((i) => i.workRef).sort();
      assert.deepEqual(due, items.filter((i) => dueStage(i, t) !== null).map((i) => i.workRef).sort(), `at ${t}`);
      assert.ok(!due.includes(ref(39)));
    }
    assert.equal(dueStage(items[0], ORDER_CHECKS_MS[0] - 1), null);
    assert.equal(dueStage(items[0], ORDER_CHECKS_MS[0]), 'reconcile-order');
    assert.equal(dueStage(items[1], ORDER_CHECKS_MS[1] - 1), null);
  });

  it('a checkout without an outcome is due 24 hours after it started, then at the start of each hour (T-099)', async () => {
    const ledger = await makeLedger();
    const HOUR = 3_600_000;
    assert.equal(CHECKOUT_EXPIRY_MS, 24 * HOUR);
    const put = async (n, events, now = 0) => {
      const { item } = await ledger.create(newWorkItem({ workRef: ref(n), amountPence: 100, payloadRef: 'DP-0000000000000001', now }));
      const next = events.reduce((i, [type, at]) => applyEvent(i, { type, orderId: 'ORDER1' }, at), item);
      if (next !== item) assert.equal((await ledger.update(ref(n), item.version, { ...next, version: item.version + 1 })).ok, true);
    };
    await put(60, []);
    await put(61, [['order-created', 20 * HOUR]]); // counted from the start of the checkout, not from its last change
    await put(62, [['order-unknown', 1], ['order-unresolved', 6 * HOUR]]); // only the owner closes this one (T-098)
    await put(63, [['order-created', HOUR]], HOUR); // started an hour later
    const at = async (now) => (await ledger.due(now, 50)).map((i) => i.workRef).sort();
    assert.deepEqual(await at(24 * HOUR - 1), []);
    assert.deepEqual(await at(24 * HOUR), [ref(60), ref(61)]);
    assert.deepEqual(await at(24 * HOUR + 299_999), [ref(60), ref(61)]);
    assert.deepEqual(await at(24 * HOUR + 300_000), []);
    assert.deepEqual(await at(25 * HOUR), [ref(60), ref(61), ref(63)]);
    assert.deepEqual(await at(500 * HOUR), [ref(60), ref(61), ref(63)]);
    assert.equal(dueStage(await ledger.get(ref(60)), 24 * HOUR), 'close-checkout');
  });
}

function movedClockLeases(makeLedger) {
  it('claim gives one worker an exclusive lease; an expired lease can be taken over (a crashed worker)', async () => {
    const clock = { now: 10 };
    const ledger = await makeLedger(clock);
    const claim = (at, worker, workRef = ref(4)) => ((clock.now = at), ledger.claim(workRef, worker, 1000));
    await ledger.create(newWorkItem({ workRef: ref(4), amountPence: 100, payloadRef: null, now: 1 }));
    assert.deepEqual(await claim(10, 'w1'), { ok: true, leaseUntil: 1010 });
    assert.deepEqual(await claim(500, 'w2'), { ok: false, reason: 'held' });
    assert.deepEqual(await claim(600, 'w1'), { ok: true, leaseUntil: 1600 }, 'the holder can extend');
    assert.deepEqual(await claim(1599, 'w2'), { ok: false, reason: 'held' }, 'one millisecond before it ends');
    assert.deepEqual(await claim(1600, 'w2'), { ok: true, leaseUntil: 2600 }, 'expired: taken over');
    await ledger.release(ref(4), 'w1'); // a former holder cannot release someone else's lease
    assert.deepEqual(await claim(1700, 'w3'), { ok: false, reason: 'held' });
    await ledger.release(ref(4), 'w2');
    assert.equal((await claim(1700, 'w3')).ok, true);
    assert.deepEqual(await claim(1700, 'w1', ref(98)), { ok: false, reason: 'not-found' });
  });

  it('only the ledger\'s clock times a lease: a caller\'s time is ignored, fast or slow (T-103)', async () => {
    const HOUR = 60 * 60 * 1000;
    const start = 10 * HOUR;
    const clock = { now: start };
    const ledger = await makeLedger(clock);
    await ledger.create(newWorkItem({ workRef: ref(5), amountPence: 100, payloadRef: null, now: start }));
    // A caller still passing its own time, as the old contract took it, changes nothing.
    assert.deepEqual(await ledger.claim(ref(5), 'w1', 1000, start - HOUR), { ok: true, leaseUntil: start + 1000 }, 'an hour slow: not shortened');
    assert.deepEqual(await ledger.claim(ref(5), 'w2', 1000, start + HOUR), { ok: false, reason: 'held' }, 'an hour fast: not stolen');
    assert.deepEqual(await ledger.claim(ref(5), 'w1', 1000, start + HOUR), { ok: true, leaseUntil: start + 1000 }, 'an hour fast: not extended');
    clock.now = start + 1000;
    assert.equal((await ledger.claim(ref(5), 'w2', 1000, start - HOUR)).ok, true, 'an hour slow: an ended lease is not kept alive');
  });
}

// The same rules as above, for a ledger whose clock can't be moved. The ledger's clock may differ from this computer's, so
// only differences between its own answers are compared, and a lease is over once its length has passed since the answer.
function realClockLeases(makeLedger, { leaseMs, wait }) {
  const HOUR = 60 * 60 * 1000;
  const MARGIN_MS = 2000;
  it('claim gives one worker an exclusive lease, timed by the ledger alone; an ended lease can be taken over (real clock)', async () => {
    const ledger = await makeLedger();
    const now = Date.now();
    await ledger.create(newWorkItem({ workRef: ref(4), amountPence: 100, payloadRef: null, now: 1 }));
    // A caller still passing its own time, an hour slow or fast, changes nothing (T-103).
    const first = await ledger.claim(ref(4), 'w1', leaseMs, now - HOUR);
    assert.equal(first.ok, true);
    assert.deepEqual(await ledger.claim(ref(4), 'w2', leaseMs, now + HOUR), { ok: false, reason: 'held' }, 'an hour fast: not stolen');
    const longer = await ledger.claim(ref(4), 'w1', leaseMs, now + HOUR);
    assert.equal(longer.ok, true, 'the holder can extend');
    assert.ok(longer.leaseUntil >= first.leaseUntil, 'extending never shortens a lease');
    assert.ok(longer.leaseUntil - first.leaseUntil < leaseMs, 'an hour fast: extended only by the time between the calls');
    await wait(leaseMs + MARGIN_MS);
    assert.equal((await ledger.claim(ref(4), 'w2', leaseMs, now - HOUR)).ok, true, 'ended: taken over');
    await ledger.release(ref(4), 'w1'); // a former holder cannot release someone else's lease
    assert.deepEqual(await ledger.claim(ref(4), 'w3', leaseMs), { ok: false, reason: 'held' });
    await ledger.release(ref(4), 'w2');
    assert.equal((await ledger.claim(ref(4), 'w3', leaseMs)).ok, true, 'released: free at once');
    assert.deepEqual(await ledger.claim(ref(98), 'w1', leaseMs), { ok: false, reason: 'not-found' });
  });
}
