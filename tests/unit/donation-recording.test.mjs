// T-088 (#162, T-053): duplicate-safe donation recording and the temporary donor payload, end to end through the
// Cloudflare-side recorder (lib/donation/recording.ts) and the sandboxed Apps Script (integrations/google-sheet/
// Donations.gs). Synthetic data only: emails are assembled at runtime and the postcode comes from privacy-samples.
// The fake Sheet throws if the script ever deletes a row.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { DonationScriptError, appsScriptLedger } from '../../lib/donation/appsScriptLedger.ts';
import { donationRecorder, newPayloadRef } from '../../lib/donation/recording.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { LEDGER_ENV, loadDonationsScript, signedBody } from '../helpers/donations-apps-script.mjs';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

const NOW = Date.UTC(2026, 11, 6, 12);
const EMAIL = ['donor', 'example.org'].join('@');
const FUNDS = JSON.parse(readFileSync('content/funds.json', 'utf8')).funds;
const line = (i, amountPence) => ({ slug: FUNDS[i].slug, name: FUNDS[i].name, code: FUNDS[i].code, amountPence });

const DONOR = {
  title: 'Mx',
  firstName: 'Test',
  surname: 'Donor',
  email: EMAIL,
  phone: '07000 000000',
  houseNameOrNumber: 'Example House',
  street: 'Example Way',
  town: 'Example Town',
  postcode: SAMPLE_POSTCODE,
  country: 'United Kingdom',
  emailUpdates: true,
  noPost: false,
};
const ADDRESS_VALUES = [DONOR.houseNameOrNumber, DONOR.street, DONOR.town, DONOR.postcode, DONOR.country];

let seq = 0;
const workRef = () => `DW-${(++seq).toString(16).padStart(16, '0')}`;

/** A work item whose capture the server verified, for `amountPence`. */
function capturedItem(amountPence, captureId = `CAP-${seq + 1}`) {
  let item = newWorkItem({ workRef: workRef(), amountPence, payloadRef: newPayloadRef(), now: NOW });
  item = applyEvent(item, { type: 'order-created', orderId: `ORDER-${seq}` }, NOW);
  item = applyEvent(item, { type: 'capture-requested' }, NOW);
  return applyEvent(item, { type: 'capture-verified', captureId, amountPence, currency: 'GBP' }, NOW);
}

function details(lines, contributionPence = 0, giftAid = { claimed: false, reference: null }) {
  return { paymentDate: NOW, lines, contributionPence, giftAid };
}

function setup(opts = {}) {
  const script = loadDonationsScript({ clock: { now: NOW }, ...opts });
  const s = donationRecorder(LEDGER_ENV, script.fetch, { now: () => script.clock.now });
  assert.equal(s.status, 'on');
  script.context.setup();
  const rows = () => script.sheets.Donations.data.slice(1);
  const col = (name) => script.sheets.Donations.data[0].indexOf(name);
  return { script, recorder: s.recorder, rows, col };
}

async function withPayload(recorder, item, donor = DONOR) {
  assert.deepEqual(await recorder.putPayload(item, donor), { ok: true });
  return item;
}

