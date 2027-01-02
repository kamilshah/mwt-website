// T-101 (#193, REQ-PAY-001): the owner's recovery menu in Donations.gs, run in a sandbox. The same cases go through the
// menu's action and lib/donation/recovery.ts, and must give the same answer and the same stored item. Synthetic data only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appsScriptLedger } from '../../lib/donation/appsScriptLedger.ts';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { closeUnresolvedOrder, recoveryView, replayStage, resolveManually } from '../../lib/donation/recovery.ts';
import { RESOLUTION_REASONS, applyEvent, dueStage, newWorkItem } from '../../lib/donation/workflow.ts';
import { LEDGER_ENV, loadDonationsScript } from '../helpers/donations-apps-script.mjs';

const T0 = Date.UTC(2026, 11, 28, 12);
const MIN = 60_000;
const OWNER = ['owner', 'example.org'].join('@');
const OTHER = ['treasurer', 'example.org'].join('@');
const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;

const plain = (v) => JSON.parse(JSON.stringify(v)); // values made inside the sandbox have their own Object

/** Applies events one second apart. */
const follow = (item, events) => events.reduce((i, e) => applyEvent(i, e, i.updatedAt + 1000, e.type === 'stage-resolved-manually' ? 'owner' : 'system'), item);
const fresh = (n) => newWorkItem({ workRef: ref(n), amountPence: 1500, payloadRef: `DP-${n.toString(16).padStart(16, '0')}`, now: T0 + n });
const start = (stage) => ({ type: 'stage-started', stage });
const failed = (stage) => ({ type: 'stage-failed', stage, failure: 'rejected' });
const PAID = [{ type: 'order-created', orderId: 'O-1' }, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 1500, currency: 'GBP' }];
const RECORDED = [...PAID, start('recording'), { type: 'stage-done', stage: 'recording', ref: '000000000000ec01' }];

const UNCONFIRMED = [{ type: 'order-unknown' }, { type: 'order-check-failed' }, { type: 'order-unresolved' }];

const CASES = {
  'order still being checked': UNCONFIRMED.slice(0, 2),
  'order never confirmed': UNCONFIRMED,
  unpaid: [PAID[0]],
  'paid, never tried': PAID,
  'recording failed': [...PAID, start('recording'), failed('recording')],
  'recording uncertain': [...PAID, start('recording'), { type: 'stage-uncertain', stage: 'recording' }],
  'recording in progress': [...PAID, start('recording')],
  'receipt never tried': RECORDED,
  'receipt failed': [...RECORDED, start('receipt'), failed('receipt')],
  'receipt uncertain': [...RECORDED, start('receipt'), { type: 'stage-uncertain', stage: 'receipt' }],
  'receipt settled': [...RECORDED, start('receipt'), failed('receipt'), { type: 'stage-resolved-manually', stage: 'receipt', reason: 'other' }],
  finished: [...RECORDED, start('receipt'), { type: 'stage-done', stage: 'receipt', ref: '000000000000a5e1' }],
  'cancelled, record failed': [{ type: 'payment-cancelled' }, start('recording'), failed('recording')],
};

async function sheet(items) {
  const s = loadDonationsScript({ clock: { now: T0 + 20_000 } });
  const { ledger } = appsScriptLedger(LEDGER_ENV, s.fetch, { now: () => s.clock.now });
  s.context.setup();
  for (const item of items) await ledger.create(item);
  s.props.RECOVERY_OWNER = OWNER;
  s.user.email = OWNER;
  const act = (a) => plain(s.context.recoveryAct_(a));
  const snapshot = () => plain(s.sheets.Workflow.data);
  return { ...s, ledger, act, snapshot };
}
const failing = (n = 1) => follow(fresh(n), CASES['receipt failed']);

