// T-089 (#163, T-054): HTML donation receipts and the workflow's receipt step, with a mocked NotificationSender
// (and the Gmail adapter over a mocked Gmail API for the MIME checks). No network, no real email, synthetic data
// only: addresses are built at run time.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import charity from '../../content/charity.json' with { type: 'json' };
import funds from '../../content/funds.json' with { type: 'json' };
import { GMAIL_SEND_URL, GOOGLE_TOKEN_URL, REFERENCE_HEADER } from '../../lib/contact/gmail.ts';
import { DONATION_RECEIPT, EMAIL_BRAND } from '../../lib/notify/brand.ts';
import { createGmailSender } from '../../lib/notify/sender.ts';
import {
  CONTRIBUTION_LABEL,
  ReceiptStepError,
  fundName as fundNameFor,
  receiptEvent,
  receiptKey,
  receiptSubject,
  recipientAllowed,
  recordingSettled,
  renderReceipt as render,
  sendReceipt as send,
} from '../../lib/donation/receipt.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { NO_RATE } from '../helpers/donation-fixtures.mjs';

// The receipt takes the charity's details as a parameter (T-108). These are this site's own, as run.ts passes them.
const RECEIPT_SUBJECT = receiptSubject(EMAIL_BRAND);
const fundName = (slug) => fundNameFor(slug, DONATION_RECEIPT.fundNames);
const renderReceipt = (input, resolveFund) => render(input, DONATION_RECEIPT, resolveFund);
const sendReceipt = (args) => send({ ...args, charity: DONATION_RECEIPT });

const at = (local, domain = 'example.org') => [local, domain].join('@');
const DONOR_EMAIL = at('donor');
const TESTER_EMAIL = at('tester', 'charity.example.org');
const SENDER_EMAIL = at('sender', 'charity.example.org');
const DONOR_NAME = 'Token-Alpha Token-Bravo';
const REF = 'DW-0123456789abcdef';
const CAPTURE = 'CAPTURE0123456789';
const GIFT_AID_REF = 'GA-0a1b2c3d';
const CAPTURED_AT = Date.UTC(2026, 11, 6, 12, 0, 0);
const [FUND_A, FUND_B] = [funds.funds[1], funds.funds[3]];
const LINES = [
  { fundSlug: FUND_A.slug, amountPence: 2500, ...NO_RATE },
  { fundSlug: FUND_B.slug, amountPence: 1000, ...NO_RATE },
];
const PAYLOAD = { name: DONOR_NAME, email: DONOR_EMAIL, lines: LINES, contributionPence: 150, giftAidRef: GIFT_AID_REF };
const TOTAL = 3650;
const TEST_ENV = { RECEIPT_TEST_RECIPIENTS: `${TESTER_EMAIL}, ${DONOR_EMAIL}` };
const LIVE_ENV = { RECEIPT_MODE: 'live' };

