// T-088 (#162, #173, T-053): duplicate-safe donation recording, the Gift Aid Sheet feed and the donor's
// details in the signed request (OD-3), end to end through the Cloudflare-side recorder (lib/donation/recording.ts) and the sandboxed Apps Scripts
// (integrations/google-sheet/Donations.gs and GiftAid.gs). Synthetic data only: emails are assembled at runtime, the
// postcode isn't a real one, other donor values are plain tokens, and PayPal ids are SYNTH0… placeholders in the #165 capture id format.
// The fake Sheets throw if a script ever deletes a row. No network, no Google calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { appsScriptLedger } from '../../lib/donation/appsScriptLedger.ts';
import { donationRecorder } from '../../lib/donation/recording.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { NO_RATE } from '../helpers/donation-fixtures.mjs';
import { LEDGER_ENV, loadDonationsScript, signedBody } from '../helpers/donations-apps-script.mjs';
import { GIFTAID_URL, loadGiftAidScript } from '../helpers/giftaid-apps-script.mjs';
import { FORM_POSTCODE } from '../helpers/privacy-samples.mjs';

const PAYLOAD_REF = 'DP-00000000000000a1'; // the encrypted temporary store's reference (#194); this step never uses it
const NOW = Date.UTC(2026, 11, 6, 12);
const EMAIL = ['donor', 'example.org'].join('@');
const FUNDS = JSON.parse(readFileSync('content/funds.json', 'utf8')).funds;
const line = (i, amountPence) => ({ slug: FUNDS[i].slug, name: FUNDS[i].name, code: FUNDS[i].code, amountPence, ...NO_RATE });
/** A synthetic daily-rate line: the fund's own rate isn't used. */
const daily = (dailyRatePence, days) => ({ ...line(0, dailyRatePence * days), dailyRatePence, days });
const GA_SECRET = 'test-giftaid-secret';
const ENV = { ...LEDGER_ENV, GIFTAID_SHEETS_WEBHOOK_URL: GIFTAID_URL, GIFTAID_SHEETS_WEBHOOK_SECRET: GA_SECRET };
const GA_HEADERS = ['Date', 'Amount (£)', 'Fund', 'Channel', 'Donor email', 'Surname', 'Postcode', 'Gift Aid', 'Matched declaration', 'Notes', 'Claimed in'];
const FEED_HEADERS = ['Online record key', 'Online donation reference', 'Online lines', 'Online checkout declaration'];

const DONOR = {
  title: 'Mx',
  firstName: 'Token-Alpha',
  surname: 'Token-Bravo',
  email: EMAIL,
  phone: '00000 000000',
  houseNameOrNumber: 'Token-Charlie',
  street: 'Token-Delta',
  town: 'Token-Echo',
  postcode: FORM_POSTCODE,
  country: 'United Kingdom',
  emailUpdates: true,
  noPost: false,
};
const ADDRESS_VALUES = [DONOR.houseNameOrNumber, DONOR.street, DONOR.town, DONOR.postcode, DONOR.country];

let seq = 0;
const workRef = () => `DW-${(++seq).toString(16).padStart(16, '0')}`;
const synth = (kind, n) => `SYNTH0${kind}${String(n).padStart(4, '0')}`;

/** A work item whose capture the server verified, for `amountPence`. */
function capturedItem(amountPence, captureId = synth('CAPTURE', seq + 1)) {
  let item = newWorkItem({ workRef: workRef(), amountPence, payloadRef: PAYLOAD_REF, now: NOW });
  item = applyEvent(item, { type: 'order-created', orderId: synth('ORDER', seq) }, NOW);
  item = applyEvent(item, { type: 'capture-requested' }, NOW);
  return applyEvent(item, { type: 'capture-verified', captureId, amountPence, currency: 'GBP' }, NOW);
}

/** A work item whose payment failed ('payment-failed') or whose checkout was cancelled ('payment-cancelled'). */
function unsuccessfulItem(type, amountPence = 1500) {
  let item = newWorkItem({ workRef: workRef(), amountPence, payloadRef: PAYLOAD_REF, now: NOW });
  item = applyEvent(item, { type: 'order-created', orderId: synth('ORDER', seq) }, NOW);
  return applyEvent(item, { type }, NOW);
}

function details(lines, contributionPence = 0, giftAid = { claimed: false, reference: null }, donor = DONOR) {
  return { donor, paymentDate: NOW, lines, contributionPence, giftAid };
}

/** Both sandboxed scripts behind one fake fetch, the recorder, and the ledger in the donations Sheet. */
function setup({ declarations = [], gaDonations = null, detailsFor, gaSecret = GA_SECRET, ...opts } = {}) {
  const script = loadDonationsScript({ clock: { now: NOW }, ...opts });
  const ga = loadGiftAidScript({ secret: GA_SECRET, now: NOW, rows: declarations, donations: gaDonations });
  const fetch = (url, init) => (url === GIFTAID_URL ? ga.fetch(url, init) : script.fetch(url, init));
  const s = donationRecorder({ ...ENV, GIFTAID_SHEETS_WEBHOOK_SECRET: gaSecret }, fetch, { now: () => script.clock.now, details: detailsFor });
  assert.equal(s.status, 'on');
  script.context.setup();
  const { ledger } = appsScriptLedger(LEDGER_ENV, script.fetch, { now: () => script.clock.now });
  const rows = () => script.sheets.Donations.data.slice(1);
  const col = (name) => script.sheets.Donations.data[0].indexOf(name);
  const gaRows = () => (ga.sheets.Donations ? ga.sheets.Donations.data.slice(1) : []);
  const gaCol = (name) => ga.sheets.Donations.data[0].indexOf(name);
  return { script, ga, fetch, recorder: s.recorder, ledger, rows, col, gaRows, gaCol };
}

/** Stores the work item in the ledger, as checkout does before any payment. */
async function stored(t, item) {
  await t.ledger.create(item);
  return item;
}