describe('donation recording: a verified capture (#162)', () => {
  it('records one row with the Treasurer reconciliation fields; the PayPal fee and net amount are not invented', async () => {
    const { recorder, rows, col } = setup();
    const item = await withPayload(recorder, capturedItem(2550));
    assert.deepEqual(await recorder.record(item, details([line(0, 2500)], 50)), { outcome: 'done', ref: item.workRef });
    const [row] = rows();
    assert.equal(rows().length, 1);
    const at = (name) => row[col(name)];
    assert.equal(at('Donation reference'), item.workRef);
    assert.equal(at('PayPal transaction ID'), item.payment.captureId);
    assert.equal(at('PayPal order ID'), item.payment.orderId);
    assert.equal(at('Payment status'), 'Completed');
    assert.equal(at('Payment date').getTime(), NOW);
    assert.deepEqual([at('First name'), at('Surname'), at('Email'), at('Phone')], ['Test', 'Donor', EMAIL, '07000 000000']);
    assert.deepEqual([at('House name or number'), at('Street'), at('Town or city'), at('Postcode'), at('Country')], ADDRESS_VALUES);
    assert.deepEqual([at('Fund'), at('Fund slug'), at('Fund code')], [FUNDS[0].name, FUNDS[0].slug, '']);
    assert.equal(at('Amount (£)'), 25);
    assert.equal(at('Currency'), 'GBP');
    assert.equal(at('Donor fee contribution (£)'), 0.5);
    assert.equal(at('Donation total (£)'), 25.5);
    assert.equal(at('PayPal fee (£)'), '', 'the actual PayPal fee is reconciled separately');
    assert.equal(at('Net amount received (£)'), '[pending reconciliation]');
    assert.deepEqual([at('Gift Aid'), at('Gift Aid declaration')], ['No', '']);
    assert.equal(at('Channel'), 'PayPal (website)');
    assert.deepEqual([at('Email updates'), at('No post')], ['Yes', 'No']);
  });

  it('records one row per fund line; donation-level amounts appear on line 1 only', async () => {
    const { recorder, rows, col } = setup();
    const item = await withPayload(recorder, capturedItem(6100));
    const lines = [line(0, 1000), line(1, 2000), line(2, 3000)];
    assert.equal((await recorder.record(item, details(lines, 100))).outcome, 'done');
    assert.equal(rows().length, 3);
    assert.deepEqual(rows().map((r) => [r[col('Line')], r[col('Lines')], r[col('Fund slug')], r[col('Amount (£)')]]), [
      [1, 3, FUNDS[0].slug, 10],
      [2, 3, FUNDS[1].slug, 20],
      [3, 3, FUNDS[2].slug, 30],
    ]);
    assert.deepEqual(rows().map((r) => r[col('Donor fee contribution (£)')]), [1, '', '']);
    assert.deepEqual(rows().map((r) => r[col('Donation total (£)')]), [61, '', '']);
    assert.deepEqual(new Set(rows().map((r) => r[col('Record key')])).size, 3);
  });

  it('records the Gift Aid association (flag and reference); a declaration cannot be attached to a second donation', async () => {
    const { recorder, rows, col } = setup();
    const ga = { claimed: true, reference: 'GA-0000abcd' };
    const a = await withPayload(recorder, capturedItem(1000));
    assert.equal((await recorder.record(a, details([line(0, 1000)], 0, ga))).outcome, 'done');
    assert.deepEqual([rows()[0][col('Gift Aid')], rows()[0][col('Gift Aid declaration')]], ['Yes', 'GA-0000abcd']);
    const b = await withPayload(recorder, capturedItem(1000));
    assert.deepEqual(await recorder.record(b, details([line(0, 1000)], 0, ga)), { outcome: 'failed', failure: 'rejected' });
    const c = await withPayload(recorder, capturedItem(1000));
    assert.equal((await recorder.record(c, details([line(0, 1000)], 0, { claimed: true, reference: null }))).outcome, 'done', 'Gift Aid ticked, reference not yet known');
    assert.deepEqual([rows()[1][col('Gift Aid')], rows()[1][col('Gift Aid declaration')]], ['Yes', '']);
    assert.equal(rows().length, 2);
  });

  it('a duplicate request or webhook replay appends nothing', async () => {
    const { recorder, rows } = setup();
    const item = await withPayload(recorder, capturedItem(3000));
    const d = details([line(0, 1000), line(1, 2000)]);
    assert.equal((await recorder.record(item, d)).outcome, 'done');
    assert.deepEqual(await recorder.record(item, d), { outcome: 'done', ref: item.workRef });
    assert.deepEqual(await recorder.record(item, d), { outcome: 'done', ref: item.workRef });
    assert.equal(rows().length, 2);
  });

  it('a timeout after the append is looked up before any retry, and the retry appends nothing', async () => {
    const { script, recorder, rows } = setup();
    const item = await withPayload(recorder, capturedItem(3000));
    const d = details([line(0, 1000), line(1, 2000)]);
    script.transport.after = () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    };
    assert.deepEqual(await recorder.record(item, d), { outcome: 'uncertain' });
    script.transport.after = null;
    assert.equal(rows().length, 2, 'the script did write');
    assert.deepEqual(await recorder.lookupRecord(item), { outcome: 'done', ref: item.workRef });
    assert.equal((await recorder.record(item, d)).outcome, 'done');
    assert.equal(rows().length, 2, 'no duplicate rows');
  });

  it('a partial Sheet failure is uncertain; lookup reports it partial and a safe replay adds only the missing lines', async () => {
    const { script, recorder, rows, col } = setup();
    const item = await withPayload(recorder, capturedItem(6000));
    const d = details([line(0, 1000), line(1, 2000), line(2, 3000)]);
    script.sheets.Donations.failAppendAfter = 1; // the second append fails
    assert.deepEqual(await recorder.record(item, d), { outcome: 'uncertain' });
    delete script.sheets.Donations.failAppendAfter;
    assert.equal(rows().length, 1);
    assert.deepEqual(await recorder.lookupRecord(item), { outcome: 'not-recorded', partial: true });
    assert.equal((await recorder.record(item, d)).outcome, 'done');
    assert.deepEqual(rows().map((r) => r[col('Line')]), [1, 2, 3]);
    assert.deepEqual(await recorder.lookupRecord(item), { outcome: 'done', ref: item.workRef });
  });

  it('lookup before anything is written says not recorded', async () => {
    const { recorder } = setup();
    assert.deepEqual(await recorder.lookupRecord(capturedItem(100)), { outcome: 'not-recorded', partial: false });
  });

  it('refuses the same line with different details, and a capture already recorded under another reference', async () => {
    const { script, recorder, rows } = setup();
    const item = await withPayload(recorder, capturedItem(3000));
    assert.equal((await recorder.record(item, details([line(0, 3000)]))).outcome, 'done');
    assert.deepEqual(await recorder.record(item, details([line(1, 3000)])), { outcome: 'failed', failure: 'rejected' });
    assert.deepEqual(await recorder.record(item, details([line(0, 1000), line(1, 2000)])), { outcome: 'failed', failure: 'rejected' });
    const other = await withPayload(recorder, capturedItem(3000, item.payment.captureId));
    assert.deepEqual(await recorder.record(other, details([line(0, 3000)])), { outcome: 'failed', failure: 'rejected' });
    assert.deepEqual(await recorder.lookupRecord(other), { outcome: 'failed', failure: 'rejected' });
    assert.equal(rows().length, 1);
    // A different capture for an already recorded work reference is refused at the script, too.
    const second = { ...item, payment: { ...item.payment, captureId: 'CAP-OTHER' } };
    assert.deepEqual(await recorder.record(second, details([line(0, 3000)])), { outcome: 'failed', failure: 'rejected' });
    assert.equal(script.sheets.Donations.data.length, 2);
  });
});

