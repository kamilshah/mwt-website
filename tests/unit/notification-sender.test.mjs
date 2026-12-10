// T-085 (#142): the NotificationSender contract and its Gmail adapter, with a mocked Gmail API (no network, no
// real email), and the charity-configured email templates. Synthetic data only: addresses are built at run time.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import charity from '../../content/charity.json' with { type: 'json' };
import { GMAIL_SEND_URL, GOOGLE_TOKEN_URL, REFERENCE_HEADER } from '../../lib/contact/gmail.ts';
import { renderContactEmail, renderCopyEmail, COPY_SUBJECT } from '../../lib/contact/emailTemplate.ts';
import { EMAIL_BRAND } from '../../lib/notify/brand.ts';
import { createGmailSender, diagnosticStatus, retryable } from '../../lib/notify/sender.ts';

const at = (local, domain = 'example.org') => [local, domain].join('@');
const SENDER = at('sender', 'charity.example.org');
const OTHER_SENDER = at('platform', 'platform.example.org');
const RECIPIENT = at('recipient');
const REPLY_TO = at('reply');
const GMAIL_ENV = { GMAIL_CLIENT_ID: 'client-id', GMAIL_CLIENT_SECRET: 'client-secret', GMAIL_REFRESH_TOKEN: 'refresh-token' };
const MESSAGE = { to: RECIPIENT, replyTo: REPLY_TO, subject: 'Synthetic subject', html: '<p>Synthetic body</p>', text: 'Synthetic body' };

function decodeRaw(raw) {
  const mime = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const [head] = mime.split('\r\n\r\n');
  return { mime, headers: Object.fromEntries(head.split('\r\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)])) };
}

/**
 * Mock Google: `token` and `send` are either a response ({ status, body }, or { status, throws: true } for a body
 * that is not JSON), an Error to throw, or 'hang' (never answers). Records every request.
 */
function google({ token = { status: 200, body: { access_token: 'access-token' } }, send = { status: 200, body: { id: 'msg-123' } } } = {}) {
  const calls = [];
  const answer = (reply) => {
    if (reply === 'hang') return new Promise(() => {});
    if (reply instanceof Error) return Promise.reject(reply);
    const json = reply.throws
      ? { json: async () => { throw new SyntaxError('Unexpected token'); } }
      : reply.body === undefined ? {} : { json: async () => reply.body };
    return Promise.resolve({ ok: reply.status >= 200 && reply.status < 300, status: reply.status, ...json });
  };
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (url === GOOGLE_TOKEN_URL) return answer(token);
    if (url === GMAIL_SEND_URL) return answer(send);
    throw new Error(`unexpected URL ${url}`);
  };
  fn.calls = calls;
  fn.sends = () => calls.filter((c) => c.url === GMAIL_SEND_URL).map((c) => decodeRaw(JSON.parse(c.init.body).raw));
  return fn;
}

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
});

/** What every result must never contain: message content, recipients or secrets. */
function assertNothingPersonal(result) {
  const json = JSON.stringify(result);
  for (const value of [RECIPIENT, REPLY_TO, SENDER, 'Synthetic', 'access-token', 'refresh-token', 'client-secret']) {
    assert.ok(!json.includes(value), `result must not contain ${value}`);
  }
  // Node's own one-off module-type warning can land in any test; everything else would be ours.
  assert.deepEqual(logs.filter((l) => !l.startsWith('(node:')), [], 'the sender never logs');
}

const sender = (g, extra = {}) => createGmailSender({ from: SENDER, env: GMAIL_ENV, fetch: g, ...extra });

