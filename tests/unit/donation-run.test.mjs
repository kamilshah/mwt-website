// T-096 (#188, REQ-PAY-001): the scheduled run, end to end. The real endpoint works against both sandboxed scripts, the
// encrypted store over a local database, a mocked PayPal and a mocked Gmail, with one clock. Synthetic data only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleCapture } from '../../functions/api/donate/capture.ts';
import { MAX_RUN_BYTES, handleRun } from '../../functions/api/donate/run.ts';
import { GMAIL_SEND_URL, GOOGLE_TOKEN_URL } from '../../lib/contact/gmail.ts';
import { signRecord } from '../../lib/contact/sheet.ts';
import { appsScriptLedger } from '../../lib/donation/appsScriptLedger.ts';
import { checkoutDetails, parseCheckoutDetails } from '../../lib/donation/checkoutDetails.ts';
import { donationDetailsStore } from '../../lib/donation/d1Store.ts';
import { MemoryLedger, recordEvent } from '../../lib/donation/ledger.ts';
import { runOnce } from '../../lib/donation/run.ts';
import { ORDER_CHECKS_MS, applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { createPayPalClient } from '../../lib/paypal/client.ts';
import funds from '../../content/funds.json' with { type: 'json' };
import { localD1 } from '../helpers/d1-sqlite.mjs';
import { LEDGER_ENV, loadDonationsScript } from '../helpers/donations-apps-script.mjs';
import { DONOR } from '../helpers/donation-fixtures.mjs';
import { ENV as PAYPAL_ENV, captureLogs, fakePayPal } from '../helpers/fake-paypal.mjs';
import { GIFTAID_URL, loadGiftAidScript } from '../helpers/giftaid-apps-script.mjs';

const RUN_URL = 'https://mercywelfaretrust.com/api/donate/run';
const RUN_SECRET = 'run-'.repeat(10);
const GA_SECRET = 'test-giftaid-secret';
const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 28, 12);
const FUND = funds.funds[0];
const LINE = { slug: FUND.slug, name: FUND.name, code: FUND.code, amountPence: 2500, dailyRatePence: null, days: null };
const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;