describe('donation recording: a verified capture (#162)', () => {
  it('records one row with the Treasurer reconciliation fields; the PayPal fee and net amount are not invented', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(2550));
    assert.deepEqual(await t.recorder.record(item, details([line(0, 2500)], 50)), { status: 'done', ref: item.workRef });
    const [row] = t.rows();
    assert.equal(t.rows().length, 1);
    const at = (name) => row[t.col(name)];
    assert.equal(at('Donation reference'), item.workRef);
    assert.equal(at('PayPal transaction ID'), item.payment.captureId);
    assert.equal(at('PayPal order ID'), item.payment.orderId);
    assert.equal(at('Payment status'), 'Completed');
    assert.equal(at('Payment date').getTime(), NOW);
    assert.deepEqual([at('First name'), at('Surname'), at('Email'), at('Phone')], ['Token-Alpha', 'Token-Bravo', EMAIL, '00000 000000']);
    assert.deepEqual([at('House name or number'), at('Street'), at('Town or city'), at('Postcode'), at('Country')], ADDRESS_VALUES);
    assert.deepEqual([at('Fund'), at('Fund slug'), at('Fund code')], [FUNDS[0].name, FUNDS[0].slug, FUNDS[0].code]);
    assert.equal(at('Amount (£)'), 25);
    assert.equal(at('Currency'), 'GBP');
    assert.equal(at('Donor fee contribution (£)'), 0.5, "the donor's 2% contribution, kept apart from PayPal's charge");
    assert.equal(at('Donation total (£)'), 25.5);
    assert.equal(at('PayPal fee (£)'), '', 'the actual PayPal fee is reconciled separately');
    assert.equal(at('Net amount received (£)'), '[pending reconciliation]');
    assert.deepEqual([at('Gift Aid'), at('Gift Aid declaration')], ['No', '']);
    assert.equal(at('Channel'), 'PayPal (website)');
    assert.deepEqual([at('Provenance'), at('Verification')], ['Website checkout', 'Verified with PayPal']); // T-108
    assert.deepEqual([at('Email updates'), at('No post')], ['Yes', 'No']);
  });

  it('records one row per fund line; donation-level amounts appear on line 1 only', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(6100));
    const lines = [line(0, 1000), line(1, 2000), line(2, 3000)];
    assert.equal((await t.recorder.record(item, details(lines, 100))).status, 'done');
    assert.equal(t.rows().length, 3);
    assert.deepEqual(t.rows().map((r) => [r[t.col('Line')], r[t.col('Lines')], r[t.col('Fund slug')], r[t.col('Amount (£)')]]), [
      [1, 3, FUNDS[0].slug, 10],
      [2, 3, FUNDS[1].slug, 20],
      [3, 3, FUNDS[2].slug, 30],
    ]);
    assert.deepEqual(t.rows().map((r) => r[t.col('Donor fee contribution (£)')]), [1, '', '']);
    assert.deepEqual(t.rows().map((r) => r[t.col('Donation total (£)')]), [61, '', '']);
    assert.deepEqual(new Set(t.rows().map((r) => r[t.col('Record key')])).size, 3);
  });

  it('records the daily rate and days of a daily-rate line, and leaves both blank for any other fund (T-111, #180)', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(1950));
    assert.equal((await t.recorder.record(item, details([daily(650, 1), line(1, 1300)]))).status, 'done');
    assert.deepEqual(t.rows().map((r) => [r[t.col('Amount (£)')], r[t.col('Daily rate (£)')], r[t.col('Days')]]), [[6.5, 6.5, 1], [13, '', '']]);
    assert.deepEqual(t.script.sheets.Donations.data[0].slice(-5), ['Notes', 'Daily rate (£)', 'Days', 'Provenance', 'Verification'], 'added after the existing columns');
    assert.ok(!t.gaRows().flat().some((v) => String(v).includes('Daily')), 'the Gift Aid Sheet feed is unchanged');
  });

  it('a repeat with another rate and number of days, or impossible ones, writes nothing (T-111, #180)', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(2800));
    await t.recorder.record(item, details([daily(700, 4)]));
    const before = JSON.stringify(t.rows());
    for (const other of [daily(1400, 2), line(0, 2800)]) assert.deepEqual(await t.recorder.record(item, details([other])), { status: 'failed', failure: 'rejected' });
    assert.deepEqual(await t.recorder.record(item, details([daily(700, 4)])), { status: 'done', ref: item.workRef });
    const fresh = await stored(t, capturedItem(2800));
    for (const bad of [{ dailyRatePence: 700, days: 5 }, { dailyRatePence: 700, days: null }, { dailyRatePence: null, days: 4 }, { dailyRatePence: 5600, days: 0.5 }, { dailyRatePence: '700', days: 4 }, { dailyRatePence: 700 }])
      assert.notEqual((await t.recorder.record(fresh, details([{ ...line(0, 2800), ...bad }]))).status, 'done', JSON.stringify(bad));
    const long = await stored(t, capturedItem(3670));
    assert.notEqual((await t.recorder.record(long, details([daily(10, 367)]))).status, 'done');
    assert.equal(JSON.stringify(t.rows()), before);
  });

  it('records the Gift Aid association (flag and reference); a second donation may use a declaration only when it is the same donor’s (T-110)', async () => {
    const t = setup();
    const ga = { claimed: true, reference: 'GA-0000abcd' };
    const a = await stored(t, capturedItem(1000));
    assert.equal((await t.recorder.record(a, details([line(0, 1000)], 0, ga))).status, 'done');
    assert.deepEqual([t.rows()[0][t.col('Gift Aid')], t.rows()[0][t.col('Gift Aid declaration')]], ['Yes', 'GA-0000abcd']);
    const b = await stored(t, capturedItem(1000));
    const other = { ...DONOR, email: ['other', 'example.org'].join('@'), surname: 'Token-Foxtrot' };
    assert.deepEqual(await t.recorder.record(b, details([line(0, 1000)], 0, ga, other)), { status: 'failed', failure: 'rejected' });
    assert.deepEqual([t.rows().length, t.gaRows().length], [1, 1]);
    // The Gift Aid Sheet checks it too, whatever the donations Sheet allowed.
    const feed = { op: 'donation.append', workRef: b.workRef, captureId: b.payment.captureId, paymentDate: NOW, lines: [{ fund: FUNDS[0].name, amountPence: 1000 }], donor: { email: other.email, surname: other.surname, postcode: other.postcode }, giftAid: ga };
    assert.deepEqual(t.ga.post(signedBody(feed, { secret: GA_SECRET, ts: NOW, id: 'GD-00000000000000a1' })), { ok: true, result: { ok: false, reason: 'conflict' } });
    // The same person: the same surname and postcode with another email, or the same email in capitals.
    assert.equal((await t.recorder.record(b, details([line(0, 1000)], 0, ga, { ...DONOR, email: other.email }))).status, 'done');
    const t2 = setup();
    for (const over of [{}, { email: EMAIL.toUpperCase(), surname: other.surname }]) {
      assert.equal((await t2.recorder.record(await stored(t2, capturedItem(1000)), details([line(0, 1000)], 0, ga, { ...DONOR, ...over }))).status, 'done');
    }
    const c = await stored(t, capturedItem(1000));
    assert.equal((await t.recorder.record(c, details([line(0, 1000)], 0, { claimed: true, reference: null }))).status, 'done', 'Gift Aid ticked, reference not yet known');
    assert.deepEqual([t.rows()[2][t.col('Gift Aid')], t.rows()[2][t.col('Gift Aid declaration')]], ['Yes', '']);
    assert.deepEqual([t.rows().length, t.gaRows().length], [3, 3]);
  });

  it('an exact duplicate request or webhook replay appends nothing', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(3000));
    const d = details([line(0, 1000), line(1, 2000)]);
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.deepEqual(await t.recorder.record(item, d), { status: 'done', ref: item.workRef });
    assert.deepEqual(await t.recorder.record(item, d), { status: 'done', ref: item.workRef });
    assert.equal(t.rows().length, 2);
    assert.equal(t.gaRows().length, 2);
  });

  it('a timeout after the append is looked up before any retry, and the retry appends nothing', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(3000));
    const d = details([line(0, 1000), line(1, 2000)]);
    t.script.transport.after = () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    };
    assert.deepEqual(await t.recorder.record(item, d), { status: 'uncertain' });
    t.script.transport.after = null;
    assert.equal(t.rows().length, 2, 'the script did write');
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'not-done' }, 'the Gift Aid feed has not run yet');
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'done', ref: item.workRef });
    assert.equal(t.rows().length, 2, 'no duplicate rows');
  });

  it('a partial Sheet failure is uncertain; lookup reports it not done and a safe replay adds only the missing lines', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(6000));
    const d = details([line(0, 1000), line(1, 2000), line(2, 3000)]);
    t.script.sheets.Donations.failAppendAfter = 1; // the second append fails
    assert.deepEqual(await t.recorder.record(item, d), { status: 'uncertain' });
    delete t.script.sheets.Donations.failAppendAfter;
    assert.equal(t.rows().length, 1);
    assert.deepEqual(t.script.post(signedBody({ op: 'donation.lookup', workRef: item.workRef, outcome: 'completed', captureId: item.payment.captureId }, { ts: NOW })).result, {
      state: 'partial',
      recorded: 1,
      lines: 3,
    });
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'not-done' });
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.deepEqual(t.rows().map((r) => r[t.col('Line')]), [1, 2, 3]);
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'done', ref: item.workRef });
  });

  it('lookup before anything is written says not done', async () => {
    const t = setup();
    assert.deepEqual(await t.recorder.lookupRecord(capturedItem(100)), { status: 'not-done' });
  });
});

