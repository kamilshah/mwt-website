// T-110 (#225, REQ-PAY-001, REQ-GA-001): the Gift Aid declaration made at checkout, saved once after the payment, with its
// confirmation email. First end to end through the scheduled run, then GiftAid.gs on its own. Synthetic data only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { declarationRef } from '../../lib/donation/submission.ts';
import { DECLARATION, DECLARATION_VERSION } from '../../lib/giftaid/declaration.ts';
import { DONOR_SUBJECT } from '../../lib/giftaid/emailTemplate.ts';
import { receiptSubject } from '../../lib/donation/receipt.ts';
import { EMAIL_BRAND } from '../../lib/notify/brand.ts';
import { DONOR } from '../helpers/donation-fixtures.mjs';
import { GA_SECRET, HOUR, MIN, T0, ref, world } from '../helpers/donation-world.mjs';
import { signedBody } from '../helpers/donations-apps-script.mjs';
import { GIFTAID_URL, loadGiftAidScript } from '../helpers/giftaid-apps-script.mjs';

const GIFT_AID = { giftAid: true };
const MOVED = { ...DONOR, houseNameOrNumber: 'Token-Golf' };
const CONFIRMATION = `[TEST] ${DONOR_SUBJECT}`;
const RECEIPT_SUBJECT = receiptSubject(EMAIL_BRAND);
const RECEIPT = `[TEST] ${RECEIPT_SUBJECT}`;
const subjects = (w) => w.emails().map((e) => e.subject);
const settled = (i) => [i.recording.state, i.receipt.state, i.payloadRemoved];