describe('NotificationSender: Gmail adapter (T-085)', () => {
  it('sends as the configured mailbox and returns the Gmail message id', async () => {
    const g = google();
    const result = await sender(g).send(MESSAGE);
    assert.deepEqual(result, { status: 'sent', id: 'msg-123' });
    const [mail] = g.sends();
    assert.equal(mail.headers.From, SENDER);
    assert.equal(mail.headers.To, RECIPIENT);
    assert.equal(mail.headers['Reply-To'], REPLY_TO);
    assert.equal(mail.headers[REFERENCE_HEADER], undefined, 'no reference header unless asked');
    assertNothingPersonal(result);
  });

  it('never lets a caller choose the sender identity', async () => {
    const g = google();
    await sender(g).send({ ...MESSAGE, from: OTHER_SENDER });
    assert.equal(g.sends()[0].headers.From, SENDER);
    assert.ok(!g.sends()[0].mime.includes(OTHER_SENDER));
  });

  it('keeps each environment to its own mailbox and credentials', async () => {
    const trial = google();
    const trialEnv = { GMAIL_CLIENT_ID: 'trial-client', GMAIL_CLIENT_SECRET: 'trial-secret', GMAIL_REFRESH_TOKEN: 'trial-token' };
    const trialSender = at('test-mailbox', 'charity.example.org');
    await createGmailSender({ from: trialSender, env: trialEnv, fetch: trial }).send(MESSAGE);
    assert.equal(trial.sends()[0].headers.From, trialSender);
    const tokenBody = new URLSearchParams(trial.calls[0].init.body);
    assert.equal(tokenBody.get('client_id'), 'trial-client');
    assert.equal(tokenBody.get('refresh_token'), 'trial-token');
  });

  // A 2xx is Gmail's success answer, but without the documented Message resource (its id) acceptance is not
  // established: uncertain, never failed (which a caller could retry) and never silently sent.
  for (const [label, send] of [
    ['no body', { status: 200 }],
    ['an id of the wrong shape', { status: 200, body: { id: 'bad id <x>' } }],
    ['a body that is not JSON', { status: 200, body: undefined, throws: true }],
  ]) {
    it(`is uncertain when Gmail answers 2xx with ${label}`, async () => {
      const g = google({ send });
      const result = await sender(g).send(MESSAGE);
      assert.deepEqual(result, { status: 'uncertain', diagnostic: { stage: 'send', httpStatus: 200 } });
      assert.equal(g.sends().length, 1);
      assert.equal(retryable(result), false);
      assertNothingPersonal(result);
    });
  }

  it('carries a stable reference as a header, and refuses an unsafe one without sending', async () => {
    const g = google();
    await sender(g).send({ ...MESSAGE, reference: 'DW-0123456789abcdef-receipt' });
    assert.equal(g.sends()[0].headers[REFERENCE_HEADER], 'DW-0123456789abcdef-receipt');
    const bad = google();
    const result = await sender(bad).send({ ...MESSAGE, reference: 'x\r\nBcc: someone' });
    assert.deepEqual(result, { status: 'failed', failure: 'rejected', diagnostic: { stage: 'message', httpStatus: null } });
    assert.equal(bad.sends().length, 0);
  });

  it('is misconfigured, and calls nothing, without a sender address or credentials', async () => {
    const expected = { status: 'failed', failure: 'misconfigured', diagnostic: { stage: 'config', httpStatus: null } };
    for (const options of [{ from: undefined }, { from: '' }, { env: { ...GMAIL_ENV, GMAIL_REFRESH_TOKEN: undefined } }]) {
      const g = google();
      assert.deepEqual(await sender(g, options).send(MESSAGE), expected);
      assert.equal(g.calls.length, 0);
    }
  });

  for (const [label, token, failure] of [
    ['a refused refresh token (400)', { status: 400, body: { error: 'invalid_grant' } }, 'misconfigured'],
    ['an unauthorised client (401)', { status: 401 }, 'misconfigured'],
    ['Google overloaded (429)', { status: 429 }, 'unavailable'],
    ['a Google outage (503)', { status: 503 }, 'unavailable'],
    ['a token response without a token', { status: 200, body: {} }, 'invalid-response'],
  ]) {
    it(`fails as "${failure}" on ${label}, without sending`, async () => {
      const g = google({ token });
      const result = await sender(g).send(MESSAGE);
      assert.deepEqual(result, { status: 'failed', failure, diagnostic: { stage: 'token', httpStatus: token.status } });
      assert.equal(g.sends().length, 0);
      assert.equal(diagnosticStatus(result), token.status);
      assertNothingPersonal(result);
    });
  }

  // Definite refusals of the send: Google documents these 4xx answers as refusing the request.
  for (const [status, failure] of [
    [400, 'rejected'],
    [404, 'rejected'],
    [413, 'rejected'],
    [401, 'misconfigured'],
    [403, 'misconfigured'],
    [429, 'unavailable'],
  ]) {
    it(`fails as "${failure}" when Gmail refuses the send with ${status}`, async () => {
      const g = google({ send: { status, body: { error: { message: `about ${RECIPIENT}` } } } });
      const result = await sender(g).send(MESSAGE);
      assert.deepEqual(result, { status: 'failed', failure, diagnostic: { stage: 'send', httpStatus: status } });
      assert.equal(diagnosticStatus(result), status);
      assert.equal(g.sends().length, 1);
      assertNothingPersonal(result);
    });
  }

  // After the send request went out, a 408 or 5xx does not show that Gmail did not accept the message (a 5xx is
  // "an unexpected server error ... while processing the request"): uncertain, never failed.
  for (const status of [408, 500, 502, 503, 504]) {
    it(`is uncertain (not failed) when Gmail answers the send with ${status}`, async () => {
      const g = google({ send: { status, body: { error: { message: `about ${RECIPIENT}` } } } });
      const result = await sender(g).send(MESSAGE);
      assert.deepEqual(result, { status: 'uncertain', diagnostic: { stage: 'send', httpStatus: status } });
      assert.equal(diagnosticStatus(result), status, 'the status is still there for status-only logs');
      assert.equal(retryable(result), false, 'an uncertain send is never retried automatically');
      assert.equal(g.sends().length, 1);
      assertNothingPersonal(result);
    });
  }

  it('fails (not sent) on a 408 or 5xx from the token exchange, which never sends mail', async () => {
    for (const [status, failure] of [[408, 'timeout'], [500, 'unavailable']]) {
      const g = google({ token: { status } });
      const result = await sender(g).send(MESSAGE);
      assert.deepEqual(result, { status: 'failed', failure, diagnostic: { stage: 'token', httpStatus: status } });
      assert.equal(g.sends().length, 0);
      assert.equal(retryable(result), true);
    }
  });

  it('fails (not sent) when Google is unreachable before the message goes out', async () => {
    const result = await sender(google({ token: new Error(`network down for ${RECIPIENT}`) })).send(MESSAGE);
    assert.deepEqual(result, { status: 'failed', failure: 'unavailable', diagnostic: { stage: 'network', httpStatus: null } });
    assert.equal(diagnosticStatus(result), null);
    assert.equal(retryable(result), true, 'nothing went out, so a later attempt cannot duplicate it');
    assertNothingPersonal(result);
  });

  it('fails as "timeout" when the token request times out', async () => {
    const result = await sender(google({ token: 'hang' }), { timeoutMs: 5 }).send(MESSAGE);
    assert.deepEqual(result, { status: 'failed', failure: 'timeout', diagnostic: { stage: 'network', httpStatus: null } });
  });

  it('is uncertain when the send request times out after it was sent', async () => {
    const g = google({ send: 'hang' });
    const result = await sender(g, { timeoutMs: 5 }).send(MESSAGE);
    assert.deepEqual(result, { status: 'uncertain', diagnostic: { stage: 'network', httpStatus: null } });
    assert.equal(g.sends().length, 1, 'the request did go out');
    assert.equal(retryable(result), false);
    assertNothingPersonal(result);
  });

  it('is uncertain when the connection drops during the send request', async () => {
    const result = await sender(google({ send: new Error(`connection reset for ${RECIPIENT}`) })).send(MESSAGE);
    assert.deepEqual(result, { status: 'uncertain', diagnostic: { stage: 'network', httpStatus: null } });
    assert.equal(retryable(result), false);
    assertNothingPersonal(result);
  });

  it('refuses an invalid recipient without calling the send API', async () => {
    const g = google();
    const result = await sender(g).send({ ...MESSAGE, to: `${RECIPIENT}\r\nBcc: ${at('x')}` });
    assert.deepEqual(result, { status: 'failed', failure: 'rejected', diagnostic: { stage: 'message', httpStatus: null } });
    assert.equal(g.sends().length, 0);
    assertNothingPersonal(result);
  });
});