describe('donation recording: only a server-verified capture (#162)', () => {
  it('refuses, without any call, a work item whose payment is not captured (never a client claim)', async () => {
    const { script, recorder } = setup();
    let item = newWorkItem({ workRef: workRef(), amountPence: 1000, payloadRef: newPayloadRef(), now: NOW });
    const calls = script.transport.calls;
    for (const event of [null, { type: 'order-created', orderId: 'O-1' }, { type: 'capture-requested' }, { type: 'capture-unknown' }]) {
      if (event) item = applyEvent(item, event, NOW);
      assert.deepEqual(await recorder.record(item, details([line(0, 1000)])), { outcome: 'failed', failure: 'rejected' });
    }
    assert.equal(script.transport.calls, calls);
  });

  it('refuses lines that do not add up to the amount charged, and the script refuses them too', async () => {
    const { script, recorder } = setup();
    const item = await withPayload(recorder, capturedItem(1000));
    assert.deepEqual(await recorder.record(item, details([line(0, 900)])), { outcome: 'failed', failure: 'rejected' });
    assert.deepEqual(await recorder.record(item, details([])), { outcome: 'failed', failure: 'rejected' });
    const record = { op: 'donation.record', workRef: item.workRef, payloadRef: item.payloadRef, outcome: 'completed', captureId: 'CAP-X', orderId: null, paymentDate: NOW, amountPence: 1000, contributionPence: 0, lines: [line(0, 900)], giftAid: { claimed: false, reference: null } };
    assert.deepEqual(script.post(signedBody(record, { ts: NOW })), { ok: false, error: 'bad-request' });
    const badSlug = { ...record, lines: [{ ...line(0, 1000), slug: '=cmd' }] };
    assert.deepEqual(script.post(signedBody(badSlug, { ts: NOW })), { ok: false, error: 'bad-request' });
    const badGa = { ...record, lines: [line(0, 1000)], giftAid: { claimed: false, reference: 'GA-0000abcd' } };
    assert.deepEqual(script.post(signedBody(badGa, { ts: NOW })), { ok: false, error: 'bad-request' });
    assert.equal(script.sheets.Donations.data.length, 1);
  });

  it('a capture with no stored payload is refused and nothing is appended', async () => {
    const { recorder, rows } = setup();
    assert.deepEqual(await recorder.record(capturedItem(1000), details([line(0, 1000)])), { outcome: 'failed', failure: 'rejected' });
    assert.equal(rows().length, 0);
  });
});

