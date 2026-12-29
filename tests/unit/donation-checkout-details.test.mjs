// T-097 (#189, REQ-PAY-001): the donor's details are checked, held encrypted and confirmed BEFORE PayPal is called;
// the same submission twice gives one record and one order; and donor details stay out of logs, answers, PayPal's
// request and the work item. The endpoint runs with a mocked PayPal, a memory ledger and the real encrypted store
// over a local database. Synthetic data only; no network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { handleOrder } from '../../functions/api/donate/order.ts';
import { holdDetails, parseCheckoutDetails, readCheckoutInput, storedDetailsSource } from '../../lib/donation/checkoutDetails.ts';
import { donationDetailsStore } from '../../lib/donation/d1Store.ts';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { donationRecorder } from '../../lib/donation/recording.ts';
import { declarationRef, submissionRefs } from '../../lib/donation/submission.ts';
import { applyEvent } from '../../lib/donation/workflow.ts';
import { DECLARATION_VERSION } from '../../lib/giftaid/declaration.ts';
import { localD1 } from '../helpers/d1-sqlite.mjs';
import { BASKET, CATALOGUE, DONOR, NO_RATE, READY_SETTINGS, checkoutBody, pricedFixture } from '../helpers/donation-fixtures.mjs';
import { LEDGER_ENV, loadDonationsScript } from '../helpers/donations-apps-script.mjs';
import { ENV, captureLogs, fakePayPal } from '../helpers/fake-paypal.mjs';
import { GIFTAID_URL, loadGiftAidScript } from '../helpers/giftaid-apps-script.mjs';

const ORIGIN = 'https://mercywelfaretrust.com';
const NOW = Date.UTC(2026, 11, 28, 12);
const STORE_KEY = `1:${Buffer.alloc(32, 7).toString('base64')}`;
// "United Kingdom" is left out: it is the form's default and says nothing about the donor.
const DONOR_VALUES = Object.values(DONOR).filter((v) => v !== DONOR.title && v !== DONOR.country);

function world(paypalOptions = {}) {
  const pp = fakePayPal(paypalOptions);
  const ledger = new MemoryLedger();
  const db = localD1();
  const s = donationDetailsStore({ DONATION_STORE_DB: db, DONATION_STORE_KEY: STORE_KEY }, { parse: parseCheckoutDetails, gate: async () => null });
  assert.equal(s.status, 'on');
  const logs = [];
  const answers = [];
  const deps = { fetch: pp.fetch, ledgerFor: () => ledger, storeFor: () => s.store, now: () => NOW, settings: READY_SETTINGS, catalogue: CATALOGUE };
  return {
    pp,
    ledger,
    db,
    store: s.store,
    logs,
    answers,
    async order(body, over = {}) {
      const request = new Request(`${ORIGIN}/api/donate/order`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ turnstileToken: 'SYNTHETIC', ...body }),
      });
      const { result, lines } = await captureLogs(() => handleOrder(request, ENV, { ...deps, ...over }));
      logs.push(...lines);
      const text = await result.text();
      answers.push(text);
      return { status: result.status, body: JSON.parse(text) };
    },
  };
}

function assertNoDonorData(texts) {
  for (const text of texts) for (const v of DONOR_VALUES) assert.ok(!text.includes(v), `donor value in: ${text.slice(0, 80)}`);
}