// How a NotificationSender consumer (for example donation receipts) acts on each outcome: it repeats only a
// retryable failure, and stops at an uncertain send for reconciliation, so a message is never sent twice.
describe('NotificationSender consumer retry policy (T-085)', () => {
  /** A caller with an automatic retry budget, as the donation workflow has (lib/donation/workflow.ts). */
  async function sendWithRetries(s, attempts = 3) {
    let result;
    for (let i = 0; i < attempts; i += 1) {
      result = await s.send(MESSAGE);
      if (!retryable(result)) break;
    }
    return result;
  }

  for (const [label, replies, sends, status] of [
    ['a 503 from the send (uncertain)', { send: { status: 503 } }, 1, 'uncertain'],
    ['a 408 from the send (uncertain)', { send: { status: 408 } }, 1, 'uncertain'],
    ['a dropped connection after the send went out (uncertain)', { send: new Error('reset') }, 1, 'uncertain'],
    ['a 2xx without an id (uncertain)', { send: { status: 200 } }, 1, 'uncertain'],
    ['a refused send (400)', { send: { status: 400 } }, 1, 'failed'],
    ['a refused credential (401)', { send: { status: 401 } }, 1, 'failed'],
    ['a sending limit (429)', { send: { status: 429 } }, 3, 'failed'],
    ['a token outage (503), before anything was sent', { token: { status: 503 } }, 0, 'failed'],
    ['Google unreachable before the send', { token: new Error('down') }, 0, 'failed'],
  ]) {
    it(`sends at most once more only when safe: ${label}`, async () => {
      const g = google(replies);
      const result = await sendWithRetries(sender(g));
      assert.equal(result.status, status);
      assert.equal(g.sends().length, sends);
      if (status === 'uncertain') assert.equal(g.sends().length, 1, 'never repeated: the first may have been sent');
    });
  }

  it('retries a token outage until it is sent, sending the message exactly once', async () => {
    let tokenCalls = 0;
    const g = google();
    const flaky = async (url, init) => {
      if (url === GOOGLE_TOKEN_URL && (tokenCalls += 1) === 1) return { ok: false, status: 503 };
      return g(url, init);
    };
    const result = await sendWithRetries(sender(flaky));
    assert.deepEqual(result, { status: 'sent', id: 'msg-123' });
    assert.equal(g.sends().length, 1);
  });
});

