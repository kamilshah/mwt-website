// T-087 (#161, REQ-PAY-001): the donation Pages Functions with a mocked PayPal, an in-memory ledger and a fake
// clock. Proves: server-side totals, durable state before PayPal, fail-closed configuration, verified capture,
// idempotent capture and webhook, no second charge after an uncertain outcome, and logs without secrets.
// Synthetic data only; no network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import checkout from '../../content/checkout.json' with { type: 'json' };
import { handleCapture } from '../../functions/api/donate/capture.ts';
import { defaultOrderDeps, handleOrder } from '../../functions/api/donate/order.ts';
import { handleWebhook } from '../../functions/api/donate/webhook.ts';
import { TURNSTILE_ACTIONS } from '../../lib/contact/turnstile.ts';
import { parseCheckoutDetails } from '../../lib/donation/checkoutDetails.ts';
import { donationDetailsStore } from '../../lib/donation/d1Store.ts';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { submissionRefs } from '../../lib/donation/submission.ts';
import { applyEvent, paypalRequestId } from '../../lib/donation/workflow.ts';
import { localD1 } from '../helpers/d1-sqlite.mjs';
import { BASKET, CATALOGUE, DONOR, READY_SETTINGS, checkoutBody, newSubmissionId, pricedFixture } from '../helpers/donation-fixtures.mjs';
import { LEDGER_ENV } from '../helpers/donations-apps-script.mjs';
import { ACCESS_TOKEN, CLIENT_SECRET, ENV, captureLogs, fakePayPal } from '../helpers/fake-paypal.mjs';

const ORIGIN = 'https://mercywelfaretrust.com';
const TURNSTILE_TOKEN = ['turnstile', 'SYNTHETIC', 'token'].join('-');
const FORBIDDEN_IN_LOGS = [ACCESS_TOKEN, CLIENT_SECRET, TURNSTILE_TOKEN, 'SECRET-DETAIL-BODY', 'fund-a', 'Fund A', '2500', '35.70', 'WH-SYNTHETIC', 'sig-', ...Object.values(DONOR)];

const STORE_KEY = `1:${Buffer.alloc(32, 7).toString('base64')}`;
/** The real encrypted store over a local database. */
function detailsStore(db) {
  const s = donationDetailsStore({ DONATION_STORE_DB: db, DONATION_STORE_KEY: STORE_KEY }, { parse: parseCheckoutDetails, gate: async () => null });
  assert.equal(s.status, 'on');
  return s.store;
}
const orderBody = (over) => ({ turnstileToken: TURNSTILE_TOKEN, ...checkoutBody(over) });