describe('donation recording: a repeat must match every immutable field (#173 finding 3)', () => {
  /** A recorded two-line donation, and a way to repeat it with something changed. */
  async function recorded() {
    const t = setup();
    const item = await stored(t, capturedItem(3100));
    const d = details([line(0, 1000), line(1, 2000)], 100, { claimed: true, reference: 'GA-0000beef' });
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    const before = JSON.stringify(t.rows());
    const unchanged = () => assert.equal(JSON.stringify(t.rows()), before, 'nothing appended or overwritten');
    return { t, item, d, unchanged };
  }
  const CONFLICT = { status: 'failed', failure: 'rejected' };

  it('the same capture with an altered amount split is a conflict', async () => {
    const { t, item, d, unchanged } = await recorded();
    assert.deepEqual(await t.recorder.record(item, { ...d, lines: [line(0, 1100), line(1, 2000)], contributionPence: 0 }), CONFLICT);
    assert.deepEqual(await t.recorder.record(item, { ...d, lines: [line(0, 900), line(1, 2000)], contributionPence: 200 }), CONFLICT);
    unchanged();
  });

  it('the same capture with an altered fund is a conflict', async () => {
    const { t, item, d, unchanged } = await recorded();
    assert.deepEqual(await t.recorder.record(item, { ...d, lines: [line(2, 1000), line(1, 2000)] }), CONFLICT);
    assert.deepEqual(await t.recorder.record(item, { ...d, lines: [{ ...line(0, 1000), name: 'Renamed fund' }, line(1, 2000)] }), CONFLICT);
    unchanged();
  });

  it('the same capture with an altered order id is a conflict', async () => {
    const { t, item, d, unchanged } = await recorded();
    const altered = { ...item, payment: { ...item.payment, orderId: synth('ORDER', 9999) } };
    assert.deepEqual(await t.recorder.record(altered, d), CONFLICT);
    unchanged();
  });

  it('the same capture with an altered Gift Aid association is a conflict', async () => {
    const { t, item, d, unchanged } = await recorded();
    assert.deepEqual(await t.recorder.record(item, { ...d, giftAid: { claimed: true, reference: 'GA-0000cafe' } }), CONFLICT);
    assert.deepEqual(await t.recorder.record(item, { ...d, giftAid: { claimed: true, reference: null } }), CONFLICT);
    assert.deepEqual(await t.recorder.record(item, { ...d, giftAid: { claimed: false, reference: null } }), CONFLICT);
    unchanged();
  });

  it('the same capture under another work reference, or another capture for the reference, is a conflict', async () => {
    const { t, item, d, unchanged } = await recorded();
    const other = await stored(t, capturedItem(3100, item.payment.captureId));
    assert.deepEqual(await t.recorder.record(other, { ...d, giftAid: { claimed: false, reference: null } }), CONFLICT);
    assert.deepEqual(await t.recorder.lookupRecord(other), CONFLICT);
    const second = { ...item, payment: { ...item.payment, captureId: synth('CAPTURE', 9999) } };
    assert.deepEqual(await t.recorder.record(second, d), CONFLICT);
    unchanged();
  });

  it('a different number of lines is a conflict (unexpected additional or fewer lines)', async () => {
    const { t, item, d, unchanged } = await recorded();
    assert.deepEqual(await t.recorder.record(item, { ...d, lines: [line(0, 1000), line(1, 1000), line(2, 1000)] }), CONFLICT);
    assert.deepEqual(await t.recorder.record(item, { ...d, lines: [line(0, 3000)] }), CONFLICT);
    unchanged();
  });

  it('the donations script itself refuses every altered immutable field with the fixed conflict code', async () => {
    const { t, item, d, unchanged } = await recorded();
    const base = {
      op: 'donation.record', workRef: item.workRef, outcome: 'completed', captureId: item.payment.captureId,
      orderId: item.payment.orderId, paymentDate: NOW, amountPence: 3100, contributionPence: 100, lines: d.lines, giftAid: d.giftAid, donor: DONOR,
    };
    assert.deepEqual(t.script.post(signedBody(base, { ts: NOW })).result, { ok: true, recorded: 2, appended: 0 }, 'exact repeat');
    const altered = [
      { ...base, orderId: synth('ORDER', 9999) },
      { ...base, orderId: null },
      { ...base, lines: [line(0, 1100), line(1, 2000)], contributionPence: 0 },
      { ...base, lines: [line(2, 1000), line(1, 2000)] },
      { ...base, lines: [{ ...line(0, 1000), name: 'Renamed fund' }, line(1, 2000)] },
      { ...base, lines: [{ ...line(0, 1000), code: 'X1' }, line(1, 2000)] },
      { ...base, giftAid: { claimed: true, reference: null } },
      { ...base, giftAid: { claimed: false, reference: null } },
      { ...base, giftAid: { claimed: true, reference: 'GA-0000cafe' } },
      { ...base, amountPence: 3200, contributionPence: 200 },
    ];
    for (const r of altered) assert.deepEqual(t.script.post(signedBody(r, { ts: NOW })), { ok: true, result: { ok: false, reason: 'conflict' } });
    unchanged();
  });

  it('a duplicate record key is never reported as recorded, and blocks any further write', async () => {
    const { t, item, d } = await recorded();
    t.script.sheets.Donations.data.push([...t.script.sheets.Donations.data[1]]);
    assert.deepEqual(await t.recorder.lookupRecord(item), CONFLICT);
    assert.deepEqual(await t.recorder.record(item, d), CONFLICT);
    assert.equal(t.rows().length, 3);
  });

  it('an unexpected additional line, or rows that disagree on the line count, are never reported as recorded', async () => {
    const { t, item, d } = await recorded();
    const data = t.script.sheets.Donations.data;
    const keyCol = t.col('Record key');
    const extra = [...data[2]];
    extra[t.col('Line')] = 3;
    extra[keyCol] = `${item.payment.captureId}#3`;
    data.push(extra);
    assert.deepEqual(await t.recorder.lookupRecord(item), CONFLICT, 'more rows than expected is not success');
    data.pop();
    data[2][t.col('Lines')] = 3;
    assert.deepEqual(await t.recorder.lookupRecord(item), CONFLICT, 'inconsistent line counts');
    assert.deepEqual(await t.recorder.record(item, d), CONFLICT);
  });

  it('a missing expected line is reported not done, and the repeat adds only that line', async () => {
    const { t, item, d } = await recorded();
    t.script.sheets.Donations.data.splice(2, 1); // simulate a lost second line (tests only: the script never deletes)
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'not-done' });
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.deepEqual(t.rows().map((r) => r[t.col('Line')]), [1, 2]);
  });
});