describe('donation recording: signed requests (#162)', () => {
  it('a wrong secret or a stale clock is refused, with nothing written', async () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    script.context.setup();
    const wrong = donationRecorder({ ...LEDGER_ENV, DONATION_LEDGER_SECRET: 'not-the-secret' }, script.fetch, { now: () => NOW }).recorder;
    const item = capturedItem(1000);
    assert.deepEqual(await wrong.record(item, details([line(0, 1000)])), { outcome: 'failed', failure: 'misconfigured' });
    await assert.rejects(wrong.putPayload(item, DONOR), (err) => err instanceof DonationScriptError && err.failure === 'misconfigured');
    const stale = donationRecorder(LEDGER_ENV, script.fetch, { now: () => NOW - 6 * 60 * 1000 }).recorder;
    assert.deepEqual(await stale.record(item, details([line(0, 1000)])), { outcome: 'failed', failure: 'misconfigured' });
    assert.deepEqual(await stale.lookupRecord(item), { outcome: 'failed', failure: 'misconfigured' });
    assert.equal(script.sheets.Donations.data.length, 1);
    assert.equal(script.sheets.Payloads.data.length, 1);
  });

  it('is off when not configured, so callers fail closed', () => {
    assert.deepEqual(donationRecorder({}, async () => assert.fail('no call')), { status: 'off' });
  });

  it('answers record and lookup with counts only: no personal data in any response', async () => {
    const { script, recorder } = setup();
    const texts = [];
    script.transport.after = (text) => texts.push(text);
    const item = await withPayload(recorder, capturedItem(1000));
    await recorder.record(item, details([line(0, 1000)]));
    await recorder.lookupRecord(item);
    await recorder.removePayload(item);
    for (const text of texts) for (const v of [EMAIL, DONOR.surname, DONOR.postcode, DONOR.street]) assert.ok(!text.includes(v));
  });
});

describe('donation recording: formula injection (#162)', () => {
  it('stores every personal and fund text cell so it cannot run as a formula', async () => {
    const { recorder, rows } = setup();
    const hostile = { ...DONOR, title: '@x', firstName: '=HYPERLINK("x","y")', surname: '-2+3', phone: '+44 7000 000000', town: '=1+1', street: '+Example' };
    const item = await withPayload(recorder, capturedItem(1000), hostile);
    const fund = { slug: FUNDS[0].slug, name: '=SUM(1,2)', code: null, amountPence: 1000 };
    assert.equal((await recorder.record(item, details([fund]))).outcome, 'done');
    for (const cell of rows()[0]) if (typeof cell === 'string') assert.doesNotMatch(cell, /^[=+\-@\t\r]/, `unsafe cell: ${cell}`);
    assert.ok(rows()[0].includes(`'=HYPERLINK("x","y")`));
    assert.ok(rows()[0].includes(`'+44 7000 000000`));
  });

  it('forces numeric-looking PayPal IDs to text', async () => {
    const { recorder, rows, col } = setup();
    const item = await withPayload(recorder, capturedItem(1000, '1E5000000000000'));
    assert.equal((await recorder.record(item, details([line(0, 1000)]))).outcome, 'done');
    assert.equal(rows()[0][col('PayPal transaction ID')], "'1E5000000000000");
    assert.deepEqual(await recorder.lookupRecord(item), { outcome: 'done', ref: item.workRef });
    assert.equal((await recorder.record(item, details([line(0, 1000)]))).outcome, 'done');
    assert.equal(rows().length, 1, 'the quoted key still matches on a repeat');
  });
});

