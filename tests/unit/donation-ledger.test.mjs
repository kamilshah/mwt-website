// T-086 (#160): the in-memory ledger meets the WorkLedger contract, and recordEvent stores transitions atomically.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryLedger, recordEvent } from '../../lib/donation/ledger.ts';
import { TransitionError, newWorkItem } from '../../lib/donation/workflow.ts';
import { ledgerContract } from '../helpers/ledger-contract.mjs';

const REF = 'DW-00000000000000aa';

describe('MemoryLedger meets the WorkLedger contract (#160)', () => ledgerContract((clock = { now: 1 }) => new MemoryLedger(() => clock.now)));

describe('recordEvent (#160)', () => {
  const setup = async () => {
    const ledger = new MemoryLedger();
    await ledger.create(newWorkItem({ workRef: REF, amountPence: 5000, payloadRef: 'P-1', now: 0 }));
    return ledger;
  };

  it('stores a transition and bumps the version; a repeated event is a no-op (duplicate request or webhook replay)', async () => {
    const ledger = await setup();
    const first = await recordEvent(ledger, REF, { type: 'order-created', orderId: 'ORDER-1' }, 10);
    assert.equal(first.ok && first.changed, true);
    const again = await recordEvent(ledger, REF, { type: 'order-created', orderId: 'ORDER-1' }, 20);
    assert.equal(again.ok && again.changed, false);
    assert.equal((await ledger.get(REF)).version, 2);
  });

  it('two workers racing on the same item: exactly one transition is stored, the other re-reads and sees it', async () => {
    const ledger = await setup();
    await recordEvent(ledger, REF, { type: 'order-created', orderId: 'ORDER-1' }, 1);
    // Both read version 2, then both try to request the capture at once.
    const results = await Promise.all([
      recordEvent(ledger, REF, { type: 'capture-requested' }, 2),
      recordEvent(ledger, REF, { type: 'capture-requested' }, 2),
    ]);
    assert.deepEqual(results.map((r) => r.ok && r.changed).sort(), [false, true]);
    const stored = await ledger.get(REF);
    assert.equal(stored.version, 3);
    assert.equal(stored.audit.filter((a) => a.event === 'capture-requested').length, 1);
  });

  it('a stale writer that keeps losing gets a conflict, never a lost update', async () => {
    const ledger = await setup();
    const real = ledger.update.bind(ledger);
    let interfere = 10;
    ledger.update = async (ref, version, next) => {
      // Another writer bumps the version just before each of our writes.
      if (interfere-- > 0) {
        const cur = await ledger.get(ref);
        await real(ref, cur.version, { ...cur, version: cur.version + 1 });
      }
      return real(ref, version, next);
    };
    assert.deepEqual(await recordEvent(ledger, REF, { type: 'order-created', orderId: 'O' }, 1, 'system', 3), { ok: false, reason: 'conflict' });
    assert.equal((await ledger.get(REF)).payment.state, 'pending', 'nothing half-written');
  });

  it('refuses an impossible transition without storing anything', async () => {
    const ledger = await setup();
    await assert.rejects(recordEvent(ledger, REF, { type: 'stage-started', stage: 'recording' }, 1), TransitionError);
    assert.equal((await ledger.get(REF)).version, 1);
  });

  it('returns not-found for an unknown work reference', async () => {
    assert.deepEqual(await recordEvent(new MemoryLedger(), REF, { type: 'capture-requested' }, 1), { ok: false, reason: 'not-found' });
  });
});