describe('donation recording: only a server-verified capture (#162)', () => {
  it('refuses, without any call, a work item whose payment is not captured (never a client claim)', async () => {
    const t = setup();
    let item = newWorkItem({ workRef: workRef(), amountPence: 1000, payloadRef: PAYLOAD_REF, now: NOW });
    const calls = t.script.transport.calls;
    for (const event of [null, { type: 'order-created', orderId: synth('ORDER', 1) }, { type: 'capture-requested' }, { type: 'capture-unknown' }]) {
      if (event) item = applyEvent(item, event, NOW);
      assert.deepEqual(await t.recorder.record(item, details([line(0, 1000)])), { status: 'failed', failure: 'rejected' });
    }
    assert.equal(t.script.transport.calls, calls);
    assert.equal(t.ga.transport.calls, 0);
  });

  it('refuses lines that do not add up to the amount charged, and the script refuses them too', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(1000));
    assert.deepEqual(await t.recorder.record(item, details([line(0, 900)])), { status: 'failed', failure: 'rejected' });
    assert.deepEqual(await t.recorder.record(item, details([])), { status: 'failed', failure: 'rejected' });
    const record = { op: 'donation.record', workRef: item.workRef, outcome: 'completed', captureId: synth('CAPTURE', 7777), orderId: null, paymentDate: NOW, amountPence: 1000, contributionPence: 0, lines: [line(0, 900)], giftAid: { claimed: false, reference: null }, donor: DONOR };
    assert.deepEqual(t.script.post(signedBody(record, { ts: NOW })), { ok: false, error: 'bad-request' });
    const badSlug = { ...record, lines: [{ ...line(0, 1000), slug: '=cmd' }] };
    assert.deepEqual(t.script.post(signedBody(badSlug, { ts: NOW })), { ok: false, error: 'bad-request' });
    const badGa = { ...record, lines: [line(0, 1000)], giftAid: { claimed: false, reference: 'GA-0000abcd' } };
    assert.deepEqual(t.script.post(signedBody(badGa, { ts: NOW })), { ok: false, error: 'bad-request' });
    assert.equal(t.script.sheets.Donations.data.length, 1);
  });
});

