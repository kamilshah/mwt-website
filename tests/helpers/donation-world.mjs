// T-096, T-110: the world around the scheduled run (functions/api/donate/run.ts), for the end-to-end donation tests.
// The real endpoint works against both sandboxed scripts, the encrypted store over a local database, a mocked PayPal and a
// mocked Gmail, with one clock. Synthetic data only.
import assert from 'node:assert/strict';
import { handleRun } from '../../functions/api/donate/run.ts';
import { GMAIL_SEND_URL, GOOGLE_TOKEN_URL } from '../../lib/contact/gmail.ts';
import { signRecord } from '../../lib/contact/sheet.ts';
import { appsScriptLedger } from '../../lib/donation/appsScriptLedger.ts';
import { checkoutDetails, parseCheckoutDetails } from '../../lib/donation/checkoutDetails.ts';
import { donationDetailsStore } from '../../lib/donation/d1Store.ts';
import { declarationRef } from '../../lib/donation/submission.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { DECLARATION_VERSION } from '../../lib/giftaid/declaration.ts';
import { createPayPalClient } from '../../lib/paypal/client.ts';
import funds from '../../content/funds.json' with { type: 'json' };
import { localD1 } from './d1-sqlite.mjs';
import { LEDGER_ENV, loadDonationsScript } from './donations-apps-script.mjs';
import { DONOR } from './donation-fixtures.mjs';
import { ENV as PAYPAL_ENV, captureLogs, fakePayPal } from './fake-paypal.mjs';
import { GIFTAID_URL, loadGiftAidScript } from './giftaid-apps-script.mjs';

export const RUN_URL = 'https://mercywelfaretrust.com/api/donate/run';
export const RUN_SECRET = 'run-'.repeat(10);
export const GA_SECRET = 'test-giftaid-secret';
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const T0 = Date.UTC(2026, 11, 28, 12);
export const FUND = funds.funds[0];
export const LINE = { slug: FUND.slug, name: FUND.name, code: FUND.code, amountPence: 2500, dailyRatePence: null, days: null };
export const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;

/** Everything behind the scheduled run: both scripts, the store, PayPal and Gmail, all stood in for, on one clock. */
export function world() {
  const clock = { now: T0 };
  const script = loadDonationsScript({ clock });
  const ga = loadGiftAidScript({ secret: GA_SECRET, clock });
  script.context.setup();
  const pp = fakePayPal();
  const mail = { sent: [], mode: 'ok', next: [] }; // `next` lists the modes of the next sends, then `mode` applies
  const count = { external: 0 };
  const fetch = async (url, init) => {
    count.external += /script\.google\.com/.test(url) ? 2 : 1; // the scripts answer with a redirect, which counts too
    if (url === GIFTAID_URL) return ga.fetch(url, init);
    if (url === LEDGER_ENV.DONATION_LEDGER_URL) return script.fetch(url, init);
    if (url === GOOGLE_TOKEN_URL) return Response.json({ access_token: 'SYNTHETIC' });
    if (url === GMAIL_SEND_URL) {
      const mode = mail.next.shift() ?? mail.mode;
      if (mode === 'refused') return new Response('', { status: 429 });
      mail.sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
      if (mode === 'lost') throw new Error('connection dropped');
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
  const w = { fetch, clock, fetch, script, ga, pp, mail, env, ledger, store, count, logs: [], start: 0, pick: 0 };
  /** A checkout with its details saved; `events` take the payment further. `first` null: no order was made. */
  w.donation = async (n, events = [], orderId = `ORDER${n}`, first = { type: 'order-created', orderId }, line = LINE, { giftAid = false, donor = DONOR, wording = DECLARATION_VERSION } = {}) => {
    const payloadRef = `DP-${n.toString(16).padStart(16, '0')}`;
    const order = { currency: 'GBP', lines: [line], contributionPence: 50, donationPence: 2500, contributionPercent: 2, totalPence: 2550 };
    const details = checkoutDetails({ submissionId: '', donor: { ...donor, emailUpdates: true, noPost: false }, giftAid }, order, { wording, reference: await declarationRef(ref(n)) });
    assert.equal((await store.save({ workRef: ref(n), payloadRef }, details, clock.now)).status, 'saved');
    const item = [first, ...events].filter(Boolean).reduce((i, e) => applyEvent(i, e, clock.now), newWorkItem({ workRef: ref(n), payloadRef, amountPence: 2550, now: clock.now }));
    await ledger.create(item);
    return item;
  };
  w.paid = (n, line, over) => w.donation(n, [{ type: 'capture-verified', captureId: `SYNTH0CAPTURE${n}0`, amountPence: 2550, currency: 'GBP' }], undefined, undefined, line, over);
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
  /** The emails sent, decoded. */
  w.emails = () =>
    mail.sent.map((raw) => ({
      subject: /^Subject: (.*)$/m.exec(raw)[1],
      to: /^To: (.*)$/m.exec(raw)[1],
      text: [...raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'))[0],
    }));
  /** The Declarations rows, keyed by column name. */
  w.declarations = () => ga.sheetRows.slice(1).map((r) => Object.fromEntries(ga.sheetRows[0].map((h, i) => [h, r[i]])));
  w.gaRows = () => (ga.sheets.Donations?.data ?? [[]]).slice(1).map((r) => Object.fromEntries(ga.sheets.Donations.data[0].map((h, i) => [h, r[i]])));
  w.donationRows = () => script.sheets.Donations.data.slice(1).map((r) => Object.fromEntries(script.sheets.Donations.data[0].map((h, i) => [h, r[i]])));
  w.item = (n) => ledger.get(ref(n));
  w.rows = () => script.sheets.Donations.data.length - 1;
  w.held = async (n) => (await store.read({ workRef: ref(n), payloadRef: `DP-${n.toString(16).padStart(16, '0')}` })).status;
  return w;
}