function world() {
  const clock = { now: T0 };
  const script = loadDonationsScript({ clock });
  const ga = loadGiftAidScript({ secret: GA_SECRET, clock });
  script.context.setup();
  const pp = fakePayPal();
  const mail = { sent: [], mode: 'ok' };
  const count = { external: 0 };
  const fetch = async (url, init) => {
    count.external += /script\.google\.com/.test(url) ? 2 : 1; // the scripts answer with a redirect, which counts too
    if (url === GIFTAID_URL) return ga.fetch(url, init);
    if (url === LEDGER_ENV.DONATION_LEDGER_URL) return script.fetch(url, init);
    if (url === GOOGLE_TOKEN_URL) return Response.json({ access_token: 'SYNTHETIC' });
    if (url === GMAIL_SEND_URL) {
      if (mail.mode === 'refused') return new Response('', { status: 429 });
      mail.sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
      if (mail.mode === 'lost') throw new Error('connection dropped');
      return Response.json({ id: mail.sent.length.toString(16).padStart(16, '0') });
    }
    return pp.fetch(url, init);
  };
  const env = {
    ...LEDGER_ENV,
    ...PAYPAL_ENV,
    GIFTAID_SHEETS_WEBHOOK_URL: GIFTAID_URL,
    GIFTAID_SHEETS_WEBHOOK_SECRET: GA_SECRET,
    DONATION_STORE_DB: localD1(),
    DONATION_STORE_KEY: `1:${Buffer.alloc(32, 7).toString('base64')}`,
    GMAIL_CLIENT_ID: 'SYNTHETIC',
    GMAIL_CLIENT_SECRET: 'SYNTHETIC',
    GMAIL_REFRESH_TOKEN: 'SYNTHETIC',
    CONTACT_FROM_EMAIL: ['sender', 'example.org'].join('@'),
    RECEIPT_TEST_RECIPIENTS: DONOR.email,
    DONATION_PROCESSING: 'on',
    DONATION_RUN_SECRET: RUN_SECRET,
  };
  const { ledger } = appsScriptLedger(LEDGER_ENV, script.fetch, { now: () => clock.now });
  const { store } = donationDetailsStore(env, { parse: parseCheckoutDetails, gate: async () => null });
  const w = { clock, fetch, script, ga, pp, mail, env, ledger, store, count, logs: [], start: 0, pick: 0 };
  /** A checkout with its details saved; `events` take the payment further. `first` null: no order was made. */
  w.donation = async (n, events = [], orderId = `ORDER${n}`, first = { type: 'order-created', orderId }, line = LINE) => {
    const payloadRef = `DP-${n.toString(16).padStart(16, '0')}`;
    const order = { currency: 'GBP', lines: [line], contributionPence: 50, donationPence: 2500, contributionPercent: 2, totalPence: 2550 };
    const details = checkoutDetails({ submissionId: '', donor: { ...DONOR, emailUpdates: true, noPost: false }, giftAid: true }, order, 'v1');
    assert.equal((await store.save({ workRef: ref(n), payloadRef }, details, clock.now)).status, 'saved');
    const item = [first, ...events].filter(Boolean).reduce((i, e) => applyEvent(i, e, clock.now), newWorkItem({ workRef: ref(n), payloadRef, amountPence: 2550, now: clock.now }));
    await ledger.create(item);
    return item;
  };
  w.paid = (n, line) => w.donation(n, [{ type: 'capture-verified', captureId: `SYNTH0CAPTURE${n}0`, amountPence: 2550, currency: 'GBP' }], undefined, undefined, line);
  /** A checkout whose create request reached PayPal but whose answer never came back (T-098). */
  w.timedOut = async (n) => {
    const { value } = createPayPalClient(PAYPAL_ENV, pp.fetch);
    pp.state.create = 'timeout-after-create';
    await value.createOrder(ref(n), { currency: 'GBP', lines: [LINE], contributionPence: 50, totalPence: 2550 });
    pp.state.create = 'ok';
    pp.calls.length = 0;
    await w.donation(n, [], undefined, { type: 'order-unknown' });
  };
  w.body = async (over = {}, secret = RUN_SECRET) => {
    const { ts = clock.now, id = 'RN-00000000000000a1', record = { op: 'donation.run' } } = over;
    return { v: 1, ts, id, record, sig: await signRecord(secret, ts, id, record), ...over };
  };
  w.call = async (body, { envOver = {}, fetchOver = fetch, method = 'POST', deps = {} } = {}) => {
    const init = { method, headers: { 'content-type': 'application/json' }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) };
    let asked = 0; // the first random number says where the lists start, the second which item is picked
    const { result, lines } = await captureLogs(() => handleRun(new Request(RUN_URL, init), { ...env, ...envOver }, { fetch: fetchOver, now: () => clock.now, random: () => (asked++ ? w.pick : w.start), ...deps }));
    w.logs.push(...lines);
    return { status: result.status, ...(await result.json()) };
  };
  w.run = async (over) => w.call(await w.body(), over);
  /** Runs until nothing more moves on, as the trigger does. */
  w.runAll = async () => {
    for (let i = 0; i < 10; i++) if (!(await w.run()).more) return;
  };
  w.item = (n) => ledger.get(ref(n));
  w.rows = () => script.sheets.Donations.data.length - 1;
  w.held = async (n) => (await store.read({ workRef: ref(n), payloadRef: `DP-${n.toString(16).padStart(16, '0')}` })).status;
  return w;
}

const states = (i) => [i.payment.state, i.recording.state, i.receipt.state, i.payloadRemoved];