describe('the recovery menu follows the same rules as recovery.ts (T-101, #193)', () => {
  it('every case, step, reason and action gives the same answer and the same item', async () => {
    let changed = 0;
    for (const [name, events] of Object.entries(CASES)) {
      const item = follow(fresh(1), events);
      for (const stage of ['recording', 'receipt', 'payment', undefined]) {
        for (const reason of ['replay', ...Object.keys(RESOLUTION_REASONS), 'free text', 'constructor', undefined]) {
          for (const later of [20_000, 90_000]) {
            const s = await sheet([item]);
            s.clock.now = T0 + later;
            const memory = new MemoryLedger();
            await memory.create(item);
            const input = { ledger: memory, workRef: item.workRef, stage, actor: 'owner', now: T0 + later };
            const expected = reason === 'replay' ? await replayStage(input) : await resolveManually({ ...input, reason });
            const actual = s.act({ action: reason === 'replay' ? 'replay' : 'resolve', workRef: item.workRef, stage, reason: reason === 'replay' ? null : reason });
            const label = `${name} | ${stage} | ${reason} | ${later}`;
            assert.deepEqual(actual, expected.ok ? { ok: true } : { ok: false, reason: expected.reason }, label);
            const after = await s.ledger.get(item.workRef);
            assert.deepEqual(after, await memory.get(item.workRef), label);
            if (after.version !== item.version) changed += 1;
          }
        }
      }
    }
    assert.ok(changed > 40, `the cases must change something: ${changed}`);
  });

  it('closing an unconfirmed order: every case gives the same answer and the same item, and only that case is closed', async () => {
    const closed = [];
    const items = Object.entries(CASES).map(([name, events]) => [name, follow(fresh(1), events)]);
    items.push(['no details held', { ...follow(fresh(1), UNCONFIRMED), payloadRef: null }]);
    for (const [name, item] of items) {
      const s = await sheet([item]);
      const memory = new MemoryLedger();
      await memory.create(item);
      const expected = await closeUnresolvedOrder({ ledger: memory, workRef: item.workRef, actor: 'owner', now: s.clock.now });
      const before = s.snapshot();
      assert.deepEqual(s.act({ action: 'close', workRef: item.workRef, stage: 'order', reason: null }), expected.ok ? { ok: true } : { ok: false, reason: expected.reason }, name);
      assert.deepEqual(await s.ledger.get(item.workRef), await memory.get(item.workRef), name);
      if (expected.ok) closed.push(name);
      else assert.deepEqual(s.snapshot(), before, name);
    }
    assert.deepEqual(closed, ['order never confirmed', 'no details held']);
  });

  it('lists the same steps in the same order', async () => {
    const items = Object.values(CASES).map((events, i) => follow(fresh(i + 1), events));
    const s = await sheet([...items].reverse());
    const shown = s.context.recoveryList_().steps.map(({ item, stage }) => [item.workRef, stage]);
    assert.deepEqual(plain(shown), recoveryView(items).map((r) => [r.workRef, r.stage]));
    assert.ok(shown.some(([, stage]) => stage === 'order'));
  });

  it('offers exactly the reasons workflow.ts allows for each step', async () => {
    const s = await sheet([]);
    assert.deepEqual(Object.fromEntries(plain(s.context.REASON_CHOICES).map((c) => [c.code, c.stages])), RESOLUTION_REASONS);
  });

  it('is refused while a worker holds the donation or the script is busy, and works after the lease ends', async () => {
    const s = await sheet([failing()]);
    await s.ledger.claim(ref(1), 'W-1', 5 * MIN);
    const before = s.snapshot();
    const settle = { action: 'resolve', workRef: ref(1), stage: 'receipt', reason: 'other' };
    assert.deepEqual(s.act(settle), { ok: false, reason: 'busy' });
    assert.deepEqual(s.act({ ...settle, action: 'replay' }), { ok: false, reason: 'busy' });
    assert.deepEqual(s.act({ ...settle, action: 'close' }), { ok: false, reason: 'busy' });
    s.lock.available = false;
    s.clock.now += 5 * MIN;
    assert.deepEqual(s.act(settle), { ok: false, reason: 'busy' });
    assert.deepEqual(s.snapshot(), before);
    s.lock.available = true;
    assert.deepEqual(s.act(settle), { ok: true });
    assert.deepEqual(s.lockLog.at(-1), ['release']);
  });

  it('an unknown reference, a row that can’t be read and a full history change nothing', async () => {
    const full = failing(2);
    full.audit = Array.from({ length: 400 }, () => full.audit[0]);
    const s = await sheet([failing(1), full]);
    const settle = (n) => s.act({ action: 'resolve', workRef: ref(n), stage: 'receipt', reason: 'other' });
    s.sheets.Workflow.data[1][8] = '{"changed":"by hand"}';
    const before = s.snapshot();
    assert.deepEqual(settle(9), { ok: false, reason: 'not-found' });
    assert.deepEqual(settle(1), { ok: false, reason: 'corrupt-row' });
    assert.deepEqual(settle(2), { ok: false, reason: 'not-allowed' });
    assert.deepEqual(s.act({ action: 'delete', workRef: ref(2), stage: 'receipt', reason: 'other' }), { ok: false, reason: 'not-allowed' });
    assert.deepEqual(s.snapshot(), before);
  });
});

