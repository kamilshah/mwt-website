// T-086 (#160): the behaviour every WorkLedger adapter must have (lib/donation/ledger.ts). The in-memory ledger
// runs it in tests/unit/donation-ledger.test.mjs; the Apps Script adapter runs the same suite against the sandboxed
// Donations.gs in tests/unit/donation-apps-script-ledger.test.mjs.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { newWorkItem } from '../../lib/donation/workflow.ts';

const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;

export function ledgerContract(makeLedger) {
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

  it('claim gives one worker an exclusive lease; an expired lease can be taken over (a crashed worker)', async () => {
    const ledger = await makeLedger();
    await ledger.create(newWorkItem({ workRef: ref(4), amountPence: 100, payloadRef: null, now: 1 }));
    assert.deepEqual(await ledger.claim(ref(4), 'w1', 1000, 10), { ok: true, leaseUntil: 1010 });
    assert.deepEqual(await ledger.claim(ref(4), 'w2', 1000, 500), { ok: false, reason: 'held' });
    assert.deepEqual(await ledger.claim(ref(4), 'w1', 1000, 600), { ok: true, leaseUntil: 1600 }, 'the holder can extend');
    assert.deepEqual(await ledger.claim(ref(4), 'w2', 1000, 1600), { ok: true, leaseUntil: 2600 }, 'expired: taken over');
    await ledger.release(ref(4), 'w1'); // a former holder cannot release someone else's lease
    assert.deepEqual(await ledger.claim(ref(4), 'w3', 1000, 1700), { ok: false, reason: 'held' });
    await ledger.release(ref(4), 'w2');
    assert.equal((await ledger.claim(ref(4), 'w3', 1000, 1700)).ok, true);
    assert.deepEqual(await ledger.claim(ref(98), 'w1', 1000, 1), { ok: false, reason: 'not-found' });
  });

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
}