describe('the scheduled run: a paid donation (T-096, #188)', () => {
  it('is recorded, receipted and its details removed, one step a call, then nothing is left to do', async () => {
    const w = world();
    await w.paid(1);
    assert.deepEqual(await w.run(), { status: 200, ok: true, more: true });
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'pending', false]);
    assert.equal(w.rows(), 1);
    assert.equal(w.ga.sheets.Donations.data.length, 2, 'fed to the Gift Aid Sheet');
    await w.run();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', false]);
    assert.equal(w.mail.sent.length, 1);
    assert.ok(w.mail.sent[0].includes(DONOR.email));
    assert.equal(await w.held(1), 'found');
    await w.run();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', true]);
    assert.equal(await w.held(1), 'removed');
    const before = w.pp.calls.length;
    assert.deepEqual(await w.run(), { status: 200, ok: true, more: false });
    assert.equal(w.rows(), 1);
    assert.equal(w.mail.sent.length, 1);
    assert.equal(w.pp.calls.length, before);
  });

  it('a fund priced by the day: the record and the receipt show the rate and days from checkout, not today’s rate (T-111, #180)', async () => {
    const w = world();
    const fund = funds.funds.find((f) => f.dailyRateGbp);
    assert.notEqual(fund.dailyRateGbp, 5);
    await w.paid(1, { slug: fund.slug, name: fund.name, code: fund.code, amountPence: 2500, dailyRatePence: 500, days: 5 });
    await w.runAll();
    const [headers, row] = w.script.sheets.Donations.data;
    assert.deepEqual(['Daily rate (£)', 'Days', 'Amount (£)'].map((h) => row[headers.indexOf(h)]), [5, 5, 25]);
    assert.equal(w.mail.sent.length, 1);
    const parts = [...w.mail.sent[0].matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'));
    assert.equal(parts.length, 2);
    for (const part of parts) assert.ok(part.includes(`${fund.name} (5 days at £5.00 a day)`));
  });

  it('each call stays inside Cloudflare’s 50 outgoing requests, also when an earlier recording must be looked up', async () => {
    const w = world();
    const item = await w.paid(1);
    await recordEvent(w.ledger, item.workRef, { type: 'stage-started', stage: 'recording' }, T0);
    let most = 0;
    for (let i = 0; i < 4; i++) {
      w.count.external = 0;
      await w.run();
      most = Math.max(most, w.count.external);
    }
    assert.equal((await w.item(1)).payloadRemoved, true);
    assert.ok(most > 10 && most <= 30, `most: ${most}`);
  });

  it('a recording that fails recovers on the retry schedule', async () => {
    const w = world();
    await w.paid(1);
    const broken = { DONATION_STORE_KEY: `2:${Buffer.alloc(32, 9).toString('base64')}` };
    assert.equal((await w.run({ envOver: broken })).more, false);
    assert.equal((await w.item(1)).recording.attempts, 1);
    await w.run();
    assert.equal(w.rows(), 0, 'not before the first retry time');
    w.clock.now += MIN;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', true]);
    assert.equal(w.rows(), 1);
  });

  it('a refused receipt is sent again later; one that may have gone out never is', async () => {
    const w = world();
    await w.paid(1);
    w.mail.mode = 'refused';
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'pending', false]);
    w.clock.now += MIN;
    w.mail.mode = 'lost';
    await w.runAll();
    assert.equal((await w.item(1)).receipt.state, 'uncertain');
    w.mail.mode = 'ok';
    for (let i = 0; i < 12; i++) {
      w.clock.now += 6 * HOUR;
      await w.runAll();
    }
    assert.equal(w.mail.sent.length, 1, 'never repeated');
    assert.equal((await w.item(1)).receipt.state, 'uncertain', 'left for the owner');
    assert.equal(await w.held(1), 'found');
    assert.equal(w.rows(), 1);
  });

  it('a run that stopped mid-step is picked up when its lease ends, and nothing is recorded twice', async () => {
    const w = world();
    await w.paid(1);
    let calls = 0;
    const dying = async (url, init) => {
      const { op } = JSON.parse(init.body).record;
      if (op === 'donation.record') await w.script.fetch(url, init); // the rows are written…
      if (op === 'donation.record' || calls > 0) {
        calls += 1;
        throw new Error('stopped'); // …and everything after that is lost, the lease's release included
      }
      return w.script.fetch(url, init);
    };
    assert.equal((await w.run({ fetchOver: dying })).status, 503);
    assert.equal((await w.item(1)).recording.state, 'in-progress');
    await w.run();
    assert.equal((await w.item(1)).recording.state, 'in-progress', 'the lease still holds');
    w.clock.now += 5 * MIN + 1;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', true]);
    assert.equal(w.rows(), 1);
  });

  it('runs that overlap do each step once', async () => {
    const w = world();
    await w.paid(1);
    for (let i = 0; i < 5; i++) await Promise.all([w.run(), w.run(), w.run()]);
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', true]);
    assert.equal(w.rows(), 1);
    assert.equal(w.mail.sent.length, 1);
  });
});