describe('a declaration made at checkout (T-110, #225)', () => {
  it('is saved after the payment with the form’s fields, and both donation rows, the receipt and the email carry its reference', async () => {
    const w = world();
    await w.paid(1, undefined, GIFT_AID);
    w.clock.now += 5 * MIN; // recorded later than it was made
    await w.runAll();
    const reference = await declarationRef(ref(1));
    assert.match(reference, /^GA-[0-9a-f]{8}$/);
    const [row, ...others] = w.declarations();
    assert.equal(others.length, 0);
    assert.deepEqual({ ...row, Received: row.Received.getTime(), 'Online confirmation email': row['Online confirmation email'].getTime() }, {
      Received: T0,
      Reference: reference,
      Title: DONOR.title,
      'First name': DONOR.firstName,
      Surname: DONOR.surname,
      'House name or number': DONOR.houseNameOrNumber,
      Street: DONOR.street,
      'Town or city': DONOR.town,
      Postcode: DONOR.postcode,
      Email: DONOR.email,
      'Declaration wording': DECLARATION_VERSION,
      'Last donation date': '',
      Status: 'Active',
      Notes: '',
      'Online donation reference': ref(1),
      'Online PayPal reference': 'SYNTH0CAPTURE10',
      'Online confirmation email': w.clock.now,
    });
    assert.deepEqual(w.donationRows().map((r) => [r['Gift Aid'], r['Gift Aid declaration']]), [['Yes', reference]]);
    assert.deepEqual(w.gaRows().map((r) => [r['Gift Aid'], r['Online checkout declaration']]), [['Yes', reference]]);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
    const [confirmation, receipt] = w.emails();
    assert.equal(confirmation.to, DONOR.email);
    for (const part of [reference, DECLARATION, '28 December 2026', DONOR.houseNameOrNumber]) assert.ok(confirmation.text.includes(part), part);
    assert.ok(receipt.text.includes(`Gift Aid reference: ${reference}`));
    assert.deepEqual(settled(await w.item(1)), ['done', 'done', true]);
    // The existing daily match and claim treat it like any other declaration.
    assert.deepEqual({ ...w.ga.context.matchDonations() }, { matched: 1, unmatched: 0 });
    assert.equal(w.ga.context.exportGiftAidClaim().rows, 1);
  });

  it('without Gift Aid, and for a payment that failed or was cancelled, nothing is saved and no confirmation is sent', async () => {
    const w = world();
    await w.paid(1);
    await w.donation(2, [{ type: 'payment-failed' }], undefined, undefined, undefined, GIFT_AID);
    await w.donation(3, [{ type: 'payment-cancelled' }], undefined, undefined, undefined, GIFT_AID);
    await w.runAll();
    await w.runAll();
    assert.deepEqual(w.declarations(), []);
    assert.deepEqual(subjects(w), [RECEIPT]);
    assert.ok(!w.emails()[0].text.includes('Gift Aid reference'));
    assert.equal(w.donationRows().length, 3);
    for (const n of [1, 2, 3]) assert.equal((await w.item(n)).recording.state, 'done');
  });

  for (const [name, op] of [['the save', 'declaration.save'], ['the feed', 'donation.append']])
    it(`the answer to ${name} is lost: the retry finds it, and there is still one declaration, one row and one of each email`, async () => {
      const w = world();
      await w.paid(1, undefined, GIFT_AID);
      let lost = 0;
      const fetchOver = async (url, init) => {
        const res = await w.fetch(url, init);
        if (url === GIFTAID_URL && JSON.parse(init.body).record.op === op && lost++ === 0) throw new Error('connection dropped');
        return res;
      };
      await w.run({ fetchOver });
      assert.equal(lost, 1);
      assert.equal((await w.item(1)).recording.state, 'uncertain');
      assert.equal(w.declarations().length, 1);
      w.clock.now += HOUR;
      await w.runAll();
      w.clock.now += HOUR;
      await w.runAll();
      assert.deepEqual(settled(await w.item(1)), ['done', 'done', true]);
      assert.deepEqual([w.declarations().length, w.donationRows().length, w.gaRows().length], [1, 1, 1]);
      assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
    });

  it('can’t be saved: the payment stands, no donation row is written without it, and the retry schedule recovers it', async () => {
    const w = world();
    await w.paid(1, undefined, GIFT_AID);
    const down = async (url, init) => (url === GIFTAID_URL ? new Response('', { status: 503 }) : w.fetch(url, init));
    await w.run({ fetchOver: down });
    let item = await w.item(1);
    assert.equal(item.payment.state, 'captured');
    assert.notEqual(item.recording.state, 'done');
    assert.equal(w.donationRows().length, 0);
    for (let i = 0; i < 3; i++) {
      w.clock.now += HOUR;
      await w.runAll();
    }
    item = await w.item(1);
    assert.deepEqual(settled(item), ['done', 'done', true]);
    assert.equal(w.declarations().length, 1);
  });

  it('a repeat donor with the same details: the earlier declaration is reused, both donations match and are claimed', async () => {
    const w = world();
    await w.paid(1, undefined, GIFT_AID);
    await w.runAll();
    await w.paid(2, undefined, { ...GIFT_AID, donor: { ...DONOR, firstName: DONOR.firstName.toUpperCase(), title: '' } });
    await w.runAll();
    const first = await declarationRef(ref(1));
    assert.deepEqual(w.declarations().map((d) => d.Reference), [first]);
    assert.deepEqual(w.donationRows().map((r) => r['Gift Aid declaration']), [first, first]);
    assert.deepEqual(w.gaRows().map((r) => r['Online checkout declaration']), [first, first]);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT, RECEIPT], 'the donor already has the confirmation');
    assert.ok(w.emails()[2].text.includes(`Gift Aid reference: ${first}`));
    assert.deepEqual({ ...w.ga.context.matchDonations() }, { matched: 2, unmatched: 0 });
    const claim = w.ga.context.exportGiftAidClaim();
    assert.deepEqual([claim.rows, claim.totalPounds], [2, '50.00']);
  });

  it('a repeat donor with a new address: the new declaration is saved and confirmed, and the existing highlight shows it to the Treasurer', async () => {
    const w = world();
    await w.paid(1, undefined, GIFT_AID);
    await w.runAll();
    await w.paid(2, undefined, { ...GIFT_AID, donor: MOVED });
    await w.runAll();
    assert.deepEqual(w.declarations().map((d) => [d.Reference, d['House name or number']]), [[await declarationRef(ref(1)), DONOR.houseNameOrNumber], [await declarationRef(ref(2)), MOVED.houseNameOrNumber]]);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT, CONFIRMATION, RECEIPT]);
    assert.deepEqual({ ...w.ga.context.matchDonations() }, { matched: 0, unmatched: 2 });
    assert.deepEqual(w.gaRows().map((r) => r['Matched declaration']), ['Several matches', 'Several matches']);
  });

  it('logs, the work item and the ledger hold nothing from the declaration', async () => {
    const w = world();
    await w.paid(1, undefined, GIFT_AID);
    await w.runAll();
    const kept = [...w.logs, JSON.stringify(await w.item(1)), JSON.stringify(w.script.sheets.Workflow.data)].join('\n');
    for (const v of [await declarationRef(ref(1)), ...Object.values(DONOR).filter((x) => x !== DONOR.title && x !== DONOR.country)]) assert.ok(!kept.includes(v), v);
  });
});