function post(path, body, { origin = ORIGIN, type = 'application/json', headers = {} } = {}) {
  const h = { 'content-type': type, ...headers };
  if (origin) h.origin = origin;
  return new Request(`${ORIGIN}${path}`, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

/** One test world: fake PayPal, memory ledger, encrypted store over a local database, fake clock. */
function world(paypalOptions = {}) {
  const pp = fakePayPal(paypalOptions);
  const ledger = new MemoryLedger();
  const db = localD1();
  const realStore = detailsStore(db);
  const sequence = [];
  const store = {
    save: async (...a) => {
      const r = await realStore.save(...a);
      sequence.push(`store:save:${r.status}`);
      return r;
    },
    read: (...a) => realStore.read(...a),
  };
  const tracked = {
    create: async (item) => {
      sequence.push(`ledger:create:${item.payment.state}`);
      return ledger.create(item);
    },
    get: (r) => ledger.get(r),
    update: (r, v, n) => ledger.update(r, v, n),
    claim: (...a) => ledger.claim(...a),
    release: (...a) => ledger.release(...a),
    due: (...a) => ledger.due(...a),
  };
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/v2/checkout/orders')) sequence.push('paypal:create');
    return pp.fetch(url, init);
  };
  let clock = Date.UTC(2026, 11, 6, 12);
  const deps = {
    fetch: fetchImpl,
    ledgerFor: () => tracked,
    storeFor: () => store,
    now: () => (clock += 1000),
    onlinePayment: true,
  };
  const orderDeps = { ...deps, settings: READY_SETTINGS, catalogue: CATALOGUE };
  const logs = [];
  const run = async (fn) => {
    const { result, lines } = await captureLogs(fn);
    logs.push(...lines);
    return result;
  };
  return {
    pp,
    ledger,
    db,
    store: realStore,
    sequence,
    logs,
    deps,
    order: (body = orderBody(), env = ENV, opts) =>
      run(() => handleOrder(post('/api/donate/order', body, opts), env, orderDeps)),
    capture: (body, env = ENV, opts) => run(() => handleCapture(post('/api/donate/capture', body, opts), env, deps)),
    webhook: (event, headers, env = ENV) =>
      run(() => handleWebhook(post('/api/donate/webhook', typeof event === 'string' ? event : JSON.stringify(event), { origin: null, headers }), env, deps)),
    /** Creates and approves an order; returns { workRef, orderId }. */
    async approvedOrder() {
      const res = await this.order();
      assert.equal(res.status, 200);
      const { workRef, orderId } = await res.json();
      pp.approve(orderId);
      return { workRef, orderId };
    },
  };
}

function assertCleanLogs(logs) {
  assert.ok(logs.length > 0, 'something was logged');
  for (const line of logs) {
    assert.match(line, /^\[donate\/(order|capture|webhook)\] /);
    for (const secret of FORBIDDEN_IN_LOGS) assert.ok(!line.includes(secret), `log line leaks ${secret}: ${line}`);
  }
}

describe('POST /api/donate/order', () => {
  it('prices on the server, stores the work item BEFORE calling PayPal, and returns itemised totals', async () => {
    const w = world();
    const res = await w.order();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.match(body.workRef, /^DW-[0-9a-f]{16}$/);
    assert.deepEqual(body.totals, {
      currency: 'GBP',
      lines: [
        { slug: 'fund-a', name: 'Fund A', amountPence: 2500 },
        { slug: 'fund-b', name: 'Fund B', amountPence: 1000 },
      ],
      donationPence: 3500,
      contributionPence: 70,
      contributionPercent: 2,
      totalPence: 3570,
    });
    assert.deepEqual(w.sequence, ['ledger:create:pending', 'store:save:saved', 'paypal:create']);
    const item = await w.ledger.get(body.workRef);
    assert.deepEqual([item.payment.state, item.payment.orderId, item.amountPence, item.currency], ['order-created', body.orderId, 3570, 'GBP']);
    const [create] = w.pp.createCalls();
    assert.equal(create.headers['PayPal-Request-Id'], paypalRequestId(body.workRef, 'create'));
    assert.equal(JSON.parse(create.body).purchase_units[0].amount.value, '35.70');
    // Turnstile was checked server-side with the donation action.
    const ts = w.pp.calls.find((c) => c.url.startsWith('https://challenges.cloudflare.com/'));
    assert.ok(ts && new URLSearchParams(ts.body).get('response') === TURNSTILE_TOKEN);
    assertCleanLogs(w.logs);
  });

  it('honours an unticked contribution', async () => {
    const w = world();
    const res = await w.order(orderBody({ contribution: false }));
    const body = await res.json();
    assert.equal(body.totals.contributionPence, 0);
    assert.equal(body.totals.totalPence, 3500);
  });

  it('accepts no prices, totals or unknown fields from the browser', async () => {
    const w = world();
    const email = ['donor', 'example.org'].join('@');
    for (const extra of [{ totalPence: 1 }, { email }, { name: 'Token-Alpha' }, { amount: '0.01' }, { workRef: 'DW-0000000000000001' }, { payloadRef: 'DP-0000000000000001' }]) {
      const res = await w.order(orderBody(extra));
      assert.equal(res.status, 400, JSON.stringify(Object.keys(extra)));
    }
    const tampered = await w.order(orderBody({ lines: [{ slug: 'fund-a', amountPence: 2500, unitPrice: 1 }] }));
    assert.equal(tampered.status, 422);
    assert.equal(w.pp.calls.length, 0, 'nothing reached Turnstile or PayPal');
    assert.ok(w.logs.every((l) => !l.includes(email)));
  });

  it('rejects unknown and duplicate funds, bad amounts and other currencies with 422 before any call', async () => {
    const w = world();
    const cases = [
      [{ lines: [{ slug: 'nope', amountPence: 100 }], contribution: true }, 'unknown-fund'],
      [{ lines: [BASKET[0], BASKET[0]], contribution: true }, 'duplicate-fund'],
      [{ lines: [{ slug: 'fund-a', amountPence: 0 }], contribution: true }, 'bad-amount'],
      [{ lines: [{ slug: 'fund-a', amountPence: 10.5 }], contribution: true }, 'bad-amount'],
      [{ lines: BASKET, contribution: true, currency: 'EUR' }, 'unsupported-currency'],
    ];
    for (const [input, code] of cases) {
      const res = await w.order(orderBody(input));
      assert.equal(res.status, 422);
      assert.equal((await res.json()).code, code);
    }
    assert.equal(w.pp.calls.length, 0);
  });

  it('refuses cross-origin requests, non-JSON and bodies over 10,000 UTF-8 bytes', async () => {
    const w = world();
    assert.equal((await w.order(undefined, ENV, { origin: 'https://example.com' })).status, 403);
    assert.equal((await w.order(undefined, ENV, { origin: null })).status, 403);
    assert.equal((await w.order('lines=x', ENV, { type: 'application/x-www-form-urlencoded' })).status, 400);
    assert.equal((await w.order('{not json', ENV)).status, 400);
    // 3,400 three-byte characters: under 10,000 UTF-16 units but over 10,000 bytes.
    const big = orderBody({ turnstileToken: '€'.repeat(3400) });
    assert.equal((await w.order(big)).status, 400);
    assert.equal(w.pp.calls.length, 0);
  });

  it('fails closed with 503 and no network call when not configured', async () => {
    const w = world();
    const refuse = async () => {
      throw new Error('no call expected');
    };
    const body = orderBody();
    // The real content (online payment off) is covered by the next test.
    const cases = [
      [ENV, { ledgerFor: () => null }], // the donations Sheet isn't configured
      [ENV, { storeFor: () => null }], // nowhere to hold the donor's details
      [{ ...ENV, PAYPAL_MODE: 'live' }, {}], // live mode without the owner's approval
      [{ ...ENV, PAYPAL_LIVE_APPROVED: 'true' }, {}],
      [{ ...ENV, PAYPAL_CLIENT_SECRET: '' }, {}],
      [{ ...ENV, TURNSTILE_SECRET_KEY: '' }, {}],
      [ENV, { settings: { ...READY_SETTINGS, onlinePayment: false } }],
      [ENV, { settings: { ...READY_SETTINGS, minimumGiftGbp: null } }],
      [ENV, { settings: { ...READY_SETTINGS, donorContributionPercent: null } }],
      [ENV, { catalogue: { funds: [{ ...CATALOGUE.funds[0], code: null }, CATALOGUE.funds[1]] } }],
    ];
    for (const [env, over] of cases) {
      const deps = { ...w.deps, settings: READY_SETTINGS, catalogue: CATALOGUE, fetch: refuse, ...over };
      const { result: res, lines } = await captureLogs(() => handleOrder(post('/api/donate/order', body), env, deps));
      assert.equal(res.status, 503, JSON.stringify(over));
      assert.equal((await res.json()).code, 'unavailable');
      for (const l of lines) assert.ok(!l.includes(CLIENT_SECRET));
    }
    assert.equal((await w.ledger.due(Date.now() * 2, 10)).length, 0);
  });

  it('while online payment is off, the real funds are refused, naming missing settings only', async () => {
    const w = world();
    const { result: res, lines } = await captureLogs(() =>
      handleOrder(post('/api/donate/order', orderBody({ lines: [{ slug: 'general-donation', amountPence: 2500 }] })), ENV, {
        ...w.deps,
        settings: { ...defaultOrderDeps().settings, onlinePayment: false },
        fetch: async () => {
          throw new Error('no call expected');
        },
      }),
    );
    assert.equal(res.status, 503);
    assert.deepEqual(lines, ['[donate/order] not ready: onlinePayment (status 503)']);
  });

  it('a failed Turnstile check creates nothing', async () => {
    const w = world({ turnstile: false });
    const res = await w.order();
    assert.equal(res.status, 403);
    assert.equal(w.pp.createCalls().length, 0);
    assert.deepEqual(w.sequence, []);
  });

  it('a rejected PayPal order marks the item failed; an unclear answer marks it unknown and never says to pay again (T-098)', async () => {
    for (const [create, status, state] of [
      ['reject', 502, 'failed'],
      ['timeout', 202, 'order-unknown'],
      ['timeout-after-create', 202, 'order-unknown'],
      ['unavailable', 202, 'order-unknown'],
      ['malformed', 202, 'order-unknown'],
    ]) {
      const w = world({ create });
      const body = orderBody();
      const res = await w.order(body);
      assert.equal(res.status, status, create);
      const answer = await res.json();
      assert.equal(answer.ok, false);
      assert.equal('orderId' in answer, false);
      if (status === 202) {
        assert.equal(answer.code, 'order-unknown');
        assert.match(answer.error, /Nothing has been charged.*do not start a new donation/);
      }
      const { workRef } = await submissionRefs(body.submissionId, pricedFixture());
      const item = await w.ledger.get(workRef);
      assert.equal(item.payment.state, state, create);
      assert.equal(item.payment.orderId, null);
      assertCleanLogs(w.logs);
    }
  });

  it('needs a submission id in the form crypto.randomUUID() makes', async () => {
    const w = world();
    for (const submissionId of [undefined, null, '', 'DW-0000000000000001', 5, newSubmissionId().toUpperCase().replace('4', 'G')]) {
      assert.equal((await w.order(orderBody({ submissionId }))).status, 400);
    }
    assert.equal(w.pp.calls.length, 0);
  });

  it('adds the donate Turnstile action alongside the forms’ actions', () => {
    assert.deepEqual(TURNSTILE_ACTIONS, { contact: 'contact', giftAid: 'gift-aid', donate: 'donate' });
    assert.equal(new Set(Object.values(TURNSTILE_ACTIONS)).size, Object.keys(TURNSTILE_ACTIONS).length);
  });
});

describe('POST /api/donate/order: the same submission twice', () => {
  const read = async (res) => [res.status, await res.json()];

  it('one after the other: the same reference, order and totals, and one create call', async () => {
    const w = world();
    const body = orderBody();
    const first = await read(await w.order(body));
    assert.equal(first[0], 200);
    assert.deepEqual(await read(await w.order(body)), first);
    assert.deepEqual(await read(await w.order({ ...body, lines: [...BASKET].reverse() })).then(([s, b]) => [s, b.orderId]), [200, first[1].orderId], 'the order of the lines makes no difference');
    assert.equal(w.pp.createCalls().length, 1);
    assert.equal(w.pp.orders.size, 1);
    assert.equal(w.ledger.items.size, 1);
    assertCleanLogs(w.logs);
    assert.ok(w.logs.every((l) => !l.includes(body.submissionId)));
  });

  it('at the same moment: one work item and one PayPal order', async () => {
    const w = world();
    const body = orderBody();
    const results = await Promise.all([1, 2, 3].map(async () => read(await w.order(body))));
    assert.deepEqual(results.map(([s]) => s), [200, 200, 200]);
    assert.equal(new Set(results.map(([, b]) => `${b.workRef} ${b.orderId}`)).size, 1);
    assert.equal(w.ledger.items.size, 1);
    assert.equal(w.pp.orders.size, 1);
  });

  it('after PayPal made the order but its answer was lost: the retry gets that order, not a second one', async () => {
    const w = world();
    const body = orderBody();
    let lose = true;
    const real = w.deps.fetch;
    const fetch = async (url, init) => {
      const res = await real(url, init);
      if (lose && url.endsWith('/v2/checkout/orders')) {
        lose = false;
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      return res;
    };
    const send = async () => (await captureLogs(() => handleOrder(post('/api/donate/order', body), ENV, { ...w.deps, fetch, settings: READY_SETTINGS, catalogue: CATALOGUE }))).result;
    assert.equal((await send()).status, 202);
    const [status, answer] = await read(await send());
    assert.equal(status, 200);
    assert.deepEqual([...w.pp.orders.keys()], [answer.orderId]);
    assert.equal(w.ledger.items.size, 1);
  });

  it('after the checkout was closed: told that nothing was charged and to start again (T-099)', async () => {
    const w = world();
    const body = orderBody();
    const [, made] = await read(await w.order(body));
    const item = await w.ledger.get(made.workRef);
    await w.ledger.update(item.workRef, item.version, applyEvent(item, { type: 'payment-cancelled' }, item.updatedAt + 1));
    const [status, answer] = await read(await w.order(body));
    assert.deepEqual([status, answer.code, answer.orderId], [409, 'expired', undefined]);
    assert.match(answer.error, /nothing has been charged\. Please start again/);
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('after the payment has gone further: refused with the reference, and nothing new is created', async () => {
    for (const events of [[{ type: 'capture-requested' }], [{ type: 'payment-failed' }], [{ type: 'capture-requested' }, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 3570, currency: 'GBP' }]]) {
      const w = world();
      const body = orderBody();
      const [, made] = await read(await w.order(body));
      const item = await w.ledger.get(made.workRef);
      await w.ledger.update(item.workRef, item.version, events.reduce((i, e) => applyEvent(i, e, i.updatedAt + 1), item));
      const [status, answer] = await read(await w.order(body));
      assert.deepEqual([status, answer.code, answer.workRef], [409, 'already-started', made.workRef]);
      assert.equal(w.pp.createCalls().length, 1);
    }
  });

  it('a changed basket or a new submission is a different donation and never gets the earlier order', async () => {
    const w = world();
    const body = orderBody();
    const refs = new Set();
    for (const b of [body, { ...body, contribution: false }, { ...body, lines: [{ slug: 'fund-a', amountPence: 1000 }, { slug: 'fund-b', amountPence: 2500 }] }, orderBody()]) {
      const [status, answer] = await read(await w.order(b));
      assert.equal(status, 200);
      refs.add(`${answer.workRef} ${answer.orderId}`);
    }
    assert.equal(refs.size, 4);
  });
});

describe('default wiring', () => {
  it('with the donations Sheet not configured, every endpoint answers 503 before any network call, as deployed today', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('no network call may be made');
    };
    try {
      const { result } = await captureLogs(async () => [
        await handleOrder(post('/api/donate/order', orderBody()), ENV),
        await handleCapture(post('/api/donate/capture', { workRef: 'DW-0123456789abcdef', orderId: 'ORDER1' }), ENV),
        await handleWebhook(
          post('/api/donate/webhook', { event_type: 'PAYMENT.CAPTURE.COMPLETED' }, {
            origin: null,
            headers: {
              'paypal-auth-algo': 'a',
              'paypal-cert-url': 'b',
              'paypal-transmission-id': 'c',
              'paypal-transmission-sig': 'd',
              'paypal-transmission-time': 'e',
            },
          }),
          ENV,
        ),
      ]);
      assert.deepEqual(result.map((r) => r.status), [503, 503, 503]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('an order needs the donations Sheet and the encrypted store, each set properly (T-106)', async () => {
    const store = { DONATION_STORE_DB: localD1(), DONATION_STORE_KEY: `1:${Buffer.alloc(32, 7).toString('base64')}` };
    const fetch = async () => assert.fail('no network call may be made');
    for (const [env, missing] of [
      [store, 'ledger'],
      [{ ...LEDGER_ENV, ...store, DONATION_LEDGER_URL: 'https://example.org/exec' }, 'ledger'],
      [{ ...LEDGER_ENV, ...store, DONATION_LEDGER_SECRET: undefined }, 'ledger'],
      [LEDGER_ENV, 'details store'],
      [{ ...LEDGER_ENV, ...store, DONATION_STORE_KEY: '1:short' }, 'details store'],
      [{ ...LEDGER_ENV, ...store, DONATION_STORE_DB: undefined }, 'details store'],
    ]) {
      const { result, lines } = await captureLogs(() => handleOrder(post('/api/donate/order', orderBody()), { ...ENV, ...env }, { fetch, settings: READY_SETTINGS }));
      assert.deepEqual([result.status, lines], [503, [`[donate/order] not configured: ${missing} (status 503)`]]);
    }
  });
});

describe('POST /api/donate/capture', () => {
  it('captures, verifies server-side and records the capture', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const res = await w.capture({ workRef, orderId });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, status: 'captured', workRef });
    const item = await w.ledger.get(workRef);
    assert.equal(item.payment.state, 'captured');
    assert.equal(item.payment.captureId, `CAP${orderId.slice(2)}`);
    assert.equal(item.recording.state, 'pending');
    const [call] = w.pp.captureCalls();
    assert.equal(call.headers['PayPal-Request-Id'], paypalRequestId(workRef, 'capture'));
    assert.equal(call.headers.Prefer, 'return=representation');
    assertCleanLogs(w.logs);
  });

  it('a repeated request returns the same success and never calls PayPal again', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const first = await (await w.capture({ workRef, orderId })).json();
    const callsBefore = w.pp.calls.length;
    const version = (await w.ledger.get(workRef)).version;
    for (let i = 0; i < 3; i++) {
      const again = await w.capture({ workRef, orderId });
      assert.equal(again.status, 200);
      assert.deepEqual(await again.json(), first);
    }
    assert.equal(w.pp.calls.length, callsBefore, 'no PayPal call at all');
    assert.equal(w.pp.captureCalls().length, 1);
    assert.equal((await w.ledger.get(workRef)).version, version);
  });

  it('concurrent requests make exactly one capture call', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const results = await Promise.all([w.capture({ workRef, orderId }), w.capture({ workRef, orderId }), w.capture({ workRef, orderId })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 202, 202]);
    assert.equal(w.pp.captureCalls().length, 1);
    assert.equal((await (await w.capture({ workRef, orderId })).json()).status, 'captured');
    assert.equal(w.pp.captureCalls().length, 1);
  });

  it('timeout after PayPal captured: capture-unknown, then reconciliation finds COMPLETED; one capture call ever', async () => {
    const w = world({ capture: 'timeout-after-capture' });
    const { workRef, orderId } = await w.approvedOrder();
    const first = await w.capture({ workRef, orderId });
    assert.equal(first.status, 202);
    assert.equal((await first.json()).code, 'pending');
    assert.equal((await w.ledger.get(workRef)).payment.state, 'capture-unknown');

    w.pp.state.capture = 'complete'; // PayPal is healthy again
    const getsBefore = w.pp.calls.filter((c) => c.method === 'GET').length;
    const second = await w.capture({ workRef, orderId });
    assert.equal(second.status, 200);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'captured');
    assert.equal(w.pp.calls.filter((c) => c.method === 'GET').length, getsBefore + 1, 'reconciled with GET order');
    assert.equal(w.pp.captureCalls().length, 1, 'exactly one capture call ever made');
    await w.capture({ workRef, orderId });
    assert.equal(w.pp.captureCalls().length, 1);
  });

  it('timeout before PayPal captured: reconciliation sees the order approved, then captures with the same PayPal-Request-Id', async () => {
    const w = world({ capture: 'timeout-before-capture' });
    const { workRef, orderId } = await w.approvedOrder();
    assert.equal((await w.capture({ workRef, orderId })).status, 202);
    w.pp.state.capture = 'complete';
    assert.equal((await w.capture({ workRef, orderId })).status, 200);
    const ids = w.pp.captureCalls().map((c) => c.headers['PayPal-Request-Id']);
    assert.deepEqual(ids, [paypalRequestId(workRef, 'capture'), paypalRequestId(workRef, 'capture')]);
    assert.equal(w.pp.orders.get(orderId).capture.status, 'COMPLETED');
  });

  it('a declined payment is failed and never captured again', async () => {
    const w = world({ capture: 'decline' });
    const { workRef, orderId } = await w.approvedOrder();
    const res = await w.capture({ workRef, orderId });
    assert.equal(res.status, 402);
    assert.equal((await res.json()).code, 'declined');
    assert.equal((await w.ledger.get(workRef)).payment.state, 'failed');
    w.pp.state.capture = 'complete';
    assert.equal((await w.capture({ workRef, orderId })).status, 409);
    assert.equal(w.pp.captureCalls().length, 1);
    assertCleanLogs(w.logs);
  });

  it('a capture PayPal still holds as PENDING is not paid', async () => {
    const w = world({ capture: 'pending' });
    const { workRef, orderId } = await w.approvedOrder();
    assert.equal((await w.capture({ workRef, orderId })).status, 202);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'capture-unknown');
    // A retry reconciles (GET) and does not capture again.
    assert.equal((await w.capture({ workRef, orderId })).status, 202);
    assert.equal(w.pp.captureCalls().length, 1);
  });

  it('a malformed capture response is unknown, then reconciled', async () => {
    const w = world({ capture: 'malformed' });
    const { workRef, orderId } = await w.approvedOrder();
    assert.equal((await w.capture({ workRef, orderId })).status, 202);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'capture-unknown');
    assert.equal((await w.capture({ workRef, orderId })).status, 200);
    assert.equal(w.pp.captureCalls().length, 1);
  });

  it('amount, currency, custom_id or order id mismatch: not paid', async () => {
    const tampers = {
      amount: (o) => ((o.purchase_units[0].payments.captures[0].amount.value = '0.01'), o),
      currency: (o) => ((o.purchase_units[0].payments.captures[0].amount.currency_code = 'USD'), o),
      customId: (o) => ((o.purchase_units[0].payments.captures[0].custom_id = 'DW-ffffffffffffffff'), o),
      orderId: (o) => ({ ...o, id: 'ORDER-OTHER' }),
    };
    for (const [name, tamper] of Object.entries(tampers)) {
      const w = world({ capture: tamper });
      const { workRef, orderId } = await w.approvedOrder();
      const res = await w.capture({ workRef, orderId });
      assert.equal(res.status, 502, name);
      assert.equal((await res.json()).code, 'not-verified', name);
      const item = await w.ledger.get(workRef);
      assert.equal(item.payment.state, 'capture-unknown', name);
      assert.equal(item.payment.captureId, null, name);
    }
  });

  it('capture before donor approval is not charged and is captured once approved', async () => {
    const w = world();
    const res = await w.order();
    const { workRef, orderId } = await res.json();
    const early = await w.capture({ workRef, orderId });
    assert.equal(early.status, 409);
    assert.equal((await early.json()).code, 'not-approved');
    w.pp.approve(orderId);
    assert.equal((await w.capture({ workRef, orderId })).status, 200);
    assert.equal(w.pp.orders.get(orderId).capture.status, 'COMPLETED');
  });

  it('never accepts a browser amount or success flag, a wrong order id or a bad reference', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    for (const body of [
      { workRef, orderId, amountPence: 1 },
      { workRef, orderId, status: 'COMPLETED' },
      { workRef, orderId, paid: true },
      { workRef: 'DW-x', orderId },
      { workRef, orderId: '../x' },
      { workRef, orderId: '' },
      { workRef, orderId: null },
      { orderId },
    ]) {
      assert.equal((await w.capture(body)).status, 400, JSON.stringify(Object.keys(body)));
    }
    assert.equal((await w.capture({ workRef, orderId: 'ORDER-OTHER' })).status, 404);
    assert.equal((await w.capture({ workRef: 'DW-ffffffffffffffff', orderId })).status, 404);
    assert.equal((await w.capture({ workRef, orderId }, ENV, { origin: 'https://example.com' })).status, 403);
    assert.equal(w.pp.captureCalls().length, 0);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'order-created');
  });

  it('the work reference alone completes an approved payment, or reports its outcome, and never charges twice (T-104, #196)', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    for (let i = 0; i < 3; i++) {
      const res = await w.capture({ workRef });
      assert.deepEqual([res.status, await res.json()], [200, { ok: true, status: 'captured', workRef }]);
    }
    assert.equal(w.pp.captureCalls().length, 1);
    assert.equal(w.pp.orders.get(orderId).capture.status, 'COMPLETED');
    const { result: off } = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef }), ENV, { ...w.deps, onlinePayment: false }));
    assert.equal(off.status, 200, 'still reported once online payment is off');

    const other = world();
    const made = await (await other.order()).json();
    const early = await other.capture({ workRef: made.workRef });
    assert.deepEqual([early.status, (await early.json()).code], [409, 'not-approved'], 'not approved: nothing is charged');
    assert.equal((await other.capture({ workRef: 'DW-ffffffffffffffff' })).status, 404);
  });

  it('online payment switched off after the order was made: no PayPal call of any kind, in sandbox or live mode', async () => {
    const live = { ...ENV, PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' };
    for (const env of [ENV, live]) {
      for (const onlinePayment of [false, undefined, 'true']) {
        const w = world();
        const { workRef, orderId } = await w.approvedOrder();
        const calls = w.pp.calls.length;
        const { result: res } = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, orderId }), env, { ...w.deps, onlinePayment }));
        assert.equal(res.status, 503);
        assert.equal(w.pp.calls.length, calls, 'nothing sent to PayPal, not even a token request');
        assert.equal(w.pp.orders.get(orderId).capture, null);
        assert.equal((await w.ledger.get(workRef)).payment.state, 'order-created');
      }
    }
  });

  it('online payment switched off: a payment already captured is still reported, from the ledger alone', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    assert.equal((await w.capture({ workRef, orderId })).status, 200);
    const calls = w.pp.calls.length;
    const { result: res } = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, orderId }), ENV, { ...w.deps, onlinePayment: false }));
    assert.deepEqual([res.status, await res.json()], [200, { ok: true, status: 'captured', workRef }]);
    assert.equal(w.pp.calls.length, calls);
  });

  it('by default it follows the repository’s own setting, which is on for the trial (T-109)', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const { onlinePayment: _, ...deps } = w.deps;
    const { result: res } = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, orderId }), ENV, deps));
    assert.equal(checkout.onlinePayment, true);
    assert.equal(res.status, 200);
  });

  it('fails closed with 503 when the ledger or PayPal is not configured', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const calls = w.pp.calls.length;
    for (const [env, over] of [
      [ENV, { ledgerFor: () => null }],
      [{ ...ENV, PAYPAL_MODE: 'live' }, {}],
    ]) {
      const res = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, orderId }), env, { ...w.deps, ...over }));
      assert.equal(res.result.status, 503);
    }
    assert.equal(w.pp.calls.length, calls);
  });

  it('takes no money while the encrypted store is missing or malformed, and still reports a payment already taken (T-106)', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const { storeFor: _, ...deps } = w.deps; // the real connection
    const store = { DONATION_STORE_DB: localD1(), DONATION_STORE_KEY: `1:${Buffer.alloc(32, 7).toString('base64')}` };
    const capture = (env) => captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, orderId }), { ...ENV, ...env }, deps));
    const calls = w.pp.calls.length;
    const bad = [{}, { ...store, DONATION_STORE_DB: undefined }, { ...store, DONATION_STORE_KEY: undefined }, { ...store, DONATION_STORE_KEY: '1:short' }];
    for (const env of bad) {
      const { result, lines } = await capture(env);
      assert.deepEqual([result.status, lines], [503, ['[donate/capture] not configured: details store (status 503)']]);
    }
    assert.equal(w.pp.calls.length, calls, 'PayPal is not contacted');
    assert.equal((await w.ledger.get(workRef)).payment.state, 'order-created');

    assert.equal((await capture(store)).result.status, 200);
    const after = w.pp.calls.length;
    for (const env of bad) assert.equal((await capture(env)).result.status, 200);
    assert.equal(w.pp.calls.length, after);
  });
});

