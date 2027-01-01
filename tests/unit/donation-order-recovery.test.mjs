// T-098 (#190, REQ-PAY-001): a PayPal order whose creation timed out. The real order endpoint, processor step, recovery
// actions and encrypted store run against a mocked PayPal with a clock the test sets. Synthetic data only; no network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleCapture } from '../../functions/api/donate/capture.ts';
import { handleOrder } from '../../functions/api/donate/order.ts';
import { parseCheckoutDetails } from '../../lib/donation/checkoutDetails.ts';
import { donationDetailsStore } from '../../lib/donation/d1Store.ts';
import { MemoryLedger, recordEvent } from '../../lib/donation/ledger.ts';
import { resendOrderStep } from '../../lib/donation/orderRecovery.ts';
import { processDue } from '../../lib/donation/processor.ts';
import { closeUnresolvedOrder, recoveryView } from '../../lib/donation/recovery.ts';
import { submissionRefs } from '../../lib/donation/submission.ts';
import { ORDER_CHECKS_MS, ORDER_SEND_LIMIT_MS, TransitionError, applyEvent, inRecovery, newWorkItem, payloadRemovable, paypalRequestId } from '../../lib/donation/workflow.ts';
import { createPayPalClient } from '../../lib/paypal/client.ts';
import { localD1 } from '../helpers/d1-sqlite.mjs';
import { CATALOGUE, DONOR, READY_SETTINGS, checkoutBody, pricedFixture } from '../helpers/donation-fixtures.mjs';
import { ENV, captureLogs, fakePayPal } from '../helpers/fake-paypal.mjs';

const ORIGIN = 'https://mercywelfaretrust.com';
const T0 = Date.UTC(2026, 11, 28, 12);
const HOUR = 3_600_000;

async function world(create) {
  const pp = fakePayPal({ create });
  const ledger = new MemoryLedger();
  const s = donationDetailsStore({ DONATION_STORE_DB: localD1(), DONATION_STORE_KEY: `1:${Buffer.alloc(32, 7).toString('base64')}` }, { parse: parseCheckoutDetails, gate: async () => null });
  assert.equal(s.status, 'on');
  const client = createPayPalClient(ENV, pp.fetch);
  assert.equal(client.ok, true);
  const w = { pp, ledger, store: s.store, now: T0, logs: [], other: [] };
  const deps = { fetch: pp.fetch, ledgerFor: () => ledger, storeFor: () => s.store, now: () => w.now, onlinePayment: true };
  const post = (path, body) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const body = { turnstileToken: ['turnstile', 'SYNTHETIC'].join('-'), ...checkoutBody() };
  w.send = async () => {
    const { result, lines } = await captureLogs(() => handleOrder(post('/api/donate/order', body), ENV, { ...deps, settings: READY_SETTINGS, catalogue: CATALOGUE }));
    w.logs.push(...lines);
    return { status: result.status, ...(await result.json()) };
  };
  w.capture = async (workRef, orderId) => (await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, orderId }), ENV, deps))).result;
  w.run = async (at, { onlinePayment = true, store = s.store } = {}) => {
    w.now = at;
    const no = (name) => async () => {
      w.other.push(name);
      return { status: 'failed', failure: 'unavailable' };
    };
    const steps = { resendOrder: resendOrderStep({ paypal: client.value, store, onlinePayment, siteOrigin: 'https://mercywelfaretrust.com' }), reconcileCapture: no('reconcileCapture'), detailsHeld: no('detailsHeld'), record: no('record'), recordUnsuccessful: no('recordUnsuccessful'), lookupRecord: no('lookupRecord'), sendReceipt: no('sendReceipt'), lookupReceipt: no('lookupReceipt') };
    return (await processDue({ ledger, now: at, leaseMs: 60_000, limit: 10, steps })).results.map((r) => r.outcome);
  };
  ({ workRef: w.workRef } = await submissionRefs(body.submissionId, pricedFixture()));
  w.first = await w.send();
  w.item = () => ledger.get(w.workRef);
  w.at = (await w.item()).createdAt;
  return w;
}