describe('the confirmation email (T-110, #225)', () => {
  /** Recorded, with both emails still to go. */
  async function recorded() {
    const w = world();
    await w.paid(1, undefined, GIFT_AID);
    await w.run();
    assert.equal((await w.item(1)).recording.state, 'done');
    assert.equal(w.mail.sent.length, 0);
    return w;
  }
  const later = async (w) => {
    w.clock.now += HOUR;
    await w.runAll();
  };
  /** Refuses one kind of request to the Gift Aid script. */
  const without = (w, op) => async (url, init) => (url === GIFTAID_URL && JSON.parse(init.body).record.op === op ? new Response('', { status: 503 }) : w.fetch(url, init));

  it('refused: neither email has gone, and the retry sends each once', async () => {
    const w = await recorded();
    w.mail.next = ['refused'];
    await w.run();
    assert.deepEqual([(await w.item(1)).receipt.state, w.mail.sent.length], ['pending', 0]);
    await later(w);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
  });

  it('sent, then the receipt refused: the retry sends only the receipt', async () => {
    const w = await recorded();
    w.mail.next = ['ok', 'refused'];
    await w.run();
    assert.deepEqual([(await w.item(1)).receipt.state, subjects(w)], ['pending', [CONFIRMATION]]);
    await later(w);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
  });

  it('may have gone out: it isn’t sent again, and the receipt still goes', async () => {
    const w = await recorded();
    w.mail.next = ['lost'];
    await w.runAll();
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
    assert.ok(w.declarations()[0]['Online confirmation email']);
    assert.equal((await w.item(1)).receipt.state, 'done');
  });

  it('sent but not noted: a receipt that then fails is left for the owner, and nothing is sent twice', async () => {
    const w = await recorded();
    w.mail.next = ['ok', 'refused'];
    await w.run({ fetchOver: without(w, 'declaration.confirmed') });
    assert.equal((await w.item(1)).receipt.state, 'uncertain');
    await later(w);
    assert.deepEqual(subjects(w), [CONFIRMATION]);
  });

  it('sent but not noted, and the receipt goes out: finished', async () => {
    const w = await recorded();
    await w.run({ fetchOver: without(w, 'declaration.confirmed') });
    assert.equal((await w.item(1)).receipt.state, 'done');
    await later(w);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
  });

  it('the Gift Aid Sheet can’t be asked: nothing is sent until it can', async () => {
    const w = await recorded();
    await w.run({ fetchOver: without(w, 'declaration.lookup') });
    assert.deepEqual([(await w.item(1)).receipt.state, w.mail.sent.length], ['pending', 0]);
    await later(w);
    assert.deepEqual(subjects(w), [CONFIRMATION, RECEIPT]);
  });

  it('a declaration cancelled in the meantime gets no confirmation', async () => {
    const w = await recorded();
    w.ga.sheetRows[1][12] = 'Cancelled';
    await w.runAll();
    assert.deepEqual(subjects(w), [RECEIPT]);
  });

  it('a donor who isn’t on the trial’s test list gets neither email', async () => {
    const w = await recorded();
    await w.run({ envOver: { RECEIPT_TEST_RECIPIENTS: '' } });
    assert.equal(w.mail.sent.length, 0);
    assert.equal((await w.item(1)).receipt.attempts, 1);
  });

  it('live, the subject has no test mark', async () => {
    const w = await recorded();
    await w.run({ envOver: { RECEIPT_MODE: 'live' } });
    assert.deepEqual(subjects(w), [DONOR_SUBJECT, RECEIPT_SUBJECT]);
  });

  it('the wording changed since checkout: the email would quote other words, so it isn’t sent; the saved row keeps the donor’s version', async () => {
    const w = world();
    await w.paid(1, undefined, { ...GIFT_AID, wording: '05-v0.1' });
    await w.runAll();
    assert.deepEqual(subjects(w), [RECEIPT]);
    assert.equal(w.declarations()[0]['Declaration wording'], '05-v0.1');
    assert.equal(w.logs.filter((l) => l.includes('the wording has changed')).length, 1);
  });
});