describe('POST /api/donate/capture, looking first (T-134)', () => {
  it('an order the donor hasn’t approved stays exactly as it was, and can still be paid', async () => {
    const w = world();
    const { workRef, orderId, approveUrl } = await (await w.order()).json();
    assert.equal(approveUrl, `https://www.sandbox.paypal.com/checkoutnow?token=${orderId}`);
    const before = await w.ledger.get(workRef);
    for (let i = 0; i < 2; i++) {
      const res = await w.capture({ workRef, lookFirst: true });
      assert.deepEqual([res.status, (await res.json()).code], [409, 'not-approved']);
    }
    assert.deepEqual(await w.ledger.get(workRef), before);
    assert.equal(w.pp.captureCalls().length, 0);
    w.pp.approve(orderId);
    assert.equal((await w.capture({ workRef, lookFirst: true })).status, 200);
    assert.equal(w.pp.captureCalls().length, 1);
  });

  it('PayPal not answering is unclear, an order it no longer has was never paid, and any other value is refused', async () => {
    const w = world();
    const { workRef, orderId } = await (await w.order()).json();
    const before = await w.ledger.get(workRef);
    const down = async (url, init) => {
      if (init.method === 'GET') throw new Error('unreachable');
      return w.deps.fetch(url, init);
    };
    const { result } = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, lookFirst: true }), ENV, { ...w.deps, fetch: down }));
    assert.equal(result.status, 202);
    for (const lookFirst of [false, 'true', 1]) assert.equal((await w.capture({ workRef, lookFirst })).status, 400);
    w.pp.orders.delete(orderId);
    assert.equal((await w.capture({ workRef, lookFirst: true })).status, 409);
    assert.deepEqual(await w.ledger.get(workRef), before);
  });

  it('takes a payment only for an order that matches and is approved; one already paid is recorded without another capture (T-134)', async () => {
    /** One donation the donor has approved, with PayPal's answer about its order changed. */
    const ask = async (change) => {
      const w = world();
      const { workRef, orderId } = await w.approvedOrder();
      const before = await w.ledger.get(workRef);
      const altered = async (url, init) => {
        const res = await w.deps.fetch(url, init);
        return init.method === 'GET' ? new Response(JSON.stringify(change(await res.json(), workRef)), { status: 200 }) : res;
      };
      const { result } = await captureLogs(() => handleCapture(post('/api/donate/capture', { workRef, lookFirst: true }), ENV, { ...w.deps, fetch: altered }));
      return { status: result.status, item: await w.ledger.get(workRef), before, captures: w.pp.captureCalls().length };
    };
    const unit = (o, extra) => ({ ...o, purchase_units: [{ ...o.purchase_units[0], ...extra }] });
    const captured = (o, workRef, status, value = '35.70') =>
      unit({ ...o, status: 'COMPLETED' }, { payments: { captures: [{ id: 'CAPTURE0000000001', status, amount: { currency_code: 'GBP', value }, custom_id: workRef }] } });
    const refused = {
      'another order': [502, (o) => ({ ...o, id: 'ORDER-OTHER' })],
      'two purchase units': [502, (o) => ({ ...o, purchase_units: [o.purchase_units[0], o.purchase_units[0]] })],
      'another donation': [502, (o) => unit(o, { custom_id: 'DW-ffffffffffffffff' })],
      'another amount': [502, (o, ref) => captured(o, ref, 'COMPLETED', '1.00')],
      'no purchase unit': [202, (o) => ({ ...o, purchase_units: [] })],
      'an unknown status': [202, (o) => ({ ...o, status: 'SYNTHETIC' })],
      'a pending capture': [202, (o, ref) => captured(o, ref, 'PENDING')],
    };
    for (const [name, [status, change]] of Object.entries(refused)) {
      const got = await ask(change);
      assert.deepEqual([got.status, got.captures], [status, 0], name);
      assert.deepEqual(got.item, got.before, name);
    }
    const voided = await ask((o) => ({ ...o, status: 'VOIDED' }));
    assert.deepEqual([voided.status, voided.captures, voided.item.payment.state], [402, 0, 'failed']);
    const paid = await ask((o, ref) => captured(o, ref, 'COMPLETED'));
    assert.deepEqual([paid.status, paid.captures, paid.item.payment.state], [200, 0, 'captured']);
    const approved = await ask((o) => o);
    assert.deepEqual([approved.status, approved.captures, approved.item.payment.state], [200, 1, 'captured']);
  });
});