describe('donation recording: signed requests (#162, #173)', () => {
  it('a wrong secret or a stale clock is refused, with nothing written', async () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    script.context.setup();
    const wrong = donationRecorder({ ...ENV, DONATION_LEDGER_SECRET: 'not-the-secret' }, script.fetch, { now: () => NOW }).recorder;
    const item = capturedItem(1000);
    assert.deepEqual(await wrong.record(item, details([line(0, 1000)])), { status: 'failed', failure: 'misconfigured' });
    const stale = donationRecorder(ENV, script.fetch, { now: () => NOW - 6 * 60 * 1000 }).recorder;
    assert.deepEqual(await stale.record(item, details([line(0, 1000)])), { status: 'failed', failure: 'misconfigured' });
    assert.deepEqual(await stale.lookupRecord(item), { status: 'failed', failure: 'misconfigured' });
    assert.equal(script.sheets.Donations.data.length, 1);
  });

  it('is off unless both the donations Sheet and the Gift Aid Sheet are configured, so callers fail closed', () => {
    const noCall = async () => assert.fail('no call');
    assert.deepEqual(donationRecorder({}, noCall), { status: 'off' });
    assert.deepEqual(donationRecorder(LEDGER_ENV, noCall), { status: 'off' }, 'online donations and Gift Aid launch together');
    assert.deepEqual(donationRecorder({ GIFTAID_SHEETS_WEBHOOK_URL: GIFTAID_URL, GIFTAID_SHEETS_WEBHOOK_SECRET: GA_SECRET }, noCall), { status: 'off' });
    assert.deepEqual(donationRecorder({ ...ENV, GIFTAID_SHEETS_WEBHOOK_URL: 'https://example.org/exec' }, noCall), { status: 'off' });
  });

  it('answers record and lookup with counts only: no personal data in any response', async () => {
    const t = setup();
    const texts = [];
    t.script.transport.after = (text) => texts.push(text);
    const item = await stored(t, capturedItem(1000));
    await t.recorder.record(item, details([line(0, 1000)]));
    await t.recorder.lookupRecord(item);
    for (const text of [...texts, ...t.ga.transport.texts]) for (const v of [EMAIL, DONOR.surname, DONOR.postcode, DONOR.street]) assert.ok(!text.includes(v));
    assert.ok(t.ga.transport.texts.length >= 2);
  });
});

describe('donation recording: formula injection (#162)', () => {
  it('stores every personal and fund text cell so it cannot run as a formula', async () => {
    const t = setup();
    const hostile = { ...DONOR, title: '@x', firstName: '=HYPERLINK("x","y")', surname: '-2+3', phone: '+44 7000 000000', town: '=1+1', street: '+Example' };
    const item = await stored(t, capturedItem(1000));
    const fund = { slug: FUNDS[0].slug, name: '=SUM(1,2)', code: null, amountPence: 1000, ...NO_RATE };
    assert.equal((await t.recorder.record(item, details([fund], 0, undefined, hostile))).status, 'done');
    for (const row of [t.rows()[0], t.gaRows()[0]]) for (const cell of row) if (typeof cell === 'string') assert.doesNotMatch(cell, /^[=+\-@\t\r]/, `unsafe cell: ${cell}`);
    assert.ok(t.rows()[0].includes(`'=HYPERLINK("x","y")`));
    assert.ok(t.rows()[0].includes(`'+44 7000 000000`));
    assert.ok(t.gaRows()[0].includes(`'-2+3`));
    assert.equal((await t.recorder.record(item, details([fund], 0, undefined, hostile))).status, 'done', 'a repeat still matches the quoted cells');
    assert.equal(t.rows().length, 1);
    assert.equal(t.gaRows().length, 1);
  });

  it('forces numeric-looking PayPal IDs to text', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(1000, '1E5000000000000'));
    assert.equal((await t.recorder.record(item, details([line(0, 1000)]))).status, 'done');
    assert.equal(t.rows()[0][t.col('PayPal transaction ID')], "'1E5000000000000");
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'done', ref: item.workRef });
    assert.equal((await t.recorder.record(item, details([line(0, 1000)]))).status, 'done');
    assert.equal(t.rows().length, 1, 'the quoted key still matches on a repeat');
  });
});

describe("the donor's details in the signed request (OD-3, #162)", () => {
  /** The requests the donations script received, as records. */
  function requests(t) {
    const seen = [];
    t.script.transport.before = (init) => seen.push(JSON.parse(init.body).record);
    return seen;
  }

  it('a completed donation sends exactly the known fields, whatever else the source holds', async () => {
    const t = setup();
    const seen = requests(t);
    const item = capturedItem(1000);
    const extra = { ...DONOR, dateOfBirth: 'x', basketNote: 'y' };
    assert.equal((await t.recorder.record(item, details([line(0, 1000)], 0, undefined, extra))).status, 'done');
    assert.deepEqual(seen.map((r) => r.op), ['donation.record']);
    assert.deepEqual(seen[0].donor, DONOR);
  });

  it('a failed or abandoned payment never sends the address or preferences, even when the source holds them', async () => {
    for (const type of ['payment-failed', 'payment-cancelled']) {
      const t = setup();
      const seen = requests(t);
      assert.equal((await t.recorder.recordUnsuccessful(unsuccessfulItem(type), details([line(0, 1500)]))).status, 'done');
      assert.deepEqual(seen[0].donor, { title: 'Mx', firstName: 'Token-Alpha', surname: 'Token-Bravo', email: EMAIL, phone: '00000 000000' });
      for (const v of ADDRESS_VALUES) assert.ok(!JSON.stringify(seen).includes(v));
    }
  });

  it('the script refuses unknown, missing, oversized or control-character fields, and writes nothing', async () => {
    const t = setup();
    const item = capturedItem(1000);
    const { noPost, ...missing } = DONOR;
    assert.equal(noPost, false);
    const record = { op: 'donation.record', workRef: item.workRef, outcome: 'completed', captureId: item.payment.captureId, orderId: null, paymentDate: NOW, amountPence: 1000, contributionPence: 0, lines: [line(0, 1000)], giftAid: { claimed: false, reference: null }, donor: DONOR };
    const bad = [null, missing, { ...DONOR, dateOfBirth: 'x' }, { ...DONOR, firstName: '' }, { ...DONOR, email: 'not-an-email' }, { ...DONOR, town: 'a'.repeat(101) }, { ...DONOR, surname: 'Do\nnor' }, { ...DONOR, noPost: 'yes' }];
    for (const donor of bad) assert.deepEqual(t.script.post(signedBody({ ...record, donor }, { ts: NOW })), { ok: false, error: 'bad-request' });
    for (const outcome of ['failed', 'abandoned']) {
      assert.deepEqual(t.script.post(signedBody({ ...record, outcome, captureId: null }, { ts: NOW })), { ok: false, error: 'bad-request' }, 'an address with an unpaid outcome is refused, not trimmed');
    }
    assert.equal(t.rows().length, 0);
    assert.equal(t.script.post(signedBody(record, { ts: NOW })).ok, true);
  });

  it('the script keeps no temporary copy: no Payloads tab, and the old payload operations are refused', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(1000));
    for (const record of [
      { op: 'payload.put', payloadRef: item.payloadRef, workRef: item.workRef, payload: DONOR },
      { op: 'payload.get', payloadRef: item.payloadRef },
      { op: 'payload.remove', payloadRef: item.payloadRef },
    ]) {
      assert.deepEqual(t.script.post(signedBody(record, { ts: NOW })), { ok: false, error: 'bad-request' });
    }
    assert.deepEqual(Object.keys(t.script.sheets).sort(), ['Donations', 'Workflow']);
  });

  it('when the source has nothing or fails, nothing is sent or written', async () => {
    const none = setup({ detailsFor: async () => null });
    assert.deepEqual(await none.recorder.record(capturedItem(1000)), { status: 'failed', failure: 'rejected' });
    const down = setup({
      detailsFor: async () => {
        throw new Error('store unavailable');
      },
    });
    assert.deepEqual(await down.recorder.record(capturedItem(1000)), { status: 'failed', failure: 'unavailable' });
    for (const t of [none, down]) assert.deepEqual([t.script.transport.calls, t.ga.transport.calls, t.rows().length], [0, 0, 0]);
  });
});