describe('checkout: saving the donor’s details (T-097, #189)', () => {
  it('stores both parts before PayPal is called; the work item holds only the opaque reference', async () => {
    const w = world();
    const body = checkoutBody({ donor: { ...DONOR, firstName: `  ${DONOR.firstName} `, postcode: DONOR.postcode.toLowerCase() } });
    const refs = await submissionRefs(body.submissionId, pricedFixture());
    let atPayPal;
    const res = await w.order(body, {
      fetch: async (url, init) => {
        if (url.endsWith('/v2/checkout/orders')) atPayPal = await w.store.read(refs);
        return w.pp.fetch(url, init);
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.workRef, refs.workRef);
    assert.deepEqual(atPayPal, {
      status: 'found',
      contents: {
        v: 1,
        donor: { ...DONOR, emailUpdates: true, noPost: false },
        order: {
          lines: [
            { slug: 'fund-a', name: 'Fund A', code: 'SYN-A', amountPence: 2500, ...NO_RATE },
            { slug: 'fund-b', name: 'Fund B', code: 'SYN-B', amountPence: 1000, ...NO_RATE },
          ],
          contributionPence: 70,
          giftAid: { claimed: true, wording: DECLARATION_VERSION, reference: await declarationRef(refs.workRef) },
        },
      },
    });
    const item = await w.ledger.get(refs.workRef);
    assert.equal(item.payloadRef, refs.payloadRef);
    assert.match(refs.payloadRef, /^DP-[0-9a-f]{16}$/);
  });

  it('without Gift Aid no wording is stored, and an overseas address is accepted', async () => {
    const w = world();
    const body = checkoutBody({ giftAid: false, declaration: false, donor: { ...DONOR, country: 'Example Country', postcode: '', phone: '', title: '' } });
    assert.equal((await w.order(body)).status, 200);
    const { contents } = await w.store.read(await submissionRefs(body.submissionId, pricedFixture()));
    assert.deepEqual(contents.order.giftAid, { claimed: false, wording: null, reference: null });
    assert.equal(contents.donor.country, 'Example Country');
  });

  it('refuses each invalid field with a fixed message, before Turnstile, the ledger, the store or PayPal', async () => {
    const w = world();
    const bad = {
      title: 'Token Zyx',
      firstName: '<Zyx>',
      surname: '',
      email: 'zyx-at-example',
      phone: 'call Zyx',
      houseNameOrNumber: 'Zyx'.repeat(20),
      street: `Zyx${String.fromCharCode(7)}`,
      town: 'Zyx'.repeat(30),
      postcode: 'ZYX',
      country: '',
    };
    for (const [field, value] of Object.entries(bad)) {
      const res = await w.order(checkoutBody({ donor: { ...DONOR, [field]: value } }));
      assert.equal(res.status, 422, field);
      assert.equal(res.body.code, 'donor');
      assert.ok(res.body.errors[field], field);
    }
    const undeclared = await w.order(checkoutBody({ declaration: false }));
    assert.deepEqual(Object.keys(undeclared.body.errors), ['declaration']);
    const overseas = await w.order(checkoutBody({ donor: { ...DONOR, country: 'Example Country' } }));
    assert.deepEqual(Object.keys(overseas.body.errors), ['country']);
    assert.equal(w.pp.calls.length, 0);
    assert.equal(w.db.rows().length, 0);
    for (const t of [...w.logs, ...w.answers]) assert.ok(!/zyx/i.test(t), 'the input is never repeated');
  });

  it('refuses unknown, missing and wrongly typed fields', async () => {
    const w = world();
    const { phone: _, ...noPhone } = DONOR;
    for (const over of [
      { donor: { ...DONOR, dateOfBirth: 'x' } },
      { donor: noPhone },
      { donor: { ...DONOR, surname: 5 } },
      { donor: [DONOR] },
      { donor: null },
      { giftAid: 'yes' },
      { declaration: undefined },
      { emailUpdates: 1 },
      { noPost: null },
      { submissionId: 'not-a-uuid' },
      { submissionId: undefined },
      { nickname: 'x' },
    ]) {
      assert.equal((await w.order(checkoutBody(over))).status, 400, JSON.stringify(Object.keys(over)));
    }
    assert.equal(w.pp.calls.length, 0);
    assert.equal(w.db.rows().length, 0);
  });
});

describe('checkout: when the details can’t be held (T-097, #189)', () => {
  it('a failed save creates no PayPal order, and trying again works', async () => {
    const w = world();
    const body = checkoutBody();
    w.db.fail.match = /INSERT/i;
    w.db.fail.next = 'before';
    const res = await w.order(body);
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'unavailable');
    assert.equal(w.pp.createCalls().length, 0);
    assert.equal((await w.order(body)).status, 200);
    assert.equal(w.db.rows().length, 1);
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('a save whose answer was lost goes on only once the stored details are read back and match', async () => {
    const w = world();
    w.db.fail.match = /INSERT/i;
    w.db.fail.next = 'after';
    assert.equal((await w.order(checkoutBody())).status, 200);
    assert.equal(w.db.rows().length, 1);
  });

  it('an unknown save that can’t be read back, or a store that throws, charges nothing', async () => {
    const stores = [
      { save: async () => ({ status: 'uncertain' }), read: async () => ({ status: 'failed', reason: 'unavailable' }) },
      { save: async () => ({ status: 'uncertain' }), read: async () => ({ status: 'missing' }) },
      { save: async () => ({ status: 'refused', reason: 'conflict' }), read: async () => ({ status: 'missing' }) },
      {
        save: async () => {
          throw new Error(DONOR.surname);
        },
      },
    ];
    for (const store of stores) {
      const w = world();
      assert.equal((await w.order(checkoutBody(), { storeFor: () => store })).status, 503);
      assert.equal(w.pp.createCalls().length, 0);
      assertNoDonorData([...w.logs, ...w.answers]);
    }
  });
});

describe('checkout: the same submission twice (T-097, #189)', () => {
  it('one after the other: one record, one order, the same answer', async () => {
    const w = world();
    const body = checkoutBody();
    const first = await w.order(body);
    const second = await w.order(body);
    assert.equal(first.status, 200);
    assert.deepEqual(second, first);
    assert.equal(w.db.rows().length, 1);
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('at the same moment: one record and one PayPal order', async () => {
    const w = world();
    const body = checkoutBody();
    const results = await Promise.all([w.order(body), w.order(body), w.order(body)]);
    assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
    assert.equal(new Set(results.map((r) => r.body.orderId)).size, 1);
    assert.equal(w.db.rows().length, 1);
    assert.equal(w.pp.orders.size, 1);
  });

  it('with different details: refused, and the first is kept', async () => {
    const w = world();
    const body = checkoutBody();
    assert.equal((await w.order(body)).status, 200);
    const before = w.db.rows();
    for (const over of [{ donor: { ...DONOR, town: 'Token-Foxtrot' } }, { noPost: true }, { giftAid: false }]) {
      const res = await w.order({ ...body, ...over });
      assert.deepEqual([res.status, res.body.code], [409, 'changed'], Object.keys(over)[0]);
    }
    assert.deepEqual(w.db.rows(), before);
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('with a different basket: a separate donation with its own record and order, and the first is unchanged', async () => {
    const w = world();
    const body = checkoutBody();
    const first = await w.order(body);
    const [before] = w.db.rows();
    for (const over of [{ contribution: false }, { lines: [BASKET[0]] }]) {
      const res = await w.order({ ...body, ...over });
      assert.equal(res.status, 200);
      assert.notEqual(res.body.workRef, first.body.workRef);
      assert.notEqual(res.body.orderId, first.body.orderId);
    }
    assert.equal(w.db.rows().length, 3);
    assert.ok(w.db.rows().some((r) => isDeepStrictEqual(r, before)));
  });

  it('after the payment has moved on: refused with the reference, and no new order', async () => {
    const w = world();
    const body = checkoutBody();
    const { body: made } = await w.order(body);
    const item = await w.ledger.get(made.workRef);
    await w.ledger.update(item.workRef, item.version, applyEvent(item, { type: 'capture-requested' }, NOW));
    const res = await w.order(body);
    assert.deepEqual([res.status, res.body.code, res.body.workRef], [409, 'already-started', made.workRef]);
    assert.equal(w.pp.createCalls().length, 1);
  });

  it('details that were removed can’t be stored again', async () => {
    const store = { save: async () => ({ status: 'refused', reason: 'removed' }) };
    assert.equal(await holdDetails(store, await submissionRefs(checkoutBody().submissionId, pricedFixture()), {}, NOW), 'different');
  });
});

describe('checkout: privacy (T-097, #189)', () => {
  it('no donor detail in logs, answers, the PayPal request, the work item or the raw table', async () => {
    for (const create of ['ok', 'reject', 'timeout']) {
      const w = world({ create });
      const body = checkoutBody();
      await w.order(body);
      const refs = await submissionRefs(body.submissionId, pricedFixture());
      const item = await w.ledger.get(refs.workRef);
      const calls = w.pp.calls.map((c) => `${c.url} ${JSON.stringify(c.headers)} ${c.body ?? ''}`);
      assert.ok(calls.length > 1 && w.logs.length > 0);
      assertNoDonorData([...w.logs, ...w.answers, ...calls, JSON.stringify(item), JSON.stringify(w.db.rows())]);
      assert.ok(!JSON.stringify(item).includes(body.submissionId) && !w.logs.join().includes(body.submissionId));
    }
  });

  it('the module holds no text about this charity and imports nothing outside lib/', () => {
    const source = readFileSync('lib/donation/checkoutDetails.ts', 'utf8');
    assert.doesNotMatch(source, /mercy|mwt|from '(next|react|@\/)/i);
    for (const [, from] of source.matchAll(/from '([^']+)'/g)) assert.match(from, /^\.\//);
  });
});

describe('the recorder’s details source (T-097, #189)', () => {
  const EMAIL_MAX = `${'e'.repeat(242)}@example.org`;
  // Every text field at the longest the checkout accepts.
  const LONGEST = {
    title: 'Miss',
    firstName: 'F'.repeat(35),
    surname: 'S'.repeat(35),
    email: EMAIL_MAX,
    phone: `+${'0'.repeat(29)}`,
    houseNameOrNumber: 'H'.repeat(40),
    street: 'R'.repeat(100),
    town: 'T'.repeat(60),
    postcode: 'P'.repeat(20),
    country: 'C'.repeat(60),
  };

  /** Places an order and moves its payment to the given outcome. */
  async function paid(w, body, outcome, over) {
    const { body: made, status } = await w.order(body, over);
    assert.equal(status, 200);
    let item = await w.ledger.get(made.workRef);
    if (outcome === 'capture-verified') {
      item = applyEvent(item, { type: 'capture-requested' }, NOW + 1);
      return applyEvent(item, { type: outcome, captureId: 'SYNTH0CAPTURE01', amountPence: item.amountPence, currency: 'GBP' }, NOW + 2);
    }
    return applyEvent(item, { type: outcome }, NOW + 2);
  }

  it('gives the recorder the stored donor, the stored prices and the time the payment was verified', async () => {
    const w = world();
    const item = await paid(w, checkoutBody(), 'capture-verified');
    assert.deepEqual(await storedDetailsSource(w.store)(item), {
      donor: { ...DONOR, emailUpdates: true, noPost: false },
      paymentDate: NOW + 2,
      lines: BASKET.map((l, i) => ({ ...l, name: CATALOGUE.funds[i].name, code: CATALOGUE.funds[i].code, ...NO_RATE })),
      contributionPence: 70,
      giftAid: { claimed: true, reference: null, declaration: { reference: await declarationRef(item.workRef), wording: DECLARATION_VERSION, declaredAt: NOW } },
    });
  });

  it('knows nothing before an outcome or without stored details, and throws when the store can’t answer', async () => {
    const w = world();
    const source = storedDetailsSource(w.store);
    const { body } = await w.order(checkoutBody());
    assert.equal(await source(await w.ledger.get(body.workRef)), null);
    const item = await paid(w, checkoutBody(), 'payment-failed');
    assert.equal(await source({ ...item, payloadRef: null }), null);
    assert.equal(await source({ ...item, payloadRef: 'DP-ffffffffffffffff' }), null);
    w.db.fail.next = 'before';
    await assert.rejects(source(item), (e) => !DONOR_VALUES.some((v) => e.message.includes(v)));
  });

  it('whatever checkout accepts, the charity’s Sheet accepts: a paid and a failed donation at the longest values', async () => {
    const w = world();
    const secret = 'test-giftaid-secret';
    const script = loadDonationsScript({ clock: { now: NOW } });
    const ga = loadGiftAidScript({ secret, now: NOW, rows: [], donations: null });
    script.context.setup();
    const { recorder } = donationRecorder(
      { ...LEDGER_ENV, GIFTAID_SHEETS_WEBHOOK_URL: GIFTAID_URL, GIFTAID_SHEETS_WEBHOOK_SECRET: secret },
      (url, init) => (url === GIFTAID_URL ? ga.fetch(url, init) : script.fetch(url, init)),
      { now: () => NOW, details: storedDetailsSource(w.store) },
    );
    const body = () => checkoutBody({ donor: LONGEST, giftAid: false, declaration: false });
    const good = await paid(w, body(), 'capture-verified');
    assert.deepEqual(await recorder.record(good), { status: 'done', ref: good.workRef });
    const failed = await paid(w, body(), 'payment-failed');
    assert.deepEqual(await recorder.recordUnsuccessful(failed), { status: 'done', ref: failed.workRef });
    assert.equal(script.sheets.Donations.data.length, 1 + 2 * BASKET.length);
  });

  it('a rate that changes after checkout never alters the donation, its record or a retry (T-111, #180)', async () => {
    const w = world();
    const secret = 'test-giftaid-secret';
    const script = loadDonationsScript({ clock: { now: NOW } });
    const ga = loadGiftAidScript({ secret, now: NOW, rows: [], donations: null });
    script.context.setup();
    const { recorder } = donationRecorder(
      { ...LEDGER_ENV, GIFTAID_SHEETS_WEBHOOK_URL: GIFTAID_URL, GIFTAID_SHEETS_WEBHOOK_SECRET: secret },
      (url, init) => (url === GIFTAID_URL ? ga.fetch(url, init) : script.fetch(url, init)),
      { now: () => NOW, details: storedDetailsSource(w.store) },
    );
    const at = (dailyRateGbp) => ({ catalogue: { funds: [...CATALOGUE.funds, { slug: 'daily', name: 'Daily Fund', code: 'SYN-D', dailyRateGbp }] } });
    const body = checkoutBody({ lines: [{ slug: 'daily', amountPence: 2800 }, BASKET[0]] });
    const today = at(7);
    const item = await paid(w, body, 'capture-verified', today);
    today.catalogue.funds.at(-1).dailyRateGbp = 14; // 2800 would now be 2 days

    const { lines } = await storedDetailsSource(w.store)(item);
    assert.deepEqual(lines.map((l) => [l.slug, l.amountPence, l.dailyRatePence, l.days]), [['daily', 2800, 700, 4], ['fund-a', 2500, null, null]]);
    for (let i = 0; i < 2; i++) assert.deepEqual(await recorder.record(item), { status: 'done', ref: item.workRef });
    const [headers, ...rows] = script.sheets.Donations.data;
    const cells = (name) => rows.map((r) => r[headers.indexOf(name)]);
    assert.deepEqual([cells('Fund slug'), cells('Amount (£)'), cells('Daily rate (£)'), cells('Days')], [['daily', 'fund-a'], [28, 25], [7, ''], [4, '']]);

    assert.equal((await w.order(body, today)).status, 409, 'the same form at the new rate is a new donation');
  });

  it('refuses anything over the longest values', () => {
    for (const [field, value] of Object.entries(LONGEST)) {
      const r = readCheckoutInput(checkoutBody({ giftAid: false, declaration: false, donor: { ...LONGEST, [field]: `${value}${field === 'email' ? 'g' : 'x'}` } }));
      assert.equal(r.reason, 'invalid', field);
      assert.deepEqual(Object.keys(r.errors), [field]);
    }
  });
});

describe('stored contents are checked when read back (T-097, #189)', () => {
  it('accepts only the exact shape', async () => {
    const w = world();
    const body = checkoutBody();
    await w.order(body);
    const { contents } = await w.store.read(await submissionRefs(body.submissionId, pricedFixture()));
    assert.ok(parseCheckoutDetails(contents));
    const change = (fn) => {
      const c = structuredClone(contents);
      fn(c);
      return parseCheckoutDetails(c);
    };
    for (const fn of [
      (c) => (c.v = 2),
      (c) => (c.extra = 1),
      (c) => delete c.donor.phone,
      (c) => (c.donor.noPost = 'no'),
      (c) => (c.order.lines = []),
      (c) => (c.order.lines[0].amountPence = 0),
      (c) => (c.order.lines[0].code = null),
      (c) => delete c.order.lines[0].days,
      (c) => (c.order.lines[0].days = 5),
      (c) => (c.order.lines[0].dailyRatePence = 500),
      (c) => Object.assign(c.order.lines[0], { dailyRatePence: 500, days: 4 }),
      (c) => Object.assign(c.order.lines[0], { dailyRatePence: 5000, days: 0.5 }),
      (c) => Object.assign(c.order.lines[0], { dailyRatePence: '500', days: 5 }),
      (c) => Object.assign(c.order.lines[0], { amountPence: 367, dailyRatePence: 1, days: 367 }),
      (c) => (c.order.contributionPence = -1),
      (c) => (c.order.giftAid.wording = null),
      (c) => (c.order.giftAid.claimed = false),
      (c) => (c.order.giftAid.reference = null),
      (c) => (c.order.giftAid.reference = 'GA-1'),
      (c) => delete c.order.giftAid.reference,
    ])
      assert.equal(change(fn), null, String(fn));
  });
});