describe('the scheduled run: an order whose creation timed out (T-096, T-098)', () => {
  const on = { deps: { onlinePayment: true } };

  it('while online payment is on, asks once a minute has passed and finds the first order, never a second one', async () => {
    const w = world();
    await w.timedOut(1);
    w.clock.now += MIN - 1000;
    assert.deepEqual(await w.run(on), { status: 200, ok: true, more: false });
    assert.equal(w.pp.calls.length, 0);
    w.clock.now += 1000;
    assert.deepEqual(await w.run(on), { status: 200, ok: true, more: false });
    const { payment } = await w.item(1);
    assert.equal(payment.state, 'order-created');
    assert.deepEqual([...w.pp.orders.keys()], [payment.orderId]);
    assert.deepEqual(w.pp.createCalls().map((c) => c.headers['PayPal-Request-Id']), [`${ref(1)}-create`]);
    assert.equal(w.pp.captureCalls().length, 0);
    assert.equal(w.rows(), 0);
  });

  it('refused by PayPal: the unsuccessful record is written, no receipt, and the details go', async () => {
    const w = world();
    await w.timedOut(1);
    w.pp.state.create = 'reject';
    w.clock.now += MIN;
    assert.equal((await w.run(on)).more, true, 'the record is due at once');
    for (let i = 0; i < 5; i++) await w.run(on);
    const item = await w.item(1);
    assert.deepEqual([item.payment.state, item.recording.state, item.payloadRemoved], ['failed', 'done', true]);
    assert.equal(w.rows(), 1);
    assert.equal(w.mail.sent.length, 0);
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('by default online payment is off: nothing is ever sent, and after the last check it is left for the owner', async () => {
    const w = world();
    await w.timedOut(1);
    for (const ms of [...ORDER_CHECKS_MS, 24 * HOUR]) {
      w.clock.now = T0 + ms;
      assert.equal((await w.run()).status, 200);
    }
    assert.equal(w.pp.calls.length, 0);
    assert.equal((await w.item(1)).payment.state, 'order-unresolved');
    assert.equal(await w.held(1), 'found', 'its details are kept');
  });
});

describe('the scheduled run: closing an unfinished checkout after 24 hours (T-099, #191)', () => {
  const DAY = 24 * HOUR;
  /** An order the donor never completed, as PayPal holds it. */
  const unfinished = async (w, n, status = 'CREATED', capture = null) => {
    w.pp.orders.set(`ORDER${n}`, { id: `ORDER${n}`, status, workRef: ref(n), amountPence: 2550, capture });
    return w.donation(n);
  };
  const paypalPaths = (w) => w.pp.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).filter((p) => !p.includes('oauth2'));

  it('not before 24 hours; then PayPal is asked, the record is written without an address, and only then the details go', async () => {
    for (const status of ['CREATED', 'PAYER_ACTION_REQUIRED', 'APPROVED', 'VOIDED']) {
      const w = world();
      await unfinished(w, 1, status);
      w.clock.now = T0 + DAY - 1;
      assert.deepEqual(await w.run(), { status: 200, ok: true, more: false });
      assert.equal(w.pp.calls.length, 0);
      w.clock.now = T0 + DAY;
      assert.deepEqual(await w.run(), { status: 200, ok: true, more: true });
      assert.deepEqual(paypalPaths(w), ['GET /v2/checkout/orders/ORDER1'], 'read only');
      assert.deepEqual(states(await w.item(1)), ['cancelled', 'pending', 'not-started', false]);
      assert.deepEqual([w.rows(), await w.held(1)], [0, 'found']);
      await w.run();
      assert.deepEqual(states(await w.item(1)), ['cancelled', 'done', 'not-started', false]);
      assert.deepEqual([w.rows(), await w.held(1)], [1, 'found'], 'recorded before the details go');
      const row = JSON.stringify(w.script.sheets.Donations.data[1]);
      for (const kept of ['Abandoned', DONOR.email]) assert.ok(row.includes(kept));
      for (const gone of [DONOR.street, DONOR.postcode, DONOR.town]) assert.ok(!row.includes(gone));
      await w.run();
      assert.equal(await w.held(1), 'removed');
      const calls = w.pp.calls.length;
      for (const at of [DAY + MIN, DAY + HOUR, 30 * DAY]) {
        w.clock.now = T0 + at;
        assert.deepEqual(await w.run(), { status: 200, ok: true, more: false });
      }
      assert.deepEqual([w.rows(), w.mail.sent.length, w.pp.calls.length], [1, 0, calls], 'once, and no email');
      assert.equal(w.ga.sheets.Donations?.data.length ?? 1, 1, 'never fed to the Gift Aid Sheet');
    }
  });

  it('PayPal shows a payment after all: it carries on as a paid donation', async () => {
    const w = world();
    await unfinished(w, 1, 'COMPLETED', { id: 'SYNTH0CAPTURE01', status: 'COMPLETED' });
    w.clock.now = T0 + DAY;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', true]);
    assert.ok(JSON.stringify(w.script.sheets.Donations.data[1]).includes('Completed'));
    assert.equal(w.mail.sent.length, 1);
    assert.equal(w.pp.captureCalls().length, 0);
  });

  it('PayPal can’t be reached, or its answer doesn’t match: nothing is closed, and it is asked again an hour later', async () => {
    const down = (w) => (url, init) => (url.includes('/v2/checkout/orders/') ? Promise.reject(new Error('down')) : w.fetch(url, init));
    const noToken = (w) => (url, init) => (url.includes('/v1/oauth2/token') ? new Response('{}', { status: 404 }) : w.fetch(url, init));
    for (const [fetchOver, amountPence] of [[down, 2550], [noToken, 2550], [null, 9999]]) {
      const w = world();
      await unfinished(w, 1, 'COMPLETED', { id: 'SYNTH0CAPTURE01', status: 'COMPLETED' });
      w.pp.orders.get('ORDER1').amountPence = amountPence;
      w.clock.now = T0 + DAY;
      assert.equal((await w.run(fetchOver ? { fetchOver: fetchOver(w) } : {})).status, 200);
      assert.deepEqual(states(await w.item(1)), ['order-created', 'not-started', 'not-started', false]);
      const calls = w.pp.calls.length;
      w.clock.now += 30 * MIN;
      await w.run();
      assert.equal(w.pp.calls.length, calls);
      w.pp.orders.set('ORDER1', { id: 'ORDER1', status: 'CREATED', workRef: ref(1), amountPence: 2550, capture: null });
      w.clock.now += 30 * MIN;
      await w.runAll();
      assert.deepEqual(states(await w.item(1)), ['cancelled', 'done', 'not-started', true]);
    }
  });

  it('PayPal no longer has the order: closed, but only while no capture was ever asked for', async () => {
    const w = world();
    await w.donation(1);
    await w.donation(2, [{ type: 'capture-requested' }, { type: 'capture-unknown' }]);
    w.clock.now = T0 + DAY;
    for (let i = 0; i < 6; i++) await w.run();
    w.pick = 0.99;
    for (let i = 0; i < 6; i++) await w.run();
    assert.equal((await w.item(1)).payment.state, 'cancelled');
    assert.equal((await w.item(2)).payment.state, 'capture-unknown', 'it may have been paid');
    assert.equal(await w.held(2), 'found');
  });

  it('no order was ever made: closed and recorded without asking PayPal', async () => {
    const w = world();
    await w.donation(1, [], undefined, null);
    w.clock.now = T0 + DAY;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['cancelled', 'done', 'not-started', true]);
    assert.equal(w.pp.calls.length, 0);
    assert.equal(w.rows(), 1);
  });

  it('its details were never saved: closed with nothing to record; while the store can’t say, it stays open', async () => {
    const w = world();
    await w.ledger.create(newWorkItem({ workRef: ref(1), payloadRef: 'DP-0000000000000001', amountPence: 2550, now: T0 }));
    w.clock.now = T0 + DAY;
    const prepare = () => {
      throw new Error('down');
    };
    await w.run({ envOver: { DONATION_STORE_DB: { prepare } } });
    assert.equal((await w.item(1)).payment.state, 'pending');
    await w.runAll();
    const item = await w.item(1);
    assert.deepEqual([item.payment.state, item.payloadRef, item.recording.state], ['cancelled', null, 'not-started']);
    assert.equal(w.rows(), 0);
    w.clock.now += DAY;
    assert.deepEqual(await w.run(), { status: 200, ok: true, more: false });
  });

  it('the record can’t be written: the details are kept and it is tried again', async () => {
    const w = world();
    await unfinished(w, 1);
    w.clock.now = T0 + DAY;
    await w.run();
    await w.run({ envOver: { DONATION_STORE_KEY: `2:${Buffer.alloc(32, 9).toString('base64')}` } });
    assert.deepEqual([(await w.item(1)).recording.attempts, await w.held(1), w.rows()], [1, 'found', 0]);
    w.clock.now += MIN;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['cancelled', 'done', 'not-started', true]);
  });

  it('a donor who comes back to a closed checkout can’t be charged', async () => {
    const w = world();
    await unfinished(w, 1, 'APPROVED');
    w.clock.now = T0 + DAY;
    await w.runAll();
    const calls = w.pp.calls.length;
    const origin = 'https://mercywelfaretrust.com';
    const request = new Request(`${origin}/api/donate/capture`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ workRef: ref(1), orderId: 'ORDER1' }) });
    const { result } = await captureLogs(() => handleCapture(request, PAYPAL_ENV, { fetch: w.pp.fetch, ledgerFor: () => w.ledger, now: () => w.clock.now, onlinePayment: true }));
    assert.deepEqual([result.status, (await result.json()).code], [409, 'closed']);
    assert.equal(w.pp.calls.length, calls);
  });

  it('an order that timed out is checked first, and closed only once it is found', async () => {
    const w = world();
    await w.timedOut(1);
    w.clock.now = T0 + MIN;
    await w.run({ deps: { onlinePayment: true } });
    assert.equal((await w.item(1)).payment.state, 'order-created');
    w.clock.now = T0 + DAY;
    await w.runAll();
    assert.equal((await w.item(1)).payment.state, 'cancelled');
  });
});