describe('failed and abandoned payments (#120, #162 field rules; #165 recordUnsuccessful step)', () => {
  it('records a failed payment with name, email and phone but never the address, and not as a success', async () => {
    const t = setup();
    const item = await stored(t, unsuccessfulItem('payment-failed'));
    assert.deepEqual(await t.recorder.recordUnsuccessful(item, details([line(0, 1000), line(1, 500)])), { status: 'done', ref: item.workRef });
    assert.equal(t.rows().length, 2);
    for (const row of t.rows()) {
      const at = (name) => row[t.col(name)];
      assert.equal(at('Payment status'), 'Failed');
      assert.equal(at('Verification'), 'Not paid');
      assert.deepEqual([at('First name'), at('Surname'), at('Email'), at('Phone')], ['Token-Alpha', 'Token-Bravo', EMAIL, '00000 000000']);
      assert.deepEqual([at('House name or number'), at('Street'), at('Town or city'), at('Postcode'), at('Country')], ['', '', '', '', '']);
      assert.equal(at('PayPal transaction ID'), '');
      assert.equal(at('PayPal fee (£)'), '');
      assert.equal(at('Net amount received (£)'), '');
      assert.deepEqual([at('Email updates'), at('No post')], ['', '']);
    }
    for (const v of ADDRESS_VALUES.slice(0, 4)) assert.ok(!JSON.stringify(t.rows()).includes(v), 'no address anywhere in the rows');
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'done', ref: item.workRef });
    assert.equal((await t.recorder.recordUnsuccessful(item, details([line(0, 1000), line(1, 500)]))).status, 'done');
    assert.equal(t.rows().length, 2, 'idempotent');
    assert.equal(t.ga.transport.calls, 0, 'never fed to the Gift Aid Sheet: no money was received');
  });

  it('records an abandoned (cancelled) checkout as Abandoned, without the address; phone stays optional', async () => {
    const t = setup();
    const item = await stored(t, unsuccessfulItem('payment-cancelled'));
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'not-done' });
    assert.equal((await t.recorder.recordUnsuccessful(item, details([line(0, 1500)], 0, undefined, { ...DONOR, phone: '' }))).status, 'done');
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'done', ref: item.workRef });
    const at = (name) => t.rows()[0][t.col(name)];
    assert.deepEqual([at('Payment status'), at('Verification'), at('Postcode'), at('Phone'), at('Email')], ['Abandoned', 'Not paid', '', '', EMAIL]);
  });

  it('works as the processor step: item only, unbound, details from the injected source, ref is the work reference', async () => {
    const known = new Map();
    const t = setup({ detailsFor: async (item) => known.get(item.workRef) ?? null });
    const { recordUnsuccessful, lookupRecord, record } = t.recorder;
    const item = await stored(t, unsuccessfulItem('payment-cancelled'));
    assert.deepEqual(await recordUnsuccessful(item), { status: 'failed', failure: 'rejected' }, 'no details known: nothing written');
    known.set(item.workRef, details([line(0, 1500)]));
    assert.deepEqual(await lookupRecord(item), { status: 'not-done' });
    const done = await recordUnsuccessful(item);
    assert.deepEqual(done, { status: 'done', ref: item.workRef });
    assert.match(done.ref, /^DW-[0-9a-f]{16}$/);
    assert.deepEqual(await lookupRecord(item), { status: 'done', ref: item.workRef });
    const captured = await stored(t, capturedItem(1000));
    known.set(captured.workRef, details([line(0, 1000)]));
    assert.deepEqual(await record(captured), { status: 'done', ref: captured.workRef });
    assert.equal(t.gaRows().length, 1);
  });

  it('without a details source, an item-only step fails as misconfigured and writes nothing', async () => {
    const t = setup();
    const item = await stored(t, unsuccessfulItem('payment-failed'));
    assert.deepEqual(await t.recorder.recordUnsuccessful(item), { status: 'failed', failure: 'misconfigured' });
    assert.equal(t.rows().length, 0);
  });

  it('recordUnsuccessful refuses a captured payment, and a failed record blocks a later success for the same reference', async () => {
    const t = setup();
    assert.deepEqual(await t.recorder.recordUnsuccessful(capturedItem(1000), details([line(0, 1000)])), { status: 'failed', failure: 'rejected' });
    const item = await stored(t, unsuccessfulItem('payment-failed'));
    assert.equal((await t.recorder.recordUnsuccessful(item, details([line(0, 1500)]))).status, 'done');
    const record = { op: 'donation.record', workRef: item.workRef, outcome: 'completed', captureId: synth('CAPTURE', 8888), orderId: null, paymentDate: NOW, amountPence: 1500, contributionPence: 0, lines: [line(0, 1500)], giftAid: { claimed: false, reference: null }, donor: DONOR };
    assert.deepEqual(t.script.post(signedBody(record, { ts: NOW })), { ok: true, result: { ok: false, reason: 'conflict' } });
  });
});