describe('charity-configured email templates (T-085)', () => {
  const contact = { title: '', name: 'Synthetic Person', email: REPLY_TO, subject: 'Zakat', message: 'Hello' };

  it("takes the charity's name, website, registration and colours from content/charity.json", () => {
    assert.equal(EMAIL_BRAND.name, charity.name);
    assert.equal(EMAIL_BRAND.url, charity.website.url);
    assert.equal(EMAIL_BRAND.contactEmail, charity.contact.email);
    assert.equal(EMAIL_BRAND.registration, `${charity.registrations[0].label} No. ${charity.registrations[0].number}`);
    assert.deepEqual(EMAIL_BRAND.colours, charity.emailTheme);
    for (const { html, text } of [renderContactEmail(contact), renderCopyEmail(contact, charity.contact.email)]) {
      assert.ok(html.includes(EMAIL_BRAND.footerLine) && text.includes(EMAIL_BRAND.footerLine));
      assert.ok(html.includes(`background:${charity.emailTheme.primary}`));
      assert.ok(html.includes(charity.website.url));
    }
    assert.equal(COPY_SUBJECT, `Your message to ${charity.name}`);
  });

  it("keeps the charity's identity and colours out of the template code", () => {
    const files = ['lib/contact/emailTemplate.ts', ...readdirSync('lib/notify').filter((f) => f.endsWith('.ts')).map((f) => path.join('lib/notify', f))];
    const literals = [
      'Mercy Welfare Trust',
      charity.name,
      charity.registrations[0].number,
      charity.website.displayDomain,
      charity.tagline,
      ...Object.values(charity.emailTheme),
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const literal of literals) assert.ok(!source.toLowerCase().includes(literal.toLowerCase()), `${file} hard-codes "${literal}"`);
    }
  });
});