describe('temporary donor payload (#160, #162)', () => {
  it('put, get and remove: removal blanks the personal cell and marks the row Removed; the row is kept', async () => {
    const { script, recorder } = setup();
    const item = capturedItem(1000);
    assert.deepEqual(await recorder.putPayload(item, DONOR), { ok: true });
    assert.deepEqual(await recorder.putPayload(item, { ...DONOR, firstName: 'Other' }), { ok: true }, 'a repeat keeps the stored payload');
    assert.deepEqual(await recorder.getPayload(item), DONOR);
    assert.equal(await recorder.removePayload(item), true);
    assert.equal(await recorder.removePayload(item), true, 'idempotent');
    assert.equal(await recorder.getPayload(item), null);
    const tab = script.sheets.Payloads.data;
    assert.deepEqual(tab[0], ['Payload reference', 'Work reference', 'Stored', 'Status', 'Removed', 'Payload (JSON)']);
    assert.equal(tab.length, 2, 'the row is never deleted');
    assert.equal(tab[1][0], item.payloadRef);
    assert.equal(tab[1][3], 'Removed');
    assert.equal(tab[1][4].getTime(), NOW);
    assert.equal(tab[1][5], '', 'personal data blanked');
    assert.ok(!JSON.stringify(tab).includes(EMAIL));
    assert.deepEqual(await recorder.putPayload(item, DONOR), { ok: false, reason: 'removed' }, 'never re-created after removal');
  });

  it('refuses a payload with unknown fields, missing fields, control characters or oversized values', async () => {
    const { recorder, script } = setup();
    const item = capturedItem(1000);
    const bad = [
      { ...DONOR, firstName: '' },
      { ...DONOR, email: 'not-an-email' },
      { ...DONOR, town: 'a'.repeat(101) },
      { ...DONOR, surname: 'Do\nnor' },
      { ...DONOR, noPost: 'yes' },
    ];
    for (const p of bad) await assert.rejects(recorder.putPayload(item, p), (err) => err.failure === 'rejected');
    const extra = { op: 'payload.put', payloadRef: item.payloadRef, workRef: item.workRef, payload: { ...DONOR, dateOfBirth: 'x' } };
    assert.deepEqual(script.post(signedBody(extra, { ts: NOW })), { ok: false, error: 'bad-request' });
    assert.equal(script.sheets.Payloads.data.length, 1);
  });

  it('a payload is tied to its work reference', async () => {
    const { recorder } = setup();
    const item = await withPayload(recorder, capturedItem(1000));
    const other = { ...capturedItem(1000), payloadRef: item.payloadRef };
    assert.deepEqual(await recorder.putPayload(other, DONOR), { ok: false, reason: 'conflict' });
    assert.deepEqual(await recorder.record(other, details([line(0, 1000)])), { outcome: 'failed', failure: 'rejected' });
  });

  it('removing the payload never touches the permanent Donations rows, and a later repeat is still recognised', async () => {
    const { script, recorder, rows } = setup();
    const item = await withPayload(recorder, capturedItem(3000));
    const d = details([line(0, 1000), line(1, 2000)]);
    assert.equal((await recorder.record(item, d)).outcome, 'done');
    const before = JSON.stringify(rows());
    assert.equal(await recorder.removePayload(item), true);
    assert.equal(JSON.stringify(rows()), before, 'six-year record unchanged');
    assert.ok(JSON.stringify(rows()).includes(EMAIL));
    assert.deepEqual(await recorder.record(item, d), { outcome: 'done', ref: item.workRef }, 'repeat after removal: no payload needed');
    assert.deepEqual(await recorder.lookupRecord(item), { outcome: 'done', ref: item.workRef });
    assert.equal(rows().length, 2);
    assert.equal(script.sheets.Payloads.data.length, 2);
  });
});