describe('POST /api/donate/webhook', () => {
  const SIGNED = {
    'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-SYNTHETIC',
    'paypal-transmission-id': 'tx-SYNTHETIC',
    'paypal-transmission-sig': 'sig-SYNTHETIC',
    'paypal-transmission-time': '2026-12-06T12:00:00Z',
  };
  const completedEvent = (workRef, orderId) => ({
    id: 'WH-EVENT-SYNTHETIC',
    event_type: 'PAYMENT.CAPTURE.COMPLETED',
    resource: {
      id: 'CAP-SYNTHETIC',
      status: 'COMPLETED',
      amount: { currency_code: 'GBP', value: '35.70' },
      custom_id: workRef,
      supplementary_data: { related_ids: { order_id: orderId } },
    },
  });

  /** An item whose capture timed out after PayPal captured it: the webhook should settle it. */
  async function uncertain() {
    const w = world({ capture: 'timeout-after-capture' });
    const ids = await w.approvedOrder();
    assert.equal((await w.capture(ids)).status, 202);
    return { w, ...ids };
  }

  it('rejects a bad signature with 400 and changes nothing', async () => {
    const { w, workRef, orderId } = await uncertain();
    w.pp.state.verify = 'FAILURE';
    const before = await w.ledger.get(workRef);
    const calls = w.pp.calls.length;
    const res = await w.webhook(completedEvent(workRef, orderId), SIGNED);
    assert.equal(res.status, 400);
    assert.deepEqual(await w.ledger.get(workRef), before);
    const after = w.pp.calls.slice(calls);
    assert.ok(after.every((c) => !c.url.includes('/v2/checkout/orders')), 'no order lookup or capture');
    assertCleanLogs(w.logs);
  });

  it('rejects missing signature headers or a non-JSON body without calling PayPal', async () => {
    const { w, workRef, orderId } = await uncertain();
    const calls = w.pp.calls.length;
    const { 'paypal-transmission-sig': _, ...unsigned } = SIGNED;
    assert.equal((await w.webhook(completedEvent(workRef, orderId), unsigned)).status, 400);
    assert.equal((await w.webhook('not json', SIGNED)).status, 400);
    assert.equal(w.pp.calls.length, calls);
  });

  it('PAYMENT.CAPTURE.COMPLETED reconciles the item from custom_id; a replay is a no-op; it never captures', async () => {
    const { w, workRef, orderId } = await uncertain();
    const res = await w.webhook(completedEvent(workRef, orderId), SIGNED);
    assert.equal(res.status, 200);
    const item = await w.ledger.get(workRef);
    assert.equal(item.payment.state, 'captured');
    const lookups = w.pp.calls.filter((c) => c.method === 'GET').length;
    for (let i = 0; i < 3; i++) assert.equal((await w.webhook(completedEvent(workRef, orderId), SIGNED)).status, 200);
    assert.deepEqual(await w.ledger.get(workRef), item, 'replay changed nothing');
    assert.equal(w.pp.calls.filter((c) => c.method === 'GET').length, lookups, 'replay made no PayPal lookups');
    assert.equal(w.pp.captureCalls().length, 1);
    // And the browser's retry now sees the same success.
    assert.equal((await w.capture({ workRef, orderId })).status, 200);
    assert.equal(w.pp.captureCalls().length, 1);
    assertCleanLogs(w.logs);
  });

  it('still records a payment already taken while the encrypted store is missing or malformed (T-106)', async () => {
    const key = `1:${Buffer.alloc(32, 7).toString('base64')}`;
    const bad = [{}, { DONATION_STORE_KEY: key }, { DONATION_STORE_DB: localD1() }, { DONATION_STORE_DB: localD1(), DONATION_STORE_KEY: '1:short' }];
    for (const env of bad) {
      const { w, workRef, orderId } = await uncertain();
      const { storeFor: _, ...deps } = w.deps; // the real connection, so a store check here would refuse
      const { result, lines } = await captureLogs(() =>
        handleWebhook(post('/api/donate/webhook', completedEvent(workRef, orderId), { origin: null, headers: SIGNED }), { ...ENV, ...env }, deps),
      );
      assert.equal(result.status, 200);
      assert.equal((await w.ledger.get(workRef)).payment.state, 'captured');
      assert.equal(w.pp.captureCalls().length, 1, 'the webhook takes no money itself');
      assertCleanLogs(lines);
    }
  });

  it('ignores unknown event types and unknown references with 200', async () => {
    const { w, workRef, orderId } = await uncertain();
    const before = await w.ledger.get(workRef);
    assert.equal((await w.webhook({ ...completedEvent(workRef, orderId), event_type: 'CHECKOUT.ORDER.VOIDED' }, SIGNED)).status, 200);
    assert.equal((await w.webhook(completedEvent('DW-ffffffffffffffff', orderId), SIGNED)).status, 200);
    assert.equal((await w.webhook(completedEvent('not-a-ref', orderId), SIGNED)).status, 200);
    assert.equal((await w.webhook(completedEvent(workRef, 'ORDER-OTHER'), SIGNED)).status, 200);
    assert.deepEqual(await w.ledger.get(workRef), before);
  });

  const approvedEvent = (workRef, orderId) => ({ event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: orderId, status: 'APPROVED', purchase_units: [{ custom_id: workRef }] } });

  it('CHECKOUT.ORDER.APPROVED takes the payment of a donor who never came back, once, whoever asks next (T-134)', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    for (let i = 0; i < 2; i++) assert.equal((await w.webhook(approvedEvent(workRef, orderId), SIGNED)).status, 200);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'captured');
    assert.equal((await w.capture({ workRef, lookFirst: true })).status, 200);
    assert.equal((await w.webhook(completedEvent(workRef, orderId), SIGNED)).status, 200);
    assert.equal(w.pp.captureCalls().length, 1);
    assertCleanLogs(w.logs);
  });

  it('CHECKOUT.ORDER.APPROVED captures nothing without a good signature, for another order, an order PayPal says isn’t approved, or while payment or the store is off (T-134)', async () => {
    const w = world();
    const { workRef, orderId } = await w.approvedOrder();
    const before = await w.ledger.get(workRef);
    w.pp.state.verify = 'FAILURE';
    assert.equal((await w.webhook(approvedEvent(workRef, orderId), SIGNED)).status, 400);
    w.pp.state.verify = 'SUCCESS';
    assert.equal((await w.webhook(approvedEvent(workRef, 'ORDER-OTHER'), SIGNED)).status, 200);
    for (const resource of [null, {}, { id: orderId, purchase_units: {} }, { id: orderId, purchase_units: [null] }]) assert.equal((await w.webhook({ event_type: 'CHECKOUT.ORDER.APPROVED', resource }, SIGNED)).status, 200);
    for (const off of [{ onlinePayment: false }, { storeFor: () => null }]) {
      const { result } = await captureLogs(() => handleWebhook(post('/api/donate/webhook', approvedEvent(workRef, orderId), { origin: null, headers: SIGNED }), ENV, { ...w.deps, ...off }));
      assert.equal(result.status, 200);
    }
    assert.deepEqual(await w.ledger.get(workRef), before);
    assert.equal(w.pp.captureCalls().length, 0);
    w.pp.orders.get(orderId).status = 'CREATED';
    await w.webhook(approvedEvent(workRef, orderId), SIGNED);
    assert.equal(w.pp.orders.get(orderId).capture, null);
  });

  it('answers 503 (so PayPal retries) when it cannot verify or is not configured', async () => {
    const { w, workRef, orderId } = await uncertain();
    assert.equal((await w.webhook(completedEvent(workRef, orderId), SIGNED, { ...ENV, PAYPAL_WEBHOOK_ID: '' })).status, 503);
    assert.equal((await w.webhook(completedEvent(workRef, orderId), SIGNED, { ...ENV, PAYPAL_MODE: 'live' })).status, 503);
    w.pp.state.verify = 'MAYBE';
    assert.equal((await w.webhook(completedEvent(workRef, orderId), SIGNED)).status, 503);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'capture-unknown');
  });

  it('whether online payment is on or off: an earlier payment is confirmed with read-only calls, and an uncaptured order stays uncaptured', async () => {
    const { w, workRef, orderId } = await uncertain();
    const readOnly = (c) => c.method === 'GET' || c.url.endsWith('/v1/oauth2/token') || c.url.endsWith('/v1/notifications/verify-webhook-signature');
    let before = w.pp.calls.length;
    assert.equal((await w.webhook(completedEvent(workRef, orderId), SIGNED)).status, 200);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'captured');
    assert.ok(w.pp.calls.length > before && w.pp.calls.slice(before).every(readOnly));

    const other = world();
    const ids = await other.approvedOrder();
    before = other.pp.calls.length;
    await other.webhook(completedEvent(ids.workRef, ids.orderId), SIGNED);
    assert.ok(other.pp.calls.length > before && other.pp.calls.slice(before).every(readOnly));
    assert.equal(other.pp.orders.get(ids.orderId).capture, null);
    assert.equal((await other.ledger.get(ids.workRef)).payment.state, 'order-created');
  });

  it('answers 503 (so PayPal retries) when the order lookup fails, and settles when PayPal sends the event again', async () => {
    const { w, workRef, orderId } = await uncertain();
    const event = JSON.stringify(completedEvent(workRef, orderId));
    const lookupDown = async (url, init) => {
      if (init.method === 'GET') throw new Error('unreachable');
      return w.deps.fetch(url, init);
    };
    const { result: res } = await captureLogs(() => handleWebhook(post('/api/donate/webhook', event, { origin: null, headers: SIGNED }), ENV, { ...w.deps, fetch: lookupDown }));
    assert.equal(res.status, 503);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'capture-unknown');
    assert.equal((await w.webhook(event, SIGNED)).status, 200);
    assert.equal((await w.ledger.get(workRef)).payment.state, 'captured');
    assert.equal(w.pp.captureCalls().length, 1);
  });
});