describe('the scheduled run: payments without an outcome (T-096, #188)', () => {
  /** An order at PayPal whose capture was asked for and never confirmed. */
  async function unknown(w, status, capture) {
    w.pp.orders.set('ORDER1', { id: 'ORDER1', status, workRef: ref(1), amountPence: 2550, capture: capture ?? null });
    await w.donation(1, [{ type: 'capture-requested' }, { type: 'capture-unknown' }]);
  }

  it('waits 5 minutes, then asks PayPal and carries on when it was paid', async () => {
    const w = world();
    await unknown(w, 'COMPLETED', { id: 'SYNTH0CAPTURE01', status: 'COMPLETED' });
    w.clock.now += 5 * MIN - 1;
    assert.deepEqual(await w.run(), { status: 200, ok: true, more: false });
    assert.equal(w.pp.calls.length, 0);
    w.clock.now += 1;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['captured', 'done', 'done', true]);
    assert.equal(w.pp.captureCalls().length, 0, 'read only');
    assert.equal(w.pp.createCalls().length, 0);
  });

  it('never captured: the unsuccessful record is written without an address, no receipt, and the details go', async () => {
    const w = world();
    await unknown(w, 'APPROVED');
    w.clock.now += 5 * MIN;
    await w.runAll();
    assert.deepEqual(states(await w.item(1)), ['failed', 'done', 'not-started', true]);
    assert.equal(w.rows(), 1);
    assert.ok(!JSON.stringify(w.script.sheets.Donations.data[1]).includes(DONOR.street));
    assert.equal(w.mail.sent.length, 0);
    assert.equal(w.pp.captureCalls().length, 0);
  });

  it('an answer that can’t be trusted changes nothing, and after an hour is asked for only hourly', async () => {
    const w = world();
    await unknown(w, 'COMPLETED', { id: 'SYNTH0CAPTURE01', status: 'COMPLETED' });
    w.pp.orders.get('ORDER1').amountPence = 9999;
    w.clock.now += 5 * MIN;
    await w.run();
    assert.equal((await w.item(1)).payment.state, 'capture-unknown');
    assert.ok(w.logs.some((l) => l.includes('paypal check: mismatch')));
    const calls = w.pp.calls.length;
    w.clock.now = T0 + 90 * MIN;
    await w.run();
    assert.equal(w.pp.calls.length, calls);
    w.clock.now = T0 + 2 * HOUR;
    await w.run();
    assert.ok(w.pp.calls.length > calls);
  });

  it('a stuck item can’t hold up another: any waiting item can be picked', async () => {
    const w = world();
    await unknown(w, 'COMPLETED', { id: 'SYNTH0CAPTURE01', status: 'PENDING' });
    w.clock.now += 5 * MIN;
    await w.paid(2);
    assert.deepEqual(await w.run(), { status: 200, ok: true, more: true });
    assert.equal((await w.item(2)).recording.state, 'pending', 'the first was picked');
    w.pick = 0.99;
    await w.run();
    assert.equal((await w.item(2)).recording.state, 'done');
  });

  it('more than 50 stuck items can’t hold up a newer one, and an all-stuck list asks to be called again', async () => {
    const w = world();
    const stuck = [];
    for (let n = 1; n <= 55; n++) stuck.push(await w.donation(n, [{ type: 'capture-requested' }, { type: 'capture-unknown' }]));
    w.clock.now += 1000; // too soon to ask PayPal, so none of the 55 can be worked on
    await w.paid(56);
    assert.deepEqual(await w.run(), { status: 200, ok: true, more: true });
    assert.equal((await w.item(56)).recording.state, 'pending', 'the oldest 50 only');
    w.start = 55 / 2 ** 31;
    await w.run();
    assert.equal((await w.item(56)).recording.state, 'done');
    assert.equal(w.pp.calls.length, 0);
    const reached = new Set();
    for (let start = 0; start < 60; start++) for (const i of await w.ledger.due(w.clock.now, 50, start)) reached.add(i.workRef);
    assert.equal(reached.size, 56);
    assert.ok(stuck.every((i) => reached.has(i.workRef)));
  });

  it('more than 50 removals that keep being refused can’t hold up a newer one', async () => {
    const ledger = new MemoryLedger();
    const refs = Array.from({ length: 56 }, (_, i) => `DW-${String(i).padStart(16, '0')}`);
    for (const [i, workRef] of refs.entries()) {
      const { item } = await ledger.create(newWorkItem({ workRef, amountPence: 100, payloadRef: 'DP-0000000000000001', now: i }));
      const done = { ...item, payment: { ...item.payment, state: 'failed' }, recording: { ...item.recording, state: 'done' }, version: item.version + 1 };
      assert.equal((await ledger.update(workRef, item.version, done)).ok, true);
    }
    const tried = [];
    const run = async (start) => {
      const numbers = [start / 2 ** 31, 0]; // where the lists start, then which item is picked
      const removeDetails = async (item) => (tried.push(item.workRef), item.workRef === refs[55]);
      return runOnce({ ledger, steps: {}, removeDetails, now: 1000, random: () => numbers.shift() });
    };
    assert.equal((await run(0)).more, true);
    await run(55);
    assert.deepEqual(tried, [refs[0], refs[55]]);
  });

  it('both lists start at a new random position in each run', async () => {
    const asked = [];
    const list = (name) => async (now, limit, start) => (asked.push([name, limit, start]), []);
    for (const r of [0, 0.5]) await runOnce({ ledger: { due: list('due'), settled: list('settled') }, steps: {}, removeDetails: async () => false, now: T0, random: () => r });
    assert.deepEqual(asked, [['due', 50, 0], ['settled', 50, 0], ['due', 50, 2 ** 30], ['settled', 50, 2 ** 30]]);
  });

  it('details whose permanent record is missing are kept', async () => {
    const w = world();
    await w.paid(1);
    await w.run();
    await w.run();
    w.script.sheets.Donations.data.splice(1);
    assert.equal((await w.run()).more, false);
    assert.equal(await w.held(1), 'found');
    assert.equal((await w.item(1)).payloadRemoved, false);
  });
});

