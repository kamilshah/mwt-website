// T-108 (#200, REQ-PAY-001): the donation code can be taken out of this site. Nothing in it names this charity or reads
// this site's files, and a made-up charity with another payment provider, another place for its records and no Gift Aid
// runs a whole donation on it. Synthetic data only, no network.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import charity from '../../content/charity.json' with { type: 'json' };
import { MemoryLedger, recordEvent } from '../../lib/donation/ledger.ts';
import { settlePayment } from '../../lib/donation/payment.ts';
import { priceOrder } from '../../lib/donation/pricing.ts';
import { donationRecorder } from '../../lib/donation/recording.ts';
import { sendReceipt } from '../../lib/donation/receipt.ts';
import { runOnce } from '../../lib/donation/run.ts';
import { newWorkItem, workflowComplete } from '../../lib/donation/workflow.ts';
import { DONOR, NO_RATE } from '../helpers/donation-fixtures.mjs';
import { LEDGER_ENV, loadDonationsScript } from '../helpers/donations-apps-script.mjs';

const NOW = Date.UTC(2026, 11, 29, 12);
const REF = 'DW-00000000000000a1';
/** This site's own values for the emails: the one file here that belongs to this charity. */
const OWN = 'lib/notify/brand.ts';
const LIBRARY = ['lib/donation', 'lib/paypal', 'lib/notify'].flatMap((dir) =>
  readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => `${dir}/${f}`),
);
/** The files outside those folders that move with them (docs/DONATION-WORKFLOW.md lists the same ones). */
const SHARED = ['lib/contact/environment.ts', 'lib/contact/gmail.ts', 'lib/contact/sheet.ts', 'lib/giftaid/sheet.ts', 'lib/giftaid/validate.ts'];
const FILES = [...LIBRARY, ...SHARED].filter((f) => f !== OWN);