describe('who can act (T-101, #193)', () => {
  it('only the account in RECOVERY_OWNER; anyone else, or an account Google doesn’t name, is refused with nothing changed', async () => {
    const s = await sheet([failing()]);
    const before = s.snapshot();
    const cases = [
      [OWNER, OTHER], [OWNER, ''], [OWNER, undefined], [OWNER, null], ['', ''], [undefined, ''], [undefined, OWNER], [undefined, undefined],
      [`${OWNER},${OTHER}`, OWNER], [`${OWNER},${OTHER}`, `${OWNER},${OTHER}`], ['owner', 'owner'], [' ', ' '],
    ];
    for (const [owner, email] of cases) {
      s.props.RECOVERY_OWNER = owner;
      s.user.email = email;
      for (const action of ['replay', 'resolve', 'close']) assert.deepEqual(s.act({ action, workRef: ref(1), stage: 'receipt', reason: 'other' }), { ok: false, reason: 'not-owner' });
      for (const fn of ['retryStep', 'settleStep']) {
        s.dialogs.length = 0;
        s.context[fn]();
        assert.equal(s.dialogs.length, 1);
        assert.match(s.dialogs[0].text, /Only the owner’s account/);
      }
    }
    assert.deepEqual(s.snapshot(), before);
    s.props.RECOVERY_OWNER = ` ${OWNER.toUpperCase()} `;
    s.user.email = OWNER;
    assert.deepEqual(s.act({ action: 'replay', workRef: ref(1), stage: 'receipt', reason: null }), { ok: true });
  });

  it('is checked again when acting, not only when the menu opens', async () => {
    const s = await sheet([failing()]);
    s.answers.push('1', 'YES');
    const { shift } = s.answers;
    s.answers.shift = function () {
      if (this.length === 1) s.user.email = OTHER;
      return shift.call(this);
    };
    const before = s.snapshot();
    s.context.retryStep();
    assert.match(s.dialogs.at(-1).text, /Only the owner’s account/);
    assert.deepEqual(s.snapshot(), before);
  });
});