describe('GiftAid.gs: saving a checkout declaration (T-110)', () => {
  const declaration = {
    title: DONOR.title, firstName: DONOR.firstName, surname: DONOR.surname, houseNameOrNumber: DONOR.houseNameOrNumber, street: DONOR.street,
    town: DONOR.town, postcode: DONOR.postcode, email: DONOR.email, declarationVersion: DECLARATION_VERSION,
  };
  const save = { op: 'declaration.save', workRef: ref(1), captureId: 'SYNTH0CAPTURE10', reference: 'GA-0000a001', declaredAt: T0 - HOUR, declaration };
  const HEADERS = ['Received', 'Reference', 'Title'];
  const script = (rows = []) => {
    const s = loadGiftAidScript({ secret: GA_SECRET, now: T0, rows });
    s.send = (record, over = {}) => s.post(signedBody(record, { secret: GA_SECRET, ts: T0, id: 'GD-00000000000000a1', ...over }));
    return s;
  };
  const saved = (reference) => ({ ok: true, result: { ok: true, reference } });
  const CONFLICT = { ok: true, result: { ok: false, reason: 'conflict' } };
  /** A row as the form, or a person, leaves it. */
  const existing = (over = {}) => {
    const d = { ...declaration, reference: 'GA-0000b002', status: 'Active', ...over };
    return [new Date(T0 - 400 * 24 * HOUR), d.reference, d.title, d.firstName, d.surname, d.houseNameOrNumber, d.street, d.town, d.postcode, d.email, 'v', '', d.status, ''];
  };

  it('an exact repeat adds nothing; the same reference with any other detail is refused, and nothing is written', () => {
    const s = script();
    assert.deepEqual(s.send(save), saved(save.reference));
    assert.deepEqual(s.send(save), saved(save.reference));
    const before = JSON.stringify(s.sheetRows);
    const other = { title: 'Mrs', postcode: DONOR.postcode.replace(/.$/, 'Z'), email: ['other', 'example.org'].join('@') };
    for (const key of Object.keys(declaration)) assert.deepEqual(s.send({ ...save, declaration: { ...declaration, [key]: other[key] ?? 'Token-Hotel' } }), CONFLICT, key);
    for (const over of [{ workRef: ref(2) }, { captureId: 'SYNTH0CAPTURE20' }, { declaredAt: T0 }]) assert.deepEqual(s.send({ ...save, ...over }), CONFLICT);
    assert.equal(JSON.stringify(s.sheetRows), before);
    assert.equal(s.sheetRows.length, 2);
  });

  it('reuses an active declaration only when the name, address and email are all the same', () => {
    assert.deepEqual(script([existing()]).send(save), saved('GA-0000b002'));
    const spaced = existing({ surname: ` ${DONOR.surname.toLowerCase()} `, postcode: DONOR.postcode.replace(' ', '').toLowerCase(), title: '' });
    assert.deepEqual(script([spaced]).send(save), saved('GA-0000b002'), 'letter case, spaces and title don’t matter');
    for (const over of [{ status: 'Cancelled' }, ...['firstName', 'surname', 'houseNameOrNumber', 'street', 'town', 'postcode', 'email'].map((k) => ({ [k]: 'Token-Hotel' }))]) {
      const s = script([existing(over)]);
      assert.deepEqual(s.send(save), saved(save.reference), JSON.stringify(Object.keys(over)));
      assert.equal(s.sheetRows.length, 3);
    }
  });

  it('a matching declaration with a reference in another form is reused without one, and still matches', () => {
    const s = script([existing({ reference: 'GA-paper-7' })]);
    assert.deepEqual(s.send(save), saved(null));
    assert.equal(s.sheetRows.length, 2);
  });

  it('the reference of a declaration made with the form is never taken over', () => {
    const s = script([existing({ reference: save.reference, surname: 'Token-Hotel' })]);
    assert.deepEqual(s.send(save), CONFLICT);
  });

  it('text can’t run as a formula or turn into a date', () => {
    const s = script();
    assert.deepEqual(s.send({ ...save, declaration: { ...declaration, houseNameOrNumber: '10-12', street: '=1+1', town: '+1' } }), saved(save.reference));
    assert.deepEqual(s.sheetRows[1].slice(5, 8), ["'10-12", "'=1+1", "'+1"]);
    assert.deepEqual(s.send({ ...save, declaration: { ...declaration, houseNameOrNumber: '10-12', street: '=1+1', town: '+1' } }), saved(save.reference), 'and a repeat still matches');
    const plain = script();
    plain.send({ ...save, declaration: { ...declaration, houseNameOrNumber: '12' } });
    assert.equal(plain.sheetRows[1][5], '12');
  });

  it('a column already used for something else stops it, and nothing is written', () => {
    const s = script();
    s.sheetRows[0][14] = 'Something else';
    assert.deepEqual(s.send(save), { ok: true, result: { ok: false, reason: 'layout' } });
    assert.equal(s.sheetRows.length, 1);
  });

  it('refuses malformed, unsigned and stale requests with a fixed code', () => {
    const s = script();
    const bad = [
      { ...save, extra: 1 }, { ...save, reference: 'GA-1' }, { ...save, declaredAt: 0 }, { ...save, captureId: 'x' }, { ...save, workRef: 'x' },
      { ...save, declaration: { ...declaration, phone: '1' } }, { ...save, declaration: { ...declaration, surname: '' } }, { ...save, declaration: { ...declaration, street: 'x'.repeat(101) } },
      { ...save, declaration: { ...declaration, town: 'a\nb' } }, { ...save, declaration: null }, { op: 'declaration.lookup', workRef: ref(1), captureId: save.captureId },
      { op: 'declaration.confirmed', workRef: ref(1), captureId: save.captureId, reference: 'x' }, { op: 'declaration.delete', workRef: ref(1), captureId: save.captureId, reference: save.reference },
    ];
    for (const r of bad) assert.deepEqual(s.send(r), { ok: false, error: 'bad-request' });
    assert.deepEqual(s.send(save, { secret: 'not-the-secret' }), { ok: false, error: 'bad-signature' });
    assert.deepEqual(s.send(save, { ts: T0 - 6 * MIN }), { ok: false, error: 'stale' });
    assert.equal(s.sheetRows.length, 1);
  });

  it('only this checkout’s own declaration can be marked as confirmed, once', () => {
    const s = script();
    s.send(save);
    const mark = { op: 'declaration.confirmed', workRef: save.workRef, captureId: save.captureId, reference: save.reference };
    assert.deepEqual(s.send({ ...mark, workRef: ref(2) }), CONFLICT);
    assert.deepEqual(s.send({ ...mark, reference: 'GA-0000ffff' }), CONFLICT);
    assert.equal(s.sheetRows[1][16], '');
    s.send(mark);
    const at = s.sheetRows[1][16];
    s.send(mark);
    assert.equal(s.sheetRows[1][16], at);
  });

  it('the form’s own declarations are saved as before, beside the new columns', () => {
    const s = script();
    s.send(save);
    const { declarationVersion, ...form } = { ...declaration, surname: 'Token-Hotel' };
    assert.equal(s.send({ ...form, declarationVersion }, { id: 'GA-0000c003' }).ok, true);
    assert.equal(s.send({ ...form, declarationVersion }, { id: 'GA-0000c004' }).ok, true, 'the form’s path still adds a row every time');
    assert.deepEqual(s.sheetRows.slice(2).map((r) => [r[1], r.length]), [['GA-0000c003', 14], ['GA-0000c004', 14]]);
    assert.deepEqual(s.sheetRows[0].slice(0, 3), HEADERS);
  });
});

describe('the declaration’s reference (T-110)', () => {
  it('is always the same for one checkout and differs between checkouts', async () => {
    assert.equal(await declarationRef(ref(1)), await declarationRef(ref(1)));
    assert.notEqual(await declarationRef(ref(1)), await declarationRef(ref(2)));
  });
});