describe('the scheduled run: who may start it (T-096, #188)', () => {
  it('off, or any setting missing: 503 and no outgoing request', async () => {
    const w = world();
    await w.paid(1);
    const missing = Object.keys(w.env).filter((k) => !['DONATION_PROCESSING', 'DONATION_RUN_SECRET', 'PAYPAL_WEBHOOK_ID', 'RECEIPT_TEST_RECIPIENTS', 'PAYPAL_MODE', 'PAYPAL_LIVE_APPROVED', 'TURNSTILE_SECRET_KEY'].includes(k));
    const cases = [
      ...[undefined, '', 'true', 'ON', 'off'].map((v) => ({ DONATION_PROCESSING: v })),
      ...[undefined, '', 'short', w.env.DONATION_LEDGER_SECRET].map((v) => ({ DONATION_RUN_SECRET: v })),
      ...missing.map((k) => ({ [k]: undefined })),
    ];
    w.count.external = 0;
    for (const envOver of cases) assert.equal((await w.run({ envOver })).status, 503, JSON.stringify(Object.keys(envOver)));
    const long = 'x'.repeat(40);
    assert.equal((await w.call(await w.body({}, long), { envOver: { DONATION_RUN_SECRET: long, DONATION_LEDGER_SECRET: long } })).status, 503, 'the ledger’s secret is refused');
    assert.equal(w.count.external, 0);
  });

  it('refuses anything not signed, fresh and exactly this request, without an outgoing request', async () => {
    const w = world();
    await w.paid(1);
    const good = await w.body();
    const bad = [
      'not json', '', '[]', 'null', { ...good, sig: undefined }, { ...good, sig: good.sig.replace(/.$/, (c) => (c === '0' ? '1' : '0')) },
      { ...good, ts: T0 + 1 }, { ...good, id: 'RN-00000000000000a2' }, { ...good, v: 2 }, await w.body({}, 'y'.repeat(40)),
      await w.body({ ts: T0 - 5 * MIN - 1 }), await w.body({ ts: T0 + 5 * MIN + 1 }), await w.body({ ts: String(T0) }), await w.body({ id: 'DR-00000000000000a1' }),
      await w.body({ record: { op: 'ledger.due' } }), await w.body({ record: { op: 'donation.run', workRef: ref(1) } }), { ...good, extra: 'x'.repeat(MAX_RUN_BYTES) },
    ];
    w.count.external = 0;
    for (const [i, body] of bad.entries()) assert.equal((await w.call(body)).status, 401, `case ${i}`);
    assert.equal((await w.call(null, { method: 'GET' })).status, 405);
    assert.equal(w.count.external, 0);
  });

  it('the same request again does only what is already due', async () => {
    const w = world();
    await w.paid(1);
    const body = await w.body();
    for (let i = 0; i < 6; i++) assert.equal((await w.call(body)).status, 200);
    assert.equal(w.rows(), 1);
    assert.equal(w.mail.sent.length, 1);
  });

  it('logs hold fixed labels and work references only', async () => {
    const w = world();
    await w.paid(1);
    await w.runAll();
    assert.ok(w.logs.length >= 3);
    for (const line of w.logs) {
      assert.match(line, /^\[donate\/run\] [a-z -]+(: [a-z -]+)?( DW-[0-9a-f]{16})?( \(status \d{3}\))?$/);
      for (const secret of [...Object.values(DONOR), RUN_SECRET]) assert.ok(!line.includes(secret));
    }
  });
});