/** A work item whose payment is captured and whose recording is done: the receipt is due (pending). */
function dueItem(amountPence = TOTAL) {
  const t = CAPTURED_AT;
  let item = newWorkItem({ workRef: REF, amountPence, payloadRef: 'P-1', now: t - 3000 });
  item = applyEvent(item, { type: 'order-created', orderId: 'ORDER-1' }, t - 2000);
  item = applyEvent(item, { type: 'capture-requested' }, t - 1000);
  item = applyEvent(item, { type: 'capture-verified', captureId: CAPTURE, amountPence, currency: 'GBP' }, t);
  item = applyEvent(item, { type: 'stage-started', stage: 'recording' }, t + 1000);
  return applyEvent(item, { type: 'stage-done', stage: 'recording', ref: `${REF}-record` }, t + 2000);
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** A mock NotificationSender that records messages and answers with `result` (or throws it if it's an Error). */
function mockSender(result = { status: 'sent', id: '18c0ffee00000001' }) {
  const messages = [];
  return {
    messages,
    async send(message) {
      messages.push(message);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

const formatGbp = (p) => new Intl.NumberFormat(charity.locale, { style: 'currency', currency: 'GBP' }).format(p / 100);

let logs;
const originals = {};
beforeEach(() => {
  logs = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    originals[level] = console[level];
    console[level] = (...args) => logs.push(args.map(String).join(' '));
  }
});
afterEach(() => {
  for (const level of Object.keys(originals)) console[level] = originals[level];
  // Node's own one-off module-type warning can land in any test; everything else would be ours.
  const ours = logs.filter((l) => !l.startsWith('(node:'));
  assert.deepEqual(ours, [], 'the receipt code never logs');
  const all = logs.join('\n');
  for (const value of [DONOR_NAME, DONOR_EMAIL, TESTER_EMAIL, CAPTURE, GIFT_AID_REF]) assert.ok(!all.includes(value), `no ${value} in logs`);
});

const input = (overrides = {}) => ({
  workRef: REF,
  donorName: DONOR_NAME,
  lines: LINES,
  contributionPence: 150,
  date: new Date(CAPTURED_AT),
  captureId: CAPTURE,
  giftAidRef: GIFT_AID_REF,
  ...overrides,
});

describe('receipt content (T-089)', () => {
  it('lists each fund, the contribution, the total, the date and every reference, exactly', () => {
    const r = renderReceipt(input());
    assert.equal(r.totalPence, TOTAL);
    assert.equal(r.subject, `Your donation receipt from ${charity.name}`);
    assert.equal(
      r.text,
      [
        `${charity.name}: donation receipt`,
        '',
        `Dear ${DONOR_NAME},`,
        '',
        `Thank you for your donation to ${charity.name}. This email is your receipt.`,
        '',
        'Your donation:',
        `${FUND_A.name}: £25.00`,
        `${FUND_B.name}: £10.00`,
        'Your contribution to processing costs: £1.50',
        'Total: £36.50',
        '',
        'Details:',
        `Donation reference: ${REF}`,
        'Date: 6 December 2026',
        `PayPal reference: ${CAPTURE}`,
        `Gift Aid reference: ${GIFT_AID_REF}`,
        '',
        `If you have a question about this donation, reply to this email or write to ${charity.contact.email}.`,
        '',
        `${charity.name}, ${charity.registrations[0].label} No. ${charity.registrations[0].number}. ${charity.website.url}`,
      ].join('\n'),
    );
    for (const piece of [FUND_A.name, FUND_B.name, '£25.00', '£10.00', '£1.50', '£36.50', '6 December 2026', CAPTURE, GIFT_AID_REF, REF, charity.contact.email]) {
      assert.ok(r.html.includes(piece), `HTML shows ${piece}`);
    }
    assert.equal(formatGbp(TOTAL), '£36.50');
  });

  it("labels the contribution as the donor's contribution to processing costs, never as PayPal's fee", () => {
    const r = renderReceipt(input());
    assert.equal(CONTRIBUTION_LABEL, 'Your contribution to processing costs');
    assert.ok(r.html.includes(CONTRIBUTION_LABEL));
    assert.ok(!/paypal('|’)?s? fee|processing fee|fee/i.test(r.text.replace(CONTRIBUTION_LABEL, '')), 'no fee wording');
  });

  it('leaves the contribution line out when the donor added none', () => {
    const r = renderReceipt(input({ contributionPence: 0 }));
    assert.equal(r.totalPence, 3500);
    assert.ok(!r.text.includes(CONTRIBUTION_LABEL) && !r.html.includes(CONTRIBUTION_LABEL));
    assert.ok(r.text.includes('Total: £35.00'));
  });

  it('shows the Gift Aid reference only when there is one', () => {
    assert.ok(renderReceipt(input()).text.includes(`Gift Aid reference: ${GIFT_AID_REF}`));
    for (const giftAidRef of [null, '']) {
      const r = renderReceipt(input({ giftAidRef }));
      assert.ok(!r.text.includes('Gift Aid') && !r.html.includes('Gift Aid'));
    }
  });

  it('greets by name only when there is one', () => {
    const r = renderReceipt(input({ donorName: '  ' }));
    assert.ok(!r.text.includes('Dear') && !r.html.includes('Dear'));
  });

  it('escapes hostile donor names, fund names and references', () => {
    const hostile = `<script>alert("x")</script> & 'quotes' <img src=x onerror=alert(1)>`;
    const r = renderReceipt(input({ donorName: hostile, captureId: `<b>${CAPTURE}</b>`, giftAidRef: '"><svg onload=1>' }), () => hostile);
    assert.ok(!r.html.includes('<script>') && !r.html.includes('<img') && !r.html.includes('<svg') && !r.html.includes('<b>'));
    assert.ok(r.html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quotes&#39; &lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(r.html.includes('&quot;&gt;&lt;svg onload=1&gt;'));
    const lineBreak = renderReceipt(input({ donorName: `A\r\nBcc: ${DONOR_EMAIL}` }));
    assert.ok(lineBreak.text.includes(`Dear A Bcc: ${DONOR_EMAIL},`), 'names stay on one line');
  });

  it('is accessible: language, title, heading, captions and header cells', () => {
    const { html } = renderReceipt(input());
    assert.match(html, new RegExp(`<html lang="${charity.locale}">`));
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.equal((html.match(/<h1[ >]/g) ?? []).length, 1);
    assert.ok(html.includes('<caption') && html.includes('scope="col"') && html.includes('scope="row"'));
    assert.ok(html.includes('<thead>') && html.includes('<tfoot>'));
    assert.ok(html.includes(`background:${charity.emailTheme.primary}`));
  });

  it('has no images, scripts, styles sheets, PDFs or links to them', () => {
    const { html, text } = renderReceipt(input());
    for (const body of [html, text]) {
      assert.ok(!/<img|<script|<link|<iframe|<object|<embed|src=|\.pdf|application\/pdf|attachment/i.test(body));
      assert.deepEqual([...body.matchAll(/https?:\/\/[^\s"<]+/g)].map((m) => m[0]), [charity.website.url], 'only the charity website, as text');
    }
  });

  it('shows the stored days and rate of a daily-rate line, whatever the rate is today (T-111, #180)', () => {
    const fund = funds.funds.find((f) => f.dailyRateGbp);
    const dailyLine = (dailyRatePence, days) => ({ fundSlug: fund.slug, amountPence: dailyRatePence * days, dailyRatePence, days });
    const stored = fund.dailyRateGbp * 100 + 50;
    const many = renderReceipt(input({ lines: [dailyLine(stored, 30), LINES[0]] }));
    const label = `${fund.name} (30 days at ${formatGbp(stored)} a day)`;
    assert.ok(many.text.includes(`${label}: ${formatGbp(stored * 30)}\n${FUND_A.name}: ${formatGbp(2500)}\n`));
    assert.ok(many.html.includes(`>${label}</td>`));
    assert.ok(renderReceipt(input({ lines: [dailyLine(stored, 1)] })).text.includes(`(1 day at ${formatGbp(stored)} a day)`));
    for (const bad of [{ days: 29 }, { days: null }, { dailyRatePence: null }, { dailyRatePence: stored * 60, days: 0.5 }])
      assert.throws(() => renderReceipt(input({ lines: [{ ...dailyLine(stored, 30), ...bad }] })), /invalid daily rate/);
  });

  it('refuses unknown funds and bad amounts', () => {
    assert.throws(() => renderReceipt(input({ lines: [{ fundSlug: 'not-a-fund', amountPence: 100, ...NO_RATE }] })), /unknown fund/);
    assert.throws(() => renderReceipt(input({ lines: [] })), /no fund lines/);
    assert.throws(() => renderReceipt(input({ lines: [{ fundSlug: FUND_A.slug, amountPence: 0, ...NO_RATE }] })), /invalid amount/);
    assert.throws(() => renderReceipt(input({ lines: [{ fundSlug: FUND_A.slug, amountPence: 1.5, ...NO_RATE }] })), /invalid amount/);
    assert.throws(() => renderReceipt(input({ contributionPence: -1 })), /invalid contribution/);
    assert.equal(fundName(FUND_A.slug), FUND_A.name);
  });

  it("keeps the charity's identity and colours out of the receipt code", () => {
    const source = readFileSync('lib/donation/receipt.ts', 'utf8').toLowerCase();
    for (const literal of ['Mercy Welfare Trust', charity.name, charity.registrations[0].number, charity.website.displayDomain, charity.contact.email, ...Object.values(charity.emailTheme)]) {
      assert.ok(!source.includes(literal.toLowerCase()), `receipt.ts hard-codes "${literal}"`);
    }
    assert.ok(EMAIL_BRAND.name === charity.name);
  });
});

describe('receipt step (T-089)', () => {
  it('sends to the donor from the configured sender with the stable reference, and reports done with the message id', async () => {
    const sender = mockSender({ status: 'sent', id: '18c0ffee00000001' });
    const outcome = await sendReceipt({ item: dueItem(), payload: PAYLOAD, sender, env: LIVE_ENV });
    assert.deepEqual(outcome, { status: 'done', ref: '18c0ffee00000001' });
    assert.equal(sender.messages.length, 1);
    const [m] = sender.messages;
    assert.equal(m.to, DONOR_EMAIL);
    assert.equal(m.replyTo, charity.contact.email);
    assert.equal(m.subject, RECEIPT_SUBJECT);
    assert.equal(m.reference, `${REF}-receipt`);
    assert.equal(m.reference, receiptKey(REF));
    assert.ok(!('from' in m), 'the sender, not the step, decides the sender identity');
    assert.deepEqual(receiptEvent(outcome), { type: 'stage-done', stage: 'receipt', ref: '18c0ffee00000001' });
  });

  it('uses the reference as the receipt ref when the provider returned no id', async () => {
    const outcome = await sendReceipt({ item: dueItem(), payload: PAYLOAD, sender: mockSender({ status: 'sent', id: null }), env: LIVE_ENV });
    assert.deepEqual(outcome, { status: 'done', ref: `${REF}-receipt` });
  });

  it('uses the same idempotency reference on a repeated send, and never re-sends a receipt already sent', async () => {
    const sender = mockSender();
    const item = dueItem();
    await sendReceipt({ item, payload: PAYLOAD, sender, env: LIVE_ENV });
    const started = applyEvent(item, { type: 'stage-started', stage: 'receipt' }, CAPTURED_AT + 3000);
    await sendReceipt({ item: started, payload: PAYLOAD, sender, env: LIVE_ENV });
    assert.deepEqual(sender.messages.map((m) => m.reference), [`${REF}-receipt`, `${REF}-receipt`]);
    assert.equal(sender.messages[0].html, sender.messages[1].html, 'the same receipt');

    const done = applyEvent(started, { type: 'stage-done', stage: 'receipt', ref: '18c0ffee00000001' }, CAPTURED_AT + 4000);
    const again = mockSender();
    assert.deepEqual(await sendReceipt({ item: done, payload: PAYLOAD, sender: again, env: LIVE_ENV }), { status: 'done', ref: '18c0ffee00000001' });
    assert.equal(again.messages.length, 0);
  });

  it('is uncertain when the send times out after Gmail accepted the request, and records that without touching the payment', async () => {
    const calls = [];
    const fetch = async (url, init) => {
      calls.push(url);
      if (url === GOOGLE_TOKEN_URL) return { ok: true, status: 200, json: async () => ({ access_token: 'access-token' }) };
      if (url === GMAIL_SEND_URL) return new Promise(() => {}); // accepted, but the answer never arrives
      throw new Error('unexpected URL');
    };
    const sender = createGmailSender({ from: SENDER_EMAIL, env: { GMAIL_CLIENT_ID: 'c', GMAIL_CLIENT_SECRET: 's', GMAIL_REFRESH_TOKEN: 'r' }, fetch, timeoutMs: 5 });
    const item = applyEvent(dueItem(), { type: 'stage-started', stage: 'receipt' }, CAPTURED_AT + 3000);
    const outcome = await sendReceipt({ item, payload: PAYLOAD, sender, env: LIVE_ENV });
    assert.deepEqual(outcome, { status: 'uncertain' });
    assert.deepEqual(calls, [GOOGLE_TOKEN_URL, GMAIL_SEND_URL]);
    const after = applyEvent(item, receiptEvent(outcome), CAPTURED_AT + 4000);
    assert.equal(after.receipt.state, 'uncertain');
    assert.deepEqual(after.payment, item.payment);
    assert.equal(after.payment.state, 'captured');
  });

  it('does not send again while an earlier send is uncertain', async () => {
    let item = applyEvent(dueItem(), { type: 'stage-started', stage: 'receipt' }, CAPTURED_AT + 3000);
    item = applyEvent(item, { type: 'stage-uncertain', stage: 'receipt' }, CAPTURED_AT + 4000);
    const sender = mockSender();
    assert.deepEqual(await sendReceipt({ item, payload: PAYLOAD, sender, env: LIVE_ENV }), { status: 'uncertain' });
    assert.equal(sender.messages.length, 0);
  });

  it('reports a failed send with its category, so the workflow retries the receipt only', async () => {
    for (const failure of ['timeout', 'unavailable', 'rejected', 'invalid-response', 'misconfigured']) {
      const item = applyEvent(dueItem(), { type: 'stage-started', stage: 'receipt' }, CAPTURED_AT + 3000);
      const outcome = await sendReceipt({ item, payload: PAYLOAD, sender: mockSender({ status: 'failed', failure, diagnostic: { stage: 'send', httpStatus: 500 } }), env: LIVE_ENV });
      assert.deepEqual(outcome, { status: 'failed', failure });
      const after = applyEvent(item, receiptEvent(outcome), CAPTURED_AT + 4000);
      assert.equal(after.receipt.state, 'pending');
      assert.equal(after.receipt.lastFailure, failure);
      assert.equal(after.receipt.attempts, 1);
      assert.deepEqual(after.payment, item.payment, 'the payment stays captured');
      assert.equal(after.recording.state, 'done');
    }
  });

  it('counts a sender that throws as uncertain, never as failed', async () => {
    const outcome = await sendReceipt({ item: dueItem(), payload: PAYLOAD, sender: mockSender(new Error(`boom ${DONOR_EMAIL}`)), env: LIVE_ENV });
    assert.deepEqual(outcome, { status: 'uncertain' });
  });

  it('never changes the work item or its payment state', async () => {
    const item = deepFreeze(dueItem());
    const before = structuredClone(item);
    for (const sender of [mockSender(), mockSender({ status: 'uncertain', diagnostic: { stage: 'network', httpStatus: null } })]) {
      await sendReceipt({ item, payload: PAYLOAD, sender, env: LIVE_ENV });
    }
    await sendReceipt({ item, payload: PAYLOAD, sender: mockSender(), env: {} });
    assert.deepEqual(item, before);
    for (const outcome of [{ status: 'done', ref: 'x' }, { status: 'failed', failure: 'rejected' }, { status: 'uncertain' }]) {
      const event = receiptEvent(outcome);
      assert.equal(event.stage, 'receipt');
      assert.ok(!('captureId' in event) && !event.type.startsWith('payment') && !event.type.startsWith('capture'));
    }
  });

  it('refuses to run before the payment is captured or when the receipt is not due', async () => {
    const pending = newWorkItem({ workRef: REF, amountPence: TOTAL, payloadRef: null, now: 0 });
    const sender = mockSender();
    await assert.rejects(sendReceipt({ item: pending, payload: PAYLOAD, sender, env: LIVE_ENV }), ReceiptStepError);
    // Recording settled, but the receipt stage itself is not due (forged state): a caller error.
    const notDue = { ...dueItem(), receipt: { ...dueItem().receipt, state: 'not-started' } };
    await assert.rejects(sendReceipt({ item: notDue, payload: PAYLOAD, sender, env: LIVE_ENV }), ReceiptStepError);
    assert.equal(sender.messages.length, 0);
  });

  it('refuses, without sending, lines that do not add up to the verified payment or name an unknown fund', async () => {
    const sender = mockSender();
    assert.deepEqual(await sendReceipt({ item: dueItem(TOTAL + 1), payload: PAYLOAD, sender, env: LIVE_ENV }), { status: 'failed', failure: 'rejected' });
    const unknown = { ...PAYLOAD, lines: [{ fundSlug: 'not-a-fund', amountPence: 3500, ...NO_RATE }] };
    assert.deepEqual(await sendReceipt({ item: dueItem(), payload: unknown, sender, env: LIVE_ENV }), { status: 'failed', failure: 'rejected' });
    assert.equal(sender.messages.length, 0);
  });

  it('puts no PDF, attachment or remote resource anywhere in the MIME message', async () => {
    const sends = [];
    const fetch = async (url, init) => {
      if (url === GOOGLE_TOKEN_URL) return { ok: true, status: 200, json: async () => ({ access_token: 'access-token' }) };
      sends.push(JSON.parse(init.body).raw);
      return { ok: true, status: 200, json: async () => ({ id: '18c0ffee00000009' }) };
    };
    const sender = createGmailSender({ from: SENDER_EMAIL, env: { GMAIL_CLIENT_ID: 'c', GMAIL_CLIENT_SECRET: 's', GMAIL_REFRESH_TOKEN: 'r' }, fetch });
    assert.deepEqual(await sendReceipt({ item: dueItem(), payload: PAYLOAD, sender, env: LIVE_ENV }), { status: 'done', ref: '18c0ffee00000009' });
    const mime = Buffer.from(sends[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const decoded = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) => Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8'));
    assert.deepEqual([...mime.matchAll(/^Content-Type: ([^;\r\n]+)/gm)].map((m) => m[1]), ['multipart/alternative', 'text/plain', 'text/html']);
    for (const part of [mime, ...decoded]) {
      assert.ok(!/pdf|attachment|Content-Disposition|<img|<script|<link|src=/i.test(part));
    }
    assert.ok(mime.includes(`${REFERENCE_HEADER}: ${REF}-receipt`));
    assert.ok(decoded[1].includes(FUND_A.name), 'the HTML part is the receipt');
  });
});

describe('trial restriction (T-089)', () => {
  it('is restricted by default: a donor not on the test list is refused without sending', async () => {
    for (const env of [{}, { RECEIPT_MODE: '' }, { RECEIPT_MODE: 'LIVE' }, { RECEIPT_MODE: 'true' }, { RECEIPT_MODE: 'live ' }, { RECEIPT_TEST_RECIPIENTS: TESTER_EMAIL }]) {
      const sender = mockSender();
      assert.deepEqual(await sendReceipt({ item: dueItem(), payload: PAYLOAD, sender, env }), { status: 'failed', failure: 'rejected' }, JSON.stringify(Object.keys(env)));
      assert.equal(sender.messages.length, 0);
    }
  });

  it('sends to a listed test recipient, marked as a test', async () => {
    const sender = mockSender();
    const payload = { ...PAYLOAD, email: ` ${TESTER_EMAIL.toUpperCase()} ` };
    assert.deepEqual(await sendReceipt({ item: dueItem(), payload, sender, env: TEST_ENV }), { status: 'done', ref: '18c0ffee00000001' });
    assert.equal(sender.messages[0].to, TESTER_EMAIL.toUpperCase());
    assert.equal(sender.messages[0].subject, `[TEST] ${RECEIPT_SUBJECT}`);
  });

  it('checks the list exactly, item by item', () => {
    assert.ok(recipientAllowed(TESTER_EMAIL, TEST_ENV));
    assert.ok(!recipientAllowed(at('someone-else'), TEST_ENV));
    assert.ok(!recipientAllowed(at('tester', 'charity.example.org.evil'), TEST_ENV));
    assert.ok(!recipientAllowed('', { RECEIPT_TEST_RECIPIENTS: ' , ,' }));
    assert.ok(recipientAllowed(at('anyone'), LIVE_ENV), 'live mode needs the owner’s approval to be set');
  });
});

describe('receipt only after the donation is recorded (T-089)', () => {
  // Fixture references in the stricter formats used by the workflow on main and #169: stage refs are a work
  // reference with a lowercase suffix or 16 hex characters; capture ids are 10 to 32 upper-case letters and digits.
  const RECORD_REF = `${REF}-record`;
  const MESSAGE_ID = '18c0ffee12345678';
  const STRICT_CAPTURE = 'CAPTURE0123456789';
  const t = CAPTURED_AT;

  /** Payment captured; the recording stage is pending (first attempt due) and the receipt not started. */
  function capturedItem() {
    let item = newWorkItem({ workRef: REF, amountPence: TOTAL, payloadRef: 'P-1', now: t - 3000 });
    item = applyEvent(item, { type: 'order-created', orderId: 'ORDER-1' }, t - 2000);
    item = applyEvent(item, { type: 'capture-requested' }, t - 1000);
    return applyEvent(item, { type: 'capture-verified', captureId: STRICT_CAPTURE, amountPence: TOTAL, currency: 'GBP' }, t);
  }
  const started = (item) => applyEvent(item, { type: 'stage-started', stage: 'recording' }, t + 1000);
  /** Forces the receipt stage to look due, so the test shows sendReceipt itself checks the recording. */
  const receiptLooksDue = (item) => ({ ...item, receipt: { ...item.receipt, state: 'pending', nextAttemptAt: t } });

  const notSettled = {
    'pending (first attempt)': () => capturedItem(),
    'in-progress': () => started(capturedItem()),
    'failed and waiting to retry (pending after failures)': () => applyEvent(started(capturedItem()), { type: 'stage-failed', stage: 'recording', failure: 'unavailable' }, t + 2000),
    uncertain: () => applyEvent(started(capturedItem()), { type: 'stage-uncertain', stage: 'recording' }, t + 2000),
    'not-started': () => ({ ...capturedItem(), recording: { ...capturedItem().recording, state: 'not-started' } }),
    missing: () => {
      const item = { ...capturedItem() };
      delete item.recording;
      return item;
    },
    null: () => ({ ...capturedItem(), recording: null }),
    'state missing': () => ({ ...capturedItem(), recording: { attempts: 0, nextAttemptAt: null, lastFailure: null, ref: null } }),
    'unknown state': () => ({ ...capturedItem(), recording: { ...capturedItem().recording, state: 'recorded' } }),
    'non-string state': () => ({ ...capturedItem(), recording: { ...capturedItem().recording, state: ['done'] } }),
    'state with different case': () => ({ ...capturedItem(), recording: { ...capturedItem().recording, state: 'DONE' } }),
  };

  for (const [name, build] of Object.entries(notSettled)) {
    it(`refuses, without calling the sender, while the recording is ${name}`, async () => {
      for (const item of [build(), receiptLooksDue(build())]) {
        deepFreeze(item);
        const before = structuredClone(item);
        let calls = 0;
        const spy = { send: async () => (calls++, { status: 'sent', id: MESSAGE_ID }) };
        for (const env of [LIVE_ENV, TEST_ENV, {}]) {
          const outcome = await sendReceipt({ item, payload: PAYLOAD, sender: spy, env });
          assert.deepEqual(outcome, { status: 'not-ready' });
          assert.equal(receiptEvent(outcome), null, 'nothing to record: no failed attempt, no uncertain receipt');
        }
        assert.equal(calls, 0, 'the sender is never invoked');
        assert.deepEqual(item, before, 'the work item and its payment are unchanged');
        assert.equal(item.payment.state, 'captured');
      }
    });
  }

  it('a refusal leaves the receipt stage as it was: no attempt counted, no retry scheduled', () => {
    const item = applyEvent(started(capturedItem()), { type: 'stage-failed', stage: 'recording', failure: 'unavailable' }, t + 2000);
    assert.equal(item.recording.state, 'pending');
    assert.equal(item.recording.attempts, 1);
    assert.equal(item.receipt.state, 'not-started');
    assert.equal(item.receipt.attempts, 0);
  });

  it('sends once the recording is done', async () => {
    const item = applyEvent(started(capturedItem()), { type: 'stage-done', stage: 'recording', ref: RECORD_REF }, t + 2000);
    assert.equal(item.receipt.state, 'pending');
    const sender = mockSender({ status: 'sent', id: MESSAGE_ID });
    const outcome = await sendReceipt({ item, payload: PAYLOAD, sender, env: LIVE_ENV });
    assert.deepEqual(outcome, { status: 'done', ref: MESSAGE_ID });
    assert.equal(sender.messages.length, 1);
    assert.ok(sender.messages[0].text.includes(`PayPal reference: ${STRICT_CAPTURE}`));
    assert.deepEqual(receiptEvent(outcome), { type: 'stage-done', stage: 'receipt', ref: MESSAGE_ID });
  });

  it('sends once the owner has resolved the recording manually', async () => {
    let item = applyEvent(started(capturedItem()), { type: 'stage-failed', stage: 'recording', failure: 'rejected' }, t + 2000);
    item = applyEvent(item, { type: 'stage-resolved-manually', stage: 'recording' }, t + 3000, 'owner');
    assert.equal(item.recording.state, 'manual');
    assert.equal(item.receipt.state, 'pending');
    const sender = mockSender({ status: 'sent', id: MESSAGE_ID });
    assert.deepEqual(await sendReceipt({ item, payload: PAYLOAD, sender, env: TEST_ENV }), { status: 'done', ref: MESSAGE_ID });
    assert.equal(sender.messages.length, 1);
    assert.equal(sender.messages[0].subject, `[TEST] ${RECEIPT_SUBJECT}`, 'still restricted by default');
  });

  it('checks the recording before anything else that could send, including in restricted mode', async () => {
    const item = receiptLooksDue(capturedItem());
    const sender = mockSender();
    const payload = { ...PAYLOAD, email: TESTER_EMAIL };
    assert.deepEqual(await sendReceipt({ item, payload, sender, env: TEST_ENV }), { status: 'not-ready' });
    assert.equal(sender.messages.length, 0);
  });

  it('recordingSettled accepts only done and manual', () => {
    const base = capturedItem();
    for (const state of ['done', 'manual']) assert.ok(recordingSettled({ ...base, recording: { ...base.recording, state } }), state);
    for (const state of ['not-started', 'pending', 'in-progress', 'uncertain', '', 'Done', undefined, null, 1]) {
      assert.ok(!recordingSettled({ ...base, recording: { ...base.recording, state } }), String(state));
    }
    assert.ok(!recordingSettled({ ...base, recording: undefined }));
    assert.ok(!recordingSettled({ ...base, recording: 'done' }));
  });
});