describe('an order whose creation timed out (T-098, #190)', () => {
  it('PayPal had made it: the check gets that same order with the same request, and the donor’s next try returns it', async () => {
    const w = await world('timeout-after-create');
    assert.equal(w.first.status, 202);
    assert.deepEqual(await w.run(w.at + ORDER_CHECKS_MS[0] - 1), [], 'not early');
    w.pp.state.create = 'ok';
    assert.deepEqual(await w.run(w.at + ORDER_CHECKS_MS[0]), ['order-found']);
    const [a, b] = w.pp.createCalls();
    assert.equal(b.headers['PayPal-Request-Id'], paypalRequestId(w.workRef, 'create'));
    assert.equal(b.headers['PayPal-Request-Id'], a.headers['PayPal-Request-Id']);
    assert.equal(b.body, a.body, 'exactly the same request');
    const [orderId] = w.pp.orders.keys();
    assert.equal(w.pp.orders.size, 1);
    assert.equal((await w.item()).payment.orderId, orderId);
    const again = await w.send();
    assert.deepEqual([again.status, again.orderId], [200, orderId]);
    assert.equal(w.pp.createCalls().length, 2);
    w.pp.approve(orderId);
    assert.equal((await w.capture(w.workRef, orderId)).status, 200);
    assert.equal(w.pp.captureCalls().length, 1);
    for (const line of w.logs) for (const secret of Object.values(DONOR)) assert.ok(!line.includes(secret));
  });

  it('PayPal had not made it: the check makes one, once', async () => {
    const w = await world('timeout');
    w.pp.state.create = 'ok';
    assert.deepEqual(await w.run(w.at + ORDER_CHECKS_MS[0]), ['order-found']);
    assert.deepEqual(await w.run(w.at + ORDER_CHECKS_MS[1]), []);
    assert.equal(w.pp.orders.size, 1);
    assert.equal(w.pp.createCalls().length, 2);
  });

  it('PayPal refuses it: the payment failed, and nobody was charged', async () => {
    const w = await world('timeout');
    w.pp.state.create = 'reject';
    assert.deepEqual(await w.run(w.at + ORDER_CHECKS_MS[0]), ['order-refused']);
    assert.equal((await w.item()).payment.state, 'failed');
  });

  it('still unclear: asked at each set time, once, then left for the owner and never asked again', async () => {
    for (const create of ['timeout', 'malformed', 'unavailable']) {
      const w = await world(create);
      for (const [i, ms] of ORDER_CHECKS_MS.entries()) {
        const last = i === ORDER_CHECKS_MS.length - 1;
        assert.deepEqual(await w.run(w.at + ms - 1), []);
        assert.deepEqual(await w.run(w.at + ms), [last ? 'order-unresolved' : 'order-unknown'], `${create} ${ms}`);
        assert.deepEqual(await w.run(w.at + ms + 1), []);
        assert.equal(w.pp.createCalls().length, i + 2);
      }
      w.pp.state.create = 'ok';
      assert.deepEqual(await w.run(w.at + 100 * HOUR), []);
      assert.equal(w.pp.createCalls().length, 6);
      assert.equal(w.pp.orders.size, 0);
      assert.ok(inRecovery(await w.item()));
      assert.equal(payloadRemovable(await w.item()), false);
    }
  });

  it('nothing is sent once PayPal may have forgotten the request, by the processor or the website', async () => {
    assert.ok(ORDER_CHECKS_MS.every((ms) => ms < ORDER_SEND_LIMIT_MS) && ORDER_SEND_LIMIT_MS < 6 * HOUR);
    for (const late of ['processor', 'website']) {
      const w = await world('timeout');
      w.pp.state.create = 'ok';
      w.now = w.at + ORDER_SEND_LIMIT_MS;
      if (late === 'website') {
        const answer = await w.send();
        assert.deepEqual([answer.status, answer.code], [202, 'order-unknown']);
      }
      assert.deepEqual(await w.run(w.now), ['order-unresolved']);
      const after = await w.send();
      assert.deepEqual([after.status, after.code], [409, 'expired']);
      assert.equal(w.pp.createCalls().length, 1);
      assert.equal(w.pp.orders.size, 0);
    }
  });

  it('a donation left pending is not sent late either', async () => {
    const w = await world('timeout');
    const { payloadRef } = await w.item();
    const pending = newWorkItem({ workRef: w.workRef, amountPence: 3570, payloadRef, now: w.at });
    w.ledger.items.set(w.workRef, pending);
    w.now = w.at + ORDER_SEND_LIMIT_MS;
    w.store.save = () => assert.fail('nothing is saved for a checkout that is too old (T-099)');
    assert.equal((await w.send()).code, 'expired');
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('while online payment is off, or the stored order can’t be read or doesn’t match, nothing is sent', async () => {
    const w = await world('timeout');
    w.pp.state.create = 'ok';
    const found = await w.store.read({ workRef: w.workRef, payloadRef: (await w.item()).payloadRef });
    assert.equal(found.status, 'found');
    const other = structuredClone(found);
    other.contents.order.lines[0].amountPence += 1;
    const cases = [{ onlinePayment: false }, { onlinePayment: 'true' }, { store: { read: async () => ({ status: 'missing' }) } }, { store: { read: async () => other } }];
    for (const [i, options] of cases.entries()) {
      assert.deepEqual(await w.run(w.at + ORDER_CHECKS_MS[i], options), ['order-unknown']);
    }
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('only the owner closes an unresolved order; a late answer then changes nothing and it can’t be captured', async () => {
    const w = await world('timeout');
    const close = (actor) => closeUnresolvedOrder({ ledger: w.ledger, workRef: w.workRef, actor, now: w.now });
    assert.deepEqual(await close('owner'), { ok: false, reason: 'not-allowed' }, 'still being checked');
    await w.run(w.at + ORDER_SEND_LIMIT_MS);
    const [row] = recoveryView([await w.item()]);
    assert.deepEqual([row.workRef, row.stage, row.state, row.attempts], [w.workRef, 'order', 'order-unresolved', 1]);
    for (const actor of ['system', 'treasurer', undefined]) assert.deepEqual(await close(actor), { ok: false, reason: 'not-owner' });

    const late = { type: 'order-created', orderId: 'LATE0ORDER1' };
    for (const event of [late, { type: 'payment-failed' }, { type: 'capture-requested' }, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 3570, currency: 'GBP' }]) {
      const item = await w.item();
      assert.throws(() => applyEvent(item, event, w.now), TransitionError);
    }
    assert.notEqual((await w.capture(w.workRef, 'LATE0ORDER1')).status, 200);

    const closed = await close('owner');
    assert.equal(closed.ok, true);
    assert.equal(closed.item.payment.state, 'cancelled');
    assert.equal(closed.item.audit.at(-1).actor, 'owner');
    assert.equal(inRecovery(closed.item), false);
    assert.equal(closed.item.recording.state, 'pending', 'the abandoned record is due');
    await recordEvent(w.ledger, w.workRef, late, w.now).catch(() => null);
    assert.deepEqual(await w.item(), closed.item);
    assert.equal(w.pp.captureCalls().length, 0);
  });

  it('a malformed order id is never stored', () => {
    const item = applyEvent(newWorkItem({ workRef: 'DW-00000000000000c1', amountPence: 100, payloadRef: null, now: 1 }), { type: 'order-unknown' }, 2);
    assert.throws(() => applyEvent(item, { type: 'order-created', orderId: 'not an id' }, 3), TransitionError);
  });
});