describe('the Gift Aid Sheet Donations tab feed (#173)', () => {
  /** One donor field changed at a time. The feed writes all three. */
  const ALTERED_DONORS = [{ email: ['another', 'example.org'].join('@') }, { surname: 'Token-Foxtrot' }, { postcode: '' }];
  /** Signs a feed request like the recorder does (GD- request id, the Gift Aid Sheet's secret). */
  const feedBody = (record, { secret = GA_SECRET, ts = NOW, id = 'GD-00000000000000a1' } = {}) => signedBody(record, { secret, ts, id });

  it('appends each completed donation in the existing columns, fund lines only, for matchDonations to match', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(3060));
    const d = details([line(0, 1000), line(1, 2000)], 60, { claimed: true, reference: 'GA-0000d00d' });
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.deepEqual(t.ga.sheets.Donations.data[0], [...GA_HEADERS, ...FEED_HEADERS], 'existing columns first, unmoved; feed columns after');
    assert.equal(t.gaRows().length, 2);
    t.gaRows().forEach((r, i) => {
      const at = (name) => r[t.gaCol(name)];
      assert.equal(at('Date').getTime(), NOW);
      assert.equal(at('Amount (£)'), [10, 20][i], "fund line only: never the donor's fee contribution or a PayPal fee");
      assert.equal(at('Fund'), FUNDS[i].name);
      assert.equal(at('Channel'), 'PayPal (website)');
      assert.deepEqual([at('Donor email'), at('Surname'), at('Postcode')], [EMAIL, 'Token-Bravo', FORM_POSTCODE]);
      assert.equal(at('Gift Aid'), 'Yes');
      assert.equal(at('Matched declaration'), '', 'left for matchDonations, so the last donation date moves as for an offline row');
      assert.equal(at('Claimed in'), '');
      assert.deepEqual([at('Online record key'), at('Online donation reference'), at('Online lines'), at('Online checkout declaration')], [`${item.payment.captureId}#${i + 1}`, item.workRef, 2, 'GA-0000d00d']);
    });
    for (const v of [DONOR.firstName, DONOR.street, DONOR.town, DONOR.phone]) assert.ok(!JSON.stringify(t.gaRows()).includes(v), 'only the fields the tab already has');
    assert.equal(t.gaRows().reduce((s, r) => s + r[1], 0), 30, 'the 0.60 contribution is not a Gift Aid row');
  });

  it('existing Gift Aid flows treat an online row exactly like the same offline row: matching, last donation date, review, export', async () => {
    const decl = [new Date('2025-01-01T00:00:00Z'), 'GA-00000001', 'Mx', 'Token-Alpha', 'Token-Bravo', 'Token-Charlie', 'Token-Delta', 'Token-Echo', FORM_POSTCODE, EMAIL, 'v', '', 'Active', ''];
    const t = setup({ declarations: [[...decl]] });
    const item = await stored(t, capturedItem(2500));
    assert.equal((await t.recorder.record(item, details([line(0, 2500)], 0, { claimed: true, reference: null }))).status, 'done');
    const offline = loadGiftAidScript({ secret: GA_SECRET, now: NOW, rows: [[...decl]], donations: [[new Date(NOW), 25, FUNDS[0].name, 'PayPal (website)', EMAIL, 'Token-Bravo', FORM_POSTCODE, 'Yes', '', '']] });
    const online = t.ga;
    for (const gs of [online, offline]) {
      assert.deepEqual({ ...gs.context.matchDonations() }, { matched: 1, unmatched: 0 });
      assert.equal(gs.sheets.Donations.data[1][8], 'GA-00000001');
      assert.equal(gs.sheetRows[1][11].getTime(), NOW, 'last donation date moved forward');
      assert.equal(gs.context.flagForReview(), 0);
    }
    const a = online.context.exportGiftAidClaim();
    const b = offline.context.exportGiftAidClaim();
    assert.deepEqual({ ...a }, { ...b });
    assert.equal(a.rows, 1);
    assert.deepEqual(online.sheets[a.tab].data, offline.sheets[b.tab].data, 'the same HMRC schedule rows');
    assert.equal(online.sheets.Donations.data[1][10], a.tab, 'marked claimed');
    assert.equal(online.context.exportGiftAidClaim().rows, 0, 'never claimed twice');
    assert.equal((await t.recorder.record(item, details([line(0, 2500)], 0, { claimed: true, reference: null }))).status, 'done', 'a repeat after matching and claiming is still recognised');
    assert.equal(online.sheets.Donations.data.length, 2);
  });

  it('a duplicate appends nothing; a partial failure is uncertain and the repeat adds only the missing line', async () => {
    const t = setup({ gaDonations: [] }); // an existing tab from before the feed (no "Claimed in" yet)
    const item = await stored(t, capturedItem(3000));
    const d = details([line(0, 1000), line(1, 2000)]);
    t.ga.sheets.Donations.failAppendAfter = 1;
    assert.deepEqual(await t.recorder.record(item, d), { status: 'uncertain' });
    delete t.ga.sheets.Donations.failAppendAfter;
    assert.equal(t.gaRows().length, 1);
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'not-done' });
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.equal((await t.recorder.record(item, d)).status, 'done');
    assert.deepEqual(t.gaRows().map((r) => r[t.gaCol('Online record key')]), [`${item.payment.captureId}#1`, `${item.payment.captureId}#2`]);
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'done', ref: item.workRef });
  });

  it('an altered retry is a conflict and writes nothing; duplicate keys and extra lines are never reported as complete', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(3000));
    assert.equal((await t.recorder.record(item, details([line(0, 1000), line(1, 2000)]))).status, 'done');
    const base = {
      op: 'donation.append', workRef: item.workRef, captureId: item.payment.captureId, paymentDate: NOW,
      lines: [{ fund: FUNDS[0].name, amountPence: 1000 }, { fund: FUNDS[1].name, amountPence: 2000 }],
      donor: { email: EMAIL, surname: 'Token-Bravo', postcode: FORM_POSTCODE }, giftAid: { claimed: false, reference: null },
    };
    const before = JSON.stringify(t.gaRows());
    assert.deepEqual(t.ga.post(feedBody(base)), { ok: true, result: { ok: true, recorded: 2, appended: 0 } }, 'exact repeat');
    const altered = [
      { ...base, lines: [{ fund: FUNDS[0].name, amountPence: 1500 }, { fund: FUNDS[1].name, amountPence: 1500 }] },
      { ...base, lines: [{ fund: FUNDS[2].name, amountPence: 1000 }, { fund: FUNDS[1].name, amountPence: 2000 }] },
      { ...base, lines: [{ fund: FUNDS[0].name, amountPence: 3000 }] },
      { ...base, paymentDate: NOW - 1000 },
      { ...base, giftAid: { claimed: true, reference: 'GA-0000f00d' } },
      { ...base, workRef: 'DW-00000000000fffff' },
      ...ALTERED_DONORS.map((over) => ({ ...base, donor: { ...base.donor, ...over } })),
    ];
    for (const r of altered) assert.deepEqual(t.ga.post(feedBody(r)), { ok: true, result: { ok: false, reason: 'conflict' } });
    assert.equal(JSON.stringify(t.gaRows()), before, 'nothing appended or overwritten');
    const lookup = { op: 'donation.lookup', workRef: item.workRef, captureId: item.payment.captureId };
    t.ga.sheets.Donations.data.push([...t.ga.sheets.Donations.data[2]]);
    assert.equal(t.ga.post(feedBody(lookup)).result.state, 'conflict', 'a duplicate record key');
    assert.deepEqual(await t.recorder.lookupRecord(item), { status: 'failed', failure: 'rejected' });
    t.ga.sheets.Donations.data.pop();
    const extra = [...t.ga.sheets.Donations.data[2]];
    extra[t.gaCol('Online record key')] = `${item.payment.captureId}#3`;
    t.ga.sheets.Donations.data.push(extra);
    assert.equal(t.ga.post(feedBody(lookup)).result.state, 'conflict', 'an extra line beyond the line count');
  });

  it('after a partial failure, a repeat with another donor adds no line; the exact repeat then completes it', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(3000));
    const base = {
      op: 'donation.append', workRef: item.workRef, captureId: item.payment.captureId, paymentDate: NOW,
      lines: [{ fund: FUNDS[0].name, amountPence: 1000 }, { fund: FUNDS[1].name, amountPence: 2000 }],
      donor: { email: EMAIL, surname: '=1+1', postcode: FORM_POSTCODE }, giftAid: { claimed: true, reference: null },
    };
    assert.equal(t.ga.post(feedBody(base)).result.appended, 2);
    t.ga.sheets.Donations.data.pop(); // only line 1 was written
    const before = JSON.stringify(t.gaRows());
    for (const over of ALTERED_DONORS) {
      assert.deepEqual(t.ga.post(feedBody({ ...base, donor: { ...base.donor, ...over } })), { ok: true, result: { ok: false, reason: 'conflict' } }, Object.keys(over)[0]);
    }
    assert.equal(JSON.stringify(t.gaRows()), before, 'nothing appended or overwritten');
    assert.deepEqual(t.ga.post(feedBody(base)), { ok: true, result: { ok: true, recorded: 2, appended: 1 } }, 'text protected against formulas still matches itself');
  });

  it('refuses bad signatures, stale or malformed requests and a busy lock, writing nothing; declarations are unaffected', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(1000));
    const append = {
      op: 'donation.append', workRef: item.workRef, captureId: item.payment.captureId, paymentDate: NOW,
      lines: [{ fund: FUNDS[0].name, amountPence: 1000 }], donor: { email: EMAIL, surname: 'Token-Bravo', postcode: FORM_POSTCODE }, giftAid: { claimed: false, reference: null },
    };
    const refused = [
      [feedBody(append, { secret: 'not-the-secret' }), 'bad-signature'],
      [{ ...feedBody(append), sig: 'x' }, 'bad-signature'],
      [feedBody(append, { ts: NOW - 6 * 60 * 1000 }), 'stale'],
      [feedBody({ ...append, captureId: 'C-1' }), 'bad-request'],
      [feedBody({ ...append, workRef: 'DW-1' }), 'bad-request'],
      [feedBody({ ...append, extra: 1 }), 'bad-request'],
      [feedBody({ ...append, donor: { ...append.donor, phone: '00000 000000' } }), 'bad-request'],
      [feedBody({ ...append, donor: { ...append.donor, email: 'x' } }), 'bad-request'],
      [feedBody({ ...append, lines: [{ fund: '', amountPence: 1000 }] }), 'bad-request'],
      [feedBody({ ...append, lines: [] }), 'bad-request'],
      [feedBody({ ...append, giftAid: { claimed: false, reference: 'GA-0000abcd' } }), 'bad-request'],
      [feedBody({ ...append, op: 'donation.delete' }), 'bad-request'],
      [feedBody(append, { id: 'GD-1' }), 'bad-request'],
    ];
    for (const [body, error] of refused) assert.deepEqual(t.ga.post(body), { ok: false, error }, error);
    const busy = loadGiftAidScript({ secret: GA_SECRET, now: NOW, lock: { available: false } });
    assert.deepEqual(busy.post(feedBody(append)), { ok: false, error: 'busy' });
    assert.equal(t.gaRows().length, 0, 'nothing written');
    assert.equal(busy.sheets.Donations, undefined);
    assert.equal(t.ga.sheetRows.length, 1, 'no declaration rows added by any of these');

    const wrong = setup({ gaSecret: 'not-the-secret' });
    const w = await stored(wrong, capturedItem(1000));
    assert.deepEqual(await wrong.recorder.record(w, details([line(0, 1000)])), { status: 'failed', failure: 'misconfigured' });
    assert.equal(wrong.gaRows().length, 0);
    assert.deepEqual(await wrong.recorder.lookupRecord(w), { status: 'failed', failure: 'misconfigured' }, 'not reported as recorded');
  });

  it('refuses to write when a feed column is already used for something else', async () => {
    const t = setup({ gaDonations: [] });
    t.ga.sheets.Donations.data[0][11] = 'Treasurer notes';
    const item = await stored(t, capturedItem(1000));
    assert.deepEqual(await t.recorder.record(item, details([line(0, 1000)])), { status: 'failed', failure: 'rejected' });
    assert.equal(t.gaRows().length, 0);
    assert.equal(t.ga.sheets.Donations.data[0][11], 'Treasurer notes', 'the column is not taken over');
  });
});

describe('the ledger and the recording share one script and never delete rows (#160, #162)', () => {
  it('runs a work item through the ledger and records it in the same Sheet', async () => {
    const t = setup();
    const item = await stored(t, capturedItem(1000));
    assert.equal((await t.recorder.record(item, details([line(0, 1000)]))).status, 'done');
    assert.deepEqual(Object.keys(t.script.sheets).sort(), ['Donations', 'Workflow']);
    assert.ok(!t.script.sheets.Workflow.data.flat().some((c) => typeof c === 'string' && c.includes(EMAIL)), 'no personal data in the Workflow tab');
    assert.throws(() => t.script.sheets.Donations.deleteRow(2), /never delete/);
    assert.throws(() => t.ga.sheets.Donations.deleteRow(2), /never delete/);
  });
});