/** The files that `file` imports. Imports of types from OWN are left out: only their shape is used. */
const importsOf = (file) =>
  [...readFileSync(file, 'utf8').matchAll(/^(import\s+type|import|export|\})[^'\n]*from '([^']+)'/gm)].map(([, start, spec]) => {
    assert.ok(spec.startsWith('.'), `${file} imports ${spec}`);
    const target = path.normalize(path.join(path.dirname(file), spec)).replace(/(\.tsx?)?$/, '.ts');
    return target === OWN && /type/.test(start) ? null : target;
  });

describe('the donation code belongs to no one charity (T-108)', () => {
  it('needs only itself and the shared files listed: no site content or settings, no page and no framework', () => {
    assert.ok(LIBRARY.length > 25 && LIBRARY.includes(OWN));
    const outside = new Set();
    for (const file of FILES) for (const target of importsOf(file).filter(Boolean)) if (!LIBRARY.includes(target) || target === OWN) outside.add(target);
    assert.deepEqual([...outside].sort(), SHARED);
  });

  it('names no charity, number, address or website', () => {
    const own = [charity.name, charity.registrations[0].number, charity.website.displayDomain, charity.contact.email];
    assert.ok(own.every((v) => typeof v === 'string' && v));
    for (const file of FILES) for (const value of own) assert.ok(!readFileSync(file, 'utf8').toLowerCase().includes(value.toLowerCase()), `${file} contains ${value}`);
  });
});

/** Another charity: its own funds, provider, records and look. Nothing is shared with this site. */
function otherCharity() {
  const funds = { funds: [{ slug: 'fund-x', name: 'Fund X', code: 'X1' }] };
  const orders = new Map();
  const calls = { capture: 0 };
  const provider = {
    createOrder: async (workRef, order) => {
      orders.set('OTHER-1', { workRef, pence: order.totalPence, taken: false });
      return { ok: true, value: { orderId: 'OTHER-1' } };
    },
    getOrder: async (id) => ({ ok: true, value: orders.get(id) }),
    captureOrder: async (workRef, id) => {
      calls.capture++;
      orders.get(id).taken = true;
      return { ok: true, value: orders.get(id) };
    },
    assess: (answer, expected) =>
      !answer.taken
        ? { outcome: 'approved' }
        : answer.pence === expected.amountPence && answer.workRef === expected.workRef
          ? { outcome: 'paid', captureId: 'OTHER0PAYMENT0001', amountPence: answer.pence, currency: 'GBP' }
          : { outcome: 'mismatch' },
  };
  const book = new Map();
  const records = {
    record: async (item) => (book.set(item.workRef, item.payment.captureId), { status: 'done', ref: item.workRef }),
    recordUnsuccessful: async () => assert.fail('the donation was paid'),
    lookupRecord: async (item) => (book.has(item.workRef) ? { status: 'done', ref: item.workRef } : { status: 'not-done' }),
  };
  const colours = { primary: '#111111', onPrimary: '#ffffff', surface: '#ffffff', surfaceTint: '#eeeeee', text: '#222222', mutedText: '#555555' };
  const contactEmail = ['hello', 'other.example.org'].join('@');
  const receipt = {
    brand: { name: 'Other Charity', url: 'https://other.example.org', contactEmail, registration: 'Reg X', footerLine: 'Other Charity, Reg X.', colours },
    locale: 'en-GB',
    timeZone: 'Europe/London',
    paymentProvider: 'OtherPay',
    fundNames: new Map(funds.funds.map((f) => [f.slug, f.name])),
  };
  return { funds, provider, calls, records, book, receipt, mail: [] };
}

describe('another charity can use it (T-108)', () => {
  it('a whole donation with its own provider, records and receipt, and no Gift Aid', async () => {
    const c = otherCharity();
    const ledger = new MemoryLedger();
    const priced = priceOrder({ lines: [{ slug: 'fund-x', amountPence: 1500 }], contribution: false }, { onlinePayment: true, minimumGiftGbp: 5, donorContributionPercent: 2 }, c.funds);
    assert.ok(priced.ok);
    await ledger.create(newWorkItem({ workRef: REF, payloadRef: 'DP-00000000000000a1', amountPence: priced.order.totalPence, now: NOW }));
    const { value } = await c.provider.createOrder(REF, priced.order);
    await recordEvent(ledger, REF, { type: 'order-created', orderId: value.orderId }, NOW);

    const settle = () => settlePayment({ ledger, paypal: c.provider, workRef: REF, now: () => NOW, worker: 'W-1', allowCapture: true });
    assert.deepEqual([await settle(), await settle(), c.calls.capture], ['captured', 'captured', 1]);

    const steps = {
      ...c.records,
      lookupReceipt: async () => ({ status: 'failed', failure: 'unavailable' }),
      sendReceipt: (item) =>
        sendReceipt({
          item,
          env: { RECEIPT_MODE: 'live' },
          charity: c.receipt,
          sender: { send: async (m) => (c.mail.push(m), { status: 'sent', id: '18c0ffee00000001' }) },
          payload: { name: 'TOKEN-ALPHA', email: DONOR.email, lines: priced.order.lines.map((l) => ({ ...l, fundSlug: l.slug })), contributionPence: 0, giftAidRef: null },
        }),
    };
    const removed = [];
    const run = () => runOnce({ ledger, steps, removeDetails: async (item) => (removed.push(item.workRef), true), now: NOW + 1000, random: () => 0 });
    assert.deepEqual([(await run()).did.step, (await run()).did.step], ['recording', 'receipt']);

    assert.ok(workflowComplete(await ledger.get(REF)));
    assert.deepEqual([[...c.book], c.mail.length], [[[REF, 'OTHER0PAYMENT0001']], 1]);
    const [{ subject, replyTo, html, text }] = c.mail;
    assert.deepEqual([subject, replyTo], ['Your donation receipt from Other Charity', c.receipt.brand.contactEmail]);
    for (const body of [html, text]) {
      for (const own of ['Fund X', '£15.00', 'OtherPay reference', 'OTHER0PAYMENT0001', 'Other Charity, Reg X.']) assert.ok(body.includes(own), own);
      for (const other of [charity.name, 'PayPal', 'Gift Aid']) assert.ok(!body.includes(other), other);
    }
  });

  it('the Google Sheet records work without a Gift Aid Sheet, and never drop a Gift Aid claim', async () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    script.context.setup();
    const urls = [];
    const fetch = (url, init) => (urls.push(url), script.fetch(url, init));
    const item = { ...newWorkItem({ workRef: REF, payloadRef: 'DP-00000000000000a1', amountPence: 1500, now: NOW }), payment: { state: 'captured', orderId: 'OTHER-1', captureId: 'OTHER0PAYMENT0001' } };
    const details = (claimed) => ({ donor: { ...DONOR, emailUpdates: false, noPost: false }, paymentDate: NOW, lines: [{ slug: 'fund-x', name: 'Fund X', code: 'X1', amountPence: 1500, ...NO_RATE }], contributionPence: 0, giftAid: { claimed, reference: null } });

    assert.deepEqual(donationRecorder(LEDGER_ENV, fetch, { now: () => NOW }), { status: 'off' }, 'a missing Gift Aid setting never switches it off');
    const { recorder } = donationRecorder(LEDGER_ENV, fetch, { now: () => NOW, withGiftAid: false });
    assert.deepEqual(await recorder.record(item, details(true)), { status: 'failed', failure: 'misconfigured' });
    assert.equal(urls.length, 0);

    assert.deepEqual(await recorder.record(item, details(false)), { status: 'done', ref: REF });
    assert.deepEqual(await recorder.lookupRecord(item), { status: 'done', ref: REF });
    assert.deepEqual(await recorder.declarationState(item, 'GA-00000000'), { status: 'failed', failure: 'misconfigured' });
    assert.equal(await recorder.declarationConfirmed(item, 'GA-00000000'), false);
    assert.equal(script.sheets.Donations.data.length, 2);
    assert.deepEqual([...new Set(urls)], [LEDGER_ENV.DONATION_LEDGER_URL]);
  });
});