describe('failed and abandoned payments (#162 owner decision)', () => {
  const failedItem = (type) => {
    let item = newWorkItem({ workRef: workRef(), amountPence: 1500, payloadRef: newPayloadRef(), now: NOW });
    item = applyEvent(item, { type: 'order-created', orderId: `ORDER-${seq}` }, NOW);
    return applyEvent(item, { type }, NOW);
  };

  it('records a failed payment with name, email and phone but never the address, and not as a success', async () => {
    const { recorder, rows, col } = setup();
    const item = await withPayload(recorder, failedItem('payment-failed'));
    assert.deepEqual(await recorder.recordUnsuccessful(item, details([line(0, 1000), line(1, 500)])), { outcome: 'done', ref: item.workRef });
    assert.equal(rows().length, 2);
    for (const row of rows()) {
      const at = (name) => row[col(name)];
      assert.equal(at('Payment status'), 'Failed');
      assert.deepEqual([at('First name'), at('Surname'), at('Email'), at('Phone')], ['Test', 'Donor', EMAIL, '07000 000000']);
      assert.deepEqual([at('House name or number'), at('Street'), at('Town or city'), at('Postcode'), at('Country')], ['', '', '', '', '']);
      assert.equal(at('PayPal transaction ID'), '');
      assert.equal(at('Net amount received (£)'), '');
      assert.deepEqual([at('Email updates'), at('No post')], ['', '']);
    }
    for (const v of ADDRESS_VALUES.slice(0, 4)) assert.ok(!JSON.stringify(rows()).includes(v), 'no address anywhere in the rows');
    assert.deepEqual(await recorder.lookupRecord(item), { outcome: 'done', ref: item.workRef });
    assert.equal((await recorder.recordUnsuccessful(item, details([line(0, 1000), line(1, 500)]))).outcome, 'done');
    assert.equal(rows().length, 2, 'idempotent');
  });

  it('records an abandoned (cancelled) checkout as Abandoned, without the address', async () => {
    const { recorder, rows, col } = setup();
    const item = await withPayload(recorder, failedItem('payment-cancelled'));
    assert.equal((await recorder.recordUnsuccessful(item, details([line(0, 1500)]))).outcome, 'done');
    assert.equal(rows()[0][col('Payment status')], 'Abandoned');
    assert.equal(rows()[0][col('Postcode')], '');
  });

  it('recordUnsuccessful refuses a captured payment, and a failed record blocks a later success for the same reference', async () => {
    const { script, recorder } = setup();
    assert.deepEqual(await recorder.recordUnsuccessful(capturedItem(1000), details([line(0, 1000)])), { outcome: 'failed', failure: 'rejected' });
    const item = await withPayload(recorder, failedItem('payment-failed'));
    assert.equal((await recorder.recordUnsuccessful(item, details([line(0, 1500)]))).outcome, 'done');
    const record = { op: 'donation.record', workRef: item.workRef, payloadRef: item.payloadRef, outcome: 'completed', captureId: 'CAP-LATE', orderId: null, paymentDate: NOW, amountPence: 1500, contributionPence: 0, lines: [line(0, 1500)], giftAid: { claimed: false, reference: null } };
    assert.deepEqual(script.post(signedBody(record, { ts: NOW })), { ok: true, result: { ok: false, reason: 'conflict' } });
  });
});

describe('the ledger and the recording share one script and never delete rows (#160, #162)', () => {
  it('runs a work item through the ledger and records it in the same Sheet', async () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    const { ledger } = appsScriptLedger(LEDGER_ENV, script.fetch, { now: () => NOW });
    const { recorder } = donationRecorder(LEDGER_ENV, script.fetch, { now: () => NOW });
    const item = capturedItem(1000);
    await ledger.create(item);
    await recorder.putPayload(item, DONOR);
    assert.equal((await recorder.record(item, details([line(0, 1000)]))).outcome, 'done');
    assert.deepEqual(Object.keys(script.sheets).sort(), ['Donations', 'Payloads', 'Workflow']);
    assert.ok(!script.sheets.Workflow.data.flat().some((c) => typeof c === 'string' && c.includes(EMAIL)), 'no personal data in the Workflow tab');
    assert.throws(() => script.sheets.Donations.deleteRow(2), /never delete/);
  });
});