describe('the menu itself (T-101, #193)', () => {
  it('has four entries, each of which exists', async () => {
    const s = await sheet([]);
    s.context.onOpen();
    assert.deepEqual(s.menu, [
      ['Donation recovery', 'Find a donation', 'findDonation'],
      ['Donation recovery', 'Show what needs attention', 'showRecovery'],
      ['Donation recovery', 'Retry a step now', 'retryStep'],
      ['Donation recovery', 'Settle a step by hand', 'settleStep'],
    ]);
    for (const [, , fn] of s.menu) assert.equal(typeof s.context[fn], 'function');
  });

  it('shows each field, and a row that can’t be read by its number only', async () => {
    const s = await sheet([failing(1), failing(2), follow(fresh(3), CASES['cancelled, record failed'])]);
    s.sheets.Workflow.data[2][0] = 'TOKEN-ALPHA';
    s.user.email = OTHER; // looking is allowed
    const before = s.snapshot();
    s.context.showRecovery();
    const { text } = s.dialogs[0];
    const item = failing(1);
    for (const part of [ref(1), 'receipt, pending', 'Failure: rejected. Attempts: 1.', new Date(item.updatedAt).toISOString(), new Date(item.receipt.nextAttemptAt).toISOString(), 'PayPal: SYNTH0CAPTURE01', ref(3), 'recording, pending', 'PayPal: none', 'left as they are: 3.']) assert.ok(text.includes(part), part);
    assert.ok(!text.includes('TOKEN-ALPHA') && !text.includes(ref(2)));
    assert.deepEqual(s.snapshot(), before);
  });

  it('says so when nothing needs attention', async () => {
    const s = await sheet([]);
    for (const fn of ['showRecovery', 'retryStep', 'settleStep']) s.context[fn]();
    assert.deepEqual(s.dialogs.map((d) => d.text), Array(3).fill('Nothing needs attention.'));
  });

  it('retry: makes only the chosen step due now', async () => {
    const s = await sheet([failing(1), failing(2)]);
    const [one, two] = [await s.ledger.get(ref(1)), await s.ledger.get(ref(2))];
    assert.equal(dueStage(two, s.clock.now), null);
    s.answers.push('2', 'YES');
    s.context.retryStep();
    const after = await s.ledger.get(ref(2));
    assert.equal(dueStage(after, s.clock.now), 'receipt');
    assert.deepEqual([after.payment, after.recording, after.receipt.attempts], [two.payment, two.recording, 1]);
    assert.deepEqual(after.audit.at(-1), { at: s.clock.now, event: 'stage-replay-requested', actor: 'owner' });
    assert.deepEqual(await s.ledger.get(ref(1)), one);
    assert.match(s.dialogs.at(-1).text, /^Done/);
  });

  it('settle: shows only the reasons that fit, asks first, and records the time and the reason, never an address', async () => {
    const s = await sheet([failing()]);
    s.answers.push('1', '1', 'YES');
    s.context.settleStep();
    const [, reasons, question] = s.dialogs;
    assert.match(reasons.text, /1\. I sent the receipt myself\n2\. No receipt should be sent\n3\. Another reason/);
    assert.ok(!reasons.text.includes('added the donation'));
    assert.equal(question.buttons, 'YES_NO');
    assert.ok(question.text.includes(ref(1)) && question.text.includes('can’t be undone'));
    const after = await s.ledger.get(ref(1));
    assert.deepEqual(after.audit.at(-1), { at: s.clock.now, event: 'stage-resolved-manually', actor: 'owner', reason: 'receipt-sent-manually' });
    assert.equal(s.sheets.Workflow.data[1][6], 'manual', 'the column people read');
    assert.ok(!JSON.stringify(s.snapshot()).includes('@'));
  });

  it('retry of a step that is already due: only the history changes, and each request is recorded (#238 review)', async () => {
    const s = await sheet([failing(1)]);
    const before = await s.ledger.get(ref(1));
    s.clock.now = before.receipt.nextAttemptAt + MIN;
    for (const n of [1, 2]) {
      s.clock.now += 1000;
      s.answers.push('1', 'YES');
      s.context.retryStep();
      assert.match(s.dialogs.at(-1).text, /^Done/);
      const after = await s.ledger.get(ref(1));
      assert.deepEqual(after.audit.slice(before.audit.length).map((e) => [e.event, e.actor]), Array(n).fill(['stage-replay-requested', 'owner']));
      assert.equal(after.audit.at(-1).at, s.clock.now);
      assert.deepEqual({ ...after, audit: null, version: 0, updatedAt: 0 }, { ...before, audit: null, version: 0, updatedAt: 0 });
      assert.equal(dueStage(after, s.clock.now), 'receipt');
    }
  });
  it('an order PayPal never confirmed: shown with its checks, never offered for retry, and closed after a yes', async () => {
    const s = await sheet([follow(fresh(1), UNCONFIRMED), failing(2)]);
    s.context.showRecovery();
    for (const part of [`1. ${ref(1)}: PayPal order, order-unresolved`, 'Failure: not known. Attempts: 2.', 'Next attempt: none.', 'PayPal: none']) assert.ok(s.dialogs[0].text.includes(part), part);
    s.answers.push('1', 'NO');
    s.context.retryStep();
    assert.ok(s.dialogs.at(-2).text.includes(`1. ${ref(2)}: receipt`) && !s.dialogs.at(-2).text.includes(ref(1)));
    const before = s.snapshot();
    s.answers.push('1', 'NO');
    s.context.settleStep();
    assert.deepEqual(s.snapshot(), before);
    s.answers.push('1', 'YES');
    s.context.settleStep();
    const question = s.dialogs.at(-2);
    assert.equal(question.buttons, 'YES_NO');
    assert.ok(question.text.includes(ref(1)) && question.text.includes('was not charged') && question.text.includes('can’t be undone'));
    assert.match(s.dialogs.at(-1).text, /^Closed/);
    const after = await s.ledger.get(ref(1));
    assert.deepEqual([after.payment.state, dueStage(after, s.clock.now)], ['cancelled', 'recording']);
    assert.deepEqual(after.audit.at(-1), { at: s.clock.now, event: 'payment-cancelled', actor: 'owner' });
  });

  it('says there is nothing to retry when only an unconfirmed order is left', async () => {
    const s = await sheet([follow(fresh(1), UNCONFIRMED)]);
    s.context.retryStep();
    assert.equal(s.dialogs.length, 1);
    assert.match(s.dialogs[0].text, /no step to retry.*settled by hand/);
  });

  it('cancelling, closing or typing anything but a listed number changes nothing', async () => {
    const s = await sheet([failing()]);
    const before = s.snapshot();
    const answers = [[null], [''], ['0'], ['2'], ['1.0'], ['one'], ['01'], ['1', null], ['1', '4'], ['1', 'my own words'], ['1', '1', 'NO'], ['1', '1', null]];
    for (const a of answers) {
      s.answers.push(...a);
      s.context.settleStep();
      assert.equal(s.answers.length, 0, JSON.stringify(a));
      assert.deepEqual(s.snapshot(), before, JSON.stringify(a));
    }
    s.answers.push('1', 'NO');
    s.context.retryStep();
    assert.deepEqual(s.snapshot(), before);
  });

  it('a step that moved on while the dialog was open is refused', async () => {
    const s = await sheet([failing()]);
    s.answers.push('1', '1', 'YES');
    const { shift } = s.answers;
    s.answers.shift = function () {
      if (this.length === 1) assert.equal(s.act({ action: 'resolve', workRef: ref(1), stage: 'receipt', reason: 'other' }).ok, true);
      return shift.call(this);
    };
    s.context.settleStep();
    assert.match(s.dialogs.at(-1).text, /may have moved on/);
    assert.equal((await s.ledger.get(ref(1))).audit.at(-1).reason, 'other');
  });

  it('shows 15 at most and says how many more there are', async () => {
    const s = await sheet(Array.from({ length: 17 }, (_, i) => failing(i + 1)));
    s.context.showRecovery();
    assert.ok(s.dialogs[0].text.includes('15. ') && !s.dialogs[0].text.includes('16. ') && s.dialogs[0].text.includes('And 2 more.'));
    s.answers.push('16');
    s.context.retryStep();
    assert.match(s.dialogs.at(-1).text, /isn’t a number from the list/);
  });
});