describe('Donations.gs: the one-minute trigger (T-096, #188)', () => {
  async function ready() {
    const w = world();
    Object.assign(w.script.props, { RUN_URL, RUN_SECRET });
    return w;
  }

  it('calls the website only when there is work, with a request the website accepts', async () => {
    const w = await ready();
    w.script.context.processDonations();
    assert.equal(w.script.outgoing.calls.length, 0, 'nothing due');
    await w.paid(1);
    w.script.context.processDonations();
    const [{ url, options }] = w.script.outgoing.calls;
    assert.equal(w.script.outgoing.calls.length, 1, 'the answer didn’t say there is more');
    assert.equal(url, RUN_URL);
    assert.equal(options.followRedirects, false);
    assert.equal((await w.call(options.payload)).status, 200);
    assert.deepEqual(Object.keys(JSON.parse(options.payload)), ['v', 'ts', 'id', 'record', 'sig']);
    assert.deepEqual(JSON.parse(options.payload).record, { op: 'donation.run' });
  });

  it('also calls when only details are left to remove', async () => {
    const w = await ready();
    await w.paid(1);
    await w.run();
    await w.run();
    w.script.context.processDonations();
    assert.equal(w.script.outgoing.calls.length, 1);
    await w.run();
    w.script.context.processDonations();
    assert.equal(w.script.outgoing.calls.length, 1);
  });

  it('repeats while there is more, at most 10 times or 40 seconds, and stops on any problem', async () => {
    const more = { code: 200, text: '{"ok":true,"more":true}' };
    const cases = [
      [() => more, 10],
      [(n) => (n < 3 ? more : { code: 200, text: '{"ok":true,"more":false}' }), 3],
      [() => ({ code: 503, text: '{"more":true}' }), 1],
      [() => ({ code: 200, text: '<html>' }), 1],
      [() => { throw new Error('unreachable'); }, 1],
    ];
    for (const [answer, expected] of cases) {
      const w = await ready();
      await w.paid(1);
      w.script.outgoing.answer = answer;
      w.script.context.processDonations();
      assert.equal(w.script.outgoing.calls.length, expected);
    }
    const w = await ready();
    await w.paid(1);
    w.script.outgoing.answer = () => {
      w.clock.now += 15_000;
      return more;
    };
    w.script.context.processDonations();
    assert.equal(w.script.outgoing.calls.length, 3);
  });

  it('does nothing until both settings are right', async () => {
    for (const change of [{ RUN_URL: undefined }, { RUN_SECRET: undefined }, { RUN_URL: RUN_URL.replace('https', 'http') }, { RUN_URL: `${RUN_URL}?x=1` }, { RUN_URL: `https://user@${RUN_URL.slice(8)}` }]) {
      const w = await ready();
      await w.paid(1);
      Object.assign(w.script.props, change);
      w.script.context.processDonations();
      assert.equal(w.script.outgoing.calls.length, 0);
    }
  });

  it('has no trigger until it is started, only one after that, and none once stopped', () => {
    const { script } = world();
    assert.equal(script.triggers.length, 0, 'setup doesn’t start it');
    script.context.startProcessing();
    script.context.startProcessing();
    assert.deepEqual(script.triggers.map((t) => [t.getHandlerFunction(), t.minutes]), [['processDonations', 1]]);
    script.context.stopProcessing();
    assert.equal(script.triggers.length, 0);
  });

  it('shows a new secret once and never logs it; replacing one needs a yes', () => {
    const load = (answer) => loadDonationsScript({ answer });
    const refused = load('NO');
    refused.context.generateRunSecret();
    const first = refused.props.RUN_SECRET;
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.deepEqual(refused.dialogs.map((d) => d.text), [first]);
    refused.context.generateRunSecret();
    assert.equal(refused.props.RUN_SECRET, first);
    assert.equal(refused.dialogs.length, 2);
    assert.ok(!refused.dialogs[1].text.includes(first));
    const agreed = load('YES');
    agreed.props.RUN_SECRET = first;
    agreed.context.generateRunSecret();
    assert.match(agreed.props.RUN_SECRET, /^[0-9a-f]{64}$/);
    assert.notEqual(agreed.props.RUN_SECRET, first);
    assert.deepEqual([...refused.logged, ...agreed.logged], []);
  });
});