describe('Find a donation (T-125)', () => {
  const EMAIL = ['donor', 'example.org'].join('@');
  /** One Donations row for a line, with only the cells the search reads and one that it must never show. */
  const row = (s, cells) => s.context.DONATION_HEADERS.map((h) => cells[h] ?? '');
  async function find(s, typed) {
    s.answers.push(typed);
    s.context.findDonation();
    return s.dialogs.at(-1).text;
  }
  async function filled() {
    const s = await sheet([follow(fresh(1), CASES.finished), follow(fresh(2), [PAID[0]]), failing(3)]);
    const paid = { 'Donation reference': ref(1), 'PayPal transaction ID': 'SYNTH0CAPTURE09', 'Gift Aid declaration': 'GA-0000d00d', Email: EMAIL, Surname: 'Token-Bravo' };
    s.sheets.Donations.data.push(row(s, paid), row(s, paid), row(s, { ...paid, 'Donation reference': '', 'PayPal transaction ID': "'123", 'Gift Aid declaration': '' }));
    s.user.email = OTHER; // looking is allowed
    return s;
  }

  it('by reference, however it was copied: payment, record, receipt and the rows to open, and nothing changes', async () => {
    const s = await filled();
    const before = plain([s.sheets.Workflow.data, s.sheets.Donations.data]);
    for (const typed of [ref(1), `  ${ref(1).toUpperCase()} `, `${ref(1)}-receipt`, `Donation reference: ${ref(1)}.`]) {
      const text = await find(s, typed);
      for (const part of [ref(1), 'Payment: paid, £15.00', 'Record: done', 'Receipt: sent', 'PayPal: SYNTH0CAPTURE01', 'Donations tab: rows 2, 3']) assert.ok(text.includes(part), `${typed}: ${part}`);
      assert.ok(!text.includes(ref(2)) && !text.includes(ref(3)));
    }
    assert.deepEqual(plain([s.sheets.Workflow.data, s.sheets.Donations.data]), before);
    assert.deepEqual(s.logged, []);
  });

  it('by PayPal ID, Gift Aid reference or email, never showing the donor’s details', async () => {
    const s = await filled();
    for (const typed of ['synth0capture09', 'GA-0000D00D', EMAIL.toUpperCase()]) {
      const text = await find(s, typed);
      assert.ok(text.includes(ref(1)), typed);
      assert.ok(!text.toLowerCase().includes(EMAIL) && !text.includes('Token-Bravo'));
    }
    assert.match(await find(s, EMAIL), /^No donation reference\n {3}Donations tab: row 4\n\nDW-/, 'newest first; a hand-typed gift has no reference');
    assert.match(await find(s, '123'), /row 4$/);
    assert.ok((await find(s, 'O-1')).includes(ref(2)), 'the PayPal order ID of an unpaid donation');
  });

  it('says what is not finished', async () => {
    const s = await filled();
    const unpaid = await find(s, ref(2));
    for (const part of ['Payment: not finished (order-created)', 'Receipt: not sent (not-started)', 'Donations tab: no rows']) assert.ok(unpaid.includes(part), part);
    assert.ok((await find(s, ref(3))).includes('Receipt: not sent (pending)'));
  });

  it('nothing typed, something unknown, and a closed box', async () => {
    const s = await filled();
    for (const typed of ['', '  ', ref(9), 'DW-', "'"]) assert.match(await find(s, typed), /^No donation found\./, JSON.stringify(typed));
    const shown = s.dialogs.length;
    s.answers.push(null);
    s.context.findDonation();
    assert.equal(s.dialogs.length, shown + 1, 'only the question');
  });

  it('a Workflow row that can’t be read is named by its number, and a long list is cut', async () => {
    const s = await filled();
    s.sheets.Workflow.data[1][8] = '{"broken":true}';
    const text = await find(s, ref(1));
    assert.ok(text.includes('Workflow row 2 can’t be read.') && text.includes('rows 2, 3'));
    for (let n = 10; n < 30; n++) s.sheets.Donations.data.push(row(s, { 'Donation reference': ref(n), Email: EMAIL }));
    const many = await find(s, EMAIL);
    assert.ok(many.startsWith(ref(29)) && many.endsWith('And 7 older.'), many.slice(-20));
  });
});
