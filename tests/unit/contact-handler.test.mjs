// REQ-CORE-INFO-001: server-side validation, internal submission, HTML escaping and zero PII in logs
// for the Cloudflare Pages Function at functions/api/contact.ts.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { handleContact } from '../../functions/api/contact.ts';
import { escapeHtml, renderContactEmail } from '../../lib/contact/emailTemplate.ts';
import { base64Url, buildMimeMessage, headerValue } from '../../lib/contact/gmail.ts';
import { resetOpsThrottle } from '../../lib/contact/opsEvent.ts';
import { rateLimitDb, rateLimitEnv } from '../helpers/d1-rate-limits.mjs';

const ORIGIN = 'https://mercywelfaretrust.com';
// Synthetic values only, assembled at runtime (no real person, no literal address in the repo).
const VISITOR_EMAIL = ['visitor', 'example.org'].join('@');
const INBOX = ['inbox', 'example.net'].join('@');
const SENDER = ['website', 'example.net'].join('@');
const VALID = {
  title: 'Dr',
  name: 'A Visitor',
  email: VISITOR_EMAIL,
  subject: 'Gift Aid',
  message: 'A question about <b>Gift Aid</b> & "receipts".',
  verify: '28',
  // T-045: every submission carries a Turnstile token, checked with Cloudflare before anything else happens.
  turnstileToken: 'token-ok',
};
const ENV = {
  CONTACT_TO_EMAIL: INBOX,
  CONTACT_FROM_EMAIL: SENDER,
  GMAIL_CLIENT_ID: 'client-id',
  GMAIL_CLIENT_SECRET: 'client-secret',
  GMAIL_REFRESH_TOKEN: 'refresh-token',
  TURNSTILE_SECRET_KEY: 'ts-secret',
};
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

/** Decodes the Gmail API `raw` value into headers and the decoded text and HTML parts. */
function decodeRaw(raw) {
  const mime = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const [head] = mime.split('\r\n\r\n');
  const headers = Object.fromEntries(head.split('\r\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]));
  const parts = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) =>
    Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8'),
  );
  return { mime, headers, text: parts[0], html: parts[1] };
}

function request(body, { origin = ORIGIN, type = 'application/json', method = 'POST' } = {}) {
  const headers = { 'content-type': type };
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}/api/contact`, {
    method,
    headers,
    body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Google: token exchange, then Gmail send (and the Turnstile check when used). Records Gmail sends only. */
function fakeFetch(status = 200, { tokenStatus = 200, turnstileSuccess = true } = {}) {
  const calls = [];
  const all = [];
  const fn = async (url, init) => {
    all.push({ url, init });
    if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: turnstileSuccess }) };
    if (url === TOKEN_URL) {
      const ok = tokenStatus === 200;
      return { ok, status: tokenStatus, json: async () => (ok ? { access_token: 'access-token' } : { error: 'invalid_grant' }) };
    }
    const payload = JSON.parse(init.body);
    calls.push({ url, init, payload, email: decodeRaw(payload.raw) });
    // A 2xx carries Gmail's documented Message resource with its id (T-085: without it the send is uncertain).
    const ok = status >= 200 && status < 300;
    return { ok, status, json: async () => (ok ? { id: 'msg-1' } : { error: { code: status } }) };
  };
  fn.calls = calls;
  fn.all = all;
  return fn;
}

// Capture everything written to the console during each test.
let logs;
const originals = {};
beforeEach(() => {
  resetOpsThrottle();
  logs = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    originals[level] = console[level];
    console[level] = (...args) => logs.push(args.map(String).join(' '));
  }
});
afterEach(() => {
  for (const level of Object.keys(originals)) console[level] = originals[level];
});

function assertNoPiiLogged() {
  const all = logs.join('\n');
  for (const value of [VALID.name, VISITOR_EMAIL, 'Gift Aid</b>', 'receipts', INBOX, SENDER, 'client-secret', 'refresh-token', 'access-token']) {
    assert.ok(!all.includes(value), `log must not contain "${value}"`);
  }
}

describe('POST /api/contact', () => {
  it('validates, then sends one internal email via the Gmail API with the visitor as reply-to', async () => {
    const send = fakeFetch(200);
    const res = await handleContact(request(VALID), ENV, send);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    // T-045: Cloudflare checks the token first; only then does the Gmail token exchange happen.
    assert.equal(send.all[0].url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const token = new URLSearchParams(send.all[1].init.body);
    assert.equal(send.all[1].url, TOKEN_URL);
    assert.equal(token.get('grant_type'), 'refresh_token');
    assert.equal(token.get('refresh_token'), 'refresh-token');
    assert.equal(token.get('client_id'), 'client-id');
    assert.equal(send.calls.length, 1);
    const { url, init, email } = send.calls[0];
    assert.equal(url, SEND_URL);
    assert.equal(init.headers.Authorization, 'Bearer access-token');
    assert.equal(email.headers.To, INBOX);
    assert.equal(email.headers.From, SENDER);
    assert.equal(email.headers['Reply-To'], VISITOR_EMAIL);
    assert.equal(email.headers.Subject, 'Website enquiry: Gift Aid');
    assert.match(email.headers['Content-Type'], /^multipart\/alternative; boundary="/);
    assertNoPiiLogged();
  });

  it('marks emails sent from a test or preview address with [TEST] (trial site, specs/11 §5.2)', async () => {
    const send = fakeFetch(200);
    const host = 'https://mwt-website-test.pages.dev';
    const req = new Request(`${host}/api/contact`, { method: 'POST', headers: { 'content-type': 'application/json', origin: host }, body: JSON.stringify(VALID) });
    assert.equal((await handleContact(req, ENV, send)).status, 200);
    assert.equal(send.calls[0].email.headers.Subject, '[TEST] Website enquiry: Gift Aid');
  });

  it('HTML-escapes every visitor field in the email', async () => {
    const send = fakeFetch(200);
    await handleContact(request({ ...VALID, name: '<script>alert(1)</script>' }), ENV, send);
    const { html, text } = send.calls[0].email;
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('&lt;b&gt;Gift Aid&lt;/b&gt; &amp; &quot;receipts&quot;'));
    assert.ok(text.includes('A question about <b>Gift Aid</b>'), 'plain-text part keeps the raw message');
    assert.ok(html.includes('#14532d'));
    assert.ok(html.includes('UK Registered Charity No. 1147907'));
  });

  it('rejects invalid input server-side with fixed messages and sends nothing', async () => {
    const send = fakeFetch(200);
    const res = await handleContact(request({ ...VALID, email: 'bad-address-value', verify: '3' }), ENV, send);
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.deepEqual(Object.keys(body.errors).sort(), ['email', 'verify']);
    assert.ok(!JSON.stringify(body).includes('bad-address-value'), 'errors never echo input');
    assert.equal(send.calls.length, 0);
    assertNoPiiLogged();
    assert.ok(!logs.join('\n').includes('bad-address-value'));
  });

  it('rejects messages that contain a phone number or postcode', async () => {
    const postcodeLike = ['AB1', '2CD'].join(' ');
    const res = await handleContact(request({ ...VALID, message: `Please write to me near ${postcodeLike}` }), ENV, fakeFetch());
    assert.equal(res.status, 422);
    assert.ok(!logs.join('\n').includes(postcodeLike));
  });

  it('accepts form-encoded posts and ignores unknown fields', async () => {
    const send = fakeFetch(200);
    const body = new URLSearchParams({ ...VALID, address: 'should be ignored' }).toString();
    const res = await handleContact(request(body, { type: 'application/x-www-form-urlencoded' }), ENV, send);
    assert.equal(res.status, 200);
    assert.ok(!send.calls[0].email.mime.includes('should be ignored'));
  });

  it('only accepts same-origin POST requests', async () => {
    const send = fakeFetch(200);
    assert.equal((await handleContact(request(VALID, { origin: 'https://evil.example' }), ENV, send)).status, 403);
    assert.equal((await handleContact(request(VALID, { origin: null }), ENV, send)).status, 403);
    assert.equal((await handleContact(request(VALID, { method: 'GET' }), ENV, send)).status, 405);
    assert.equal(send.calls.length, 0);
  });

  it('rejects unreadable or oversized bodies', async () => {
    assert.equal((await handleContact(request('{not json'), ENV, fakeFetch())).status, 400);
    assert.equal((await handleContact(request('x', { type: 'text/plain' }), ENV, fakeFetch())).status, 400);
    assert.equal((await handleContact(request({ ...VALID, message: 'a'.repeat(25_000) }), ENV, fakeFetch())).status, 400);
  });

  it('returns 503 without sending when email settings are missing', async () => {
    const send = fakeFetch(200);
    const res = await handleContact(request(VALID), {}, send);
    assert.equal(res.status, 503);
    const noToken = { ...ENV, GMAIL_REFRESH_TOKEN: '' };
    assert.equal((await handleContact(request(VALID), noToken, send)).status, 503);
    assert.equal(send.all.length, 0);
    assert.equal(send.calls.length, 0);
    assertNoPiiLogged();
  });

  it('returns 502 and logs only the status when Gmail rejects the message', async () => {
    const send = fakeFetch(400);
    const res = await handleContact(request(VALID), ENV, send);
    assert.equal(res.status, 502);
    assert.equal(send.calls.length, 1, 'sent once, never retried');
    assert.deepEqual(logs, ['[contact] gmail send error (status 400)']);
    assertNoPiiLogged();
  });

  // T-085: after the send request went out, a 408 or 5xx (or no answer) does not show the email was not
  // accepted. The handler never retries it, and logs it as uncertain so the inbox owner checks the inbox; the
  // visitor still gets the 502 (delivery not confirmed), and no copy is kept anywhere else (#133).
  for (const status of [408, 500, 503]) {
    it(`returns 502 without retrying, logged as uncertain, when Gmail answers ${status}`, async () => {
      const send = fakeFetch(status);
      const res = await handleContact(request(VALID), ENV, send);
      assert.equal(res.status, 502);
      assert.equal(send.calls.length, 1, 'sent once, never retried');
      assert.deepEqual(logs, [`[contact] gmail send uncertain (status ${status})`]);
      assertNoPiiLogged();
    });
  }

  it('returns 502 without retrying, logged as uncertain, when the connection drops after the send went out', async () => {
    let sends = 0;
    const res = await handleContact(request(VALID), ENV, async (url) => {
      if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: true }) };
      if (url === TOKEN_URL) return { ok: true, status: 200, json: async () => ({ access_token: 'access-token' }) };
      sends += 1;
      throw new Error(`connection reset for ${VISITOR_EMAIL}`);
    });
    assert.equal(res.status, 502);
    assert.equal(sends, 1, 'sent once, never retried');
    assert.deepEqual(logs, ['[contact] gmail send uncertain']);
    assertNoPiiLogged();
  });

  it('returns 502 without sending when the Google token exchange fails', async () => {
    const send = fakeFetch(200, { tokenStatus: 400 });
    const res = await handleContact(request(VALID), ENV, send);
    assert.equal(res.status, 502);
    assert.equal(send.calls.length, 0);
    assert.deepEqual(logs, ['[contact] gmail token error (status 400)']);
    assertNoPiiLogged();
  });

  it('returns 502 when Google is unreachable', async () => {
    const res = await handleContact(request(VALID), ENV, async (url) => {
      if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: true }) };
      throw new Error(`network down for ${VISITOR_EMAIL}`);
    });
    assert.equal(res.status, 502);
    // The token request never got an answer, so the send request never went out: a definite failure.
    assert.deepEqual(logs, ['[contact] gmail unreachable (status 502)']);
    assertNoPiiLogged();
  });
});

describe('Turnstile spam protection', () => {
  const TS_ENV = { ...ENV, TURNSTILE_SECRET_KEY: 'ts-secret' };
  const routedFetch = ({ turnstileSuccess = true } = {}) => fakeFetch(200, { turnstileSuccess });

  it('is mandatory: without a secret key every submission is refused (503) and nothing is sent', async () => {
    const send = fakeFetch(200);
    const res = await handleContact(request(VALID), { ...ENV, TURNSTILE_SECRET_KEY: undefined }, send);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'unavailable');
    assert.equal(send.all.length, 0);
    assert.ok(logs.some((l) => l.includes('not configured: verification')));
  });

  it('rejects a submission without a token and sends nothing', async () => {
    const send = routedFetch();
    const withoutToken = { ...VALID };
    delete withoutToken.turnstileToken;
    const res = await handleContact(request(withoutToken), TS_ENV, send);
    assert.equal(res.status, 403);
    assert.equal(send.all.length, 0);
  });

  it('verifies the token with Cloudflare (without the visitor IP), then sends', async () => {
    const send = routedFetch();
    const res = await handleContact(request({ ...VALID, turnstileToken: 'token-123' }), TS_ENV, send);
    assert.equal(res.status, 200);
    assert.deepEqual(send.all.map((c) => c.url), ['https://challenges.cloudflare.com/turnstile/v0/siteverify', TOKEN_URL, SEND_URL]);
    const verify = new URLSearchParams(send.all[0].init.body);
    assert.equal(verify.get('secret'), 'ts-secret');
    assert.equal(verify.get('response'), 'token-123');
    assert.equal(verify.get('remoteip'), null);
    assert.ok(!send.calls[0].email.mime.includes('token-123'), 'token is not put in the email');
    assertNoPiiLogged();
    assert.ok(!logs.join('\n').includes('ts-secret'));
  });

  it('rejects a token that fails verification', async () => {
    const send = routedFetch({ turnstileSuccess: false });
    const res = await handleContact(request({ ...VALID, turnstileToken: 'bad' }), TS_ENV, send);
    assert.equal(res.status, 403);
    assert.equal(send.all.length, 1, 'only the verification call is made');
  });
});

describe('Turnstile outcomes on the contact form (T-045)', () => {
  /** Cloudflare answers `reply` to the check; Google calls are counted but never needed. */
  const answering = (reply) => {
    const all = [];
    const fn = async (url) => {
      all.push(url);
      if (!url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ access_token: 'a' }) };
      if (reply instanceof Error) throw reply;
      const { status = 200, ...body } = reply;
      return { ok: status < 400, status, json: async () => body };
    };
    return Object.assign(fn, { all });
  };

  for (const [label, reply] of [
    ['an expired or reused token', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
    ['an invalid token', { success: false, 'error-codes': ['invalid-input-response'] }],
    ['a token made for the Gift Aid form', { success: true, action: 'gift-aid' }],
  ]) {
    it(`rejects ${label} with 403 and a fixed message, and sends nothing`, async () => {
      const cf = answering(reply);
      const res = await handleContact(request(VALID), ENV, cf);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.code, 'verification');
      assert.ok(!/timeout|invalid|gift-aid|secret/i.test(body.error), 'no internal detail for visitors');
      assert.ok(cf.all.every((u) => u.includes('turnstile')), 'Google is never called');
      assertNoPiiLogged();
    });
  }

  for (const [label, reply] of [
    ['Cloudflare is unreachable', new Error('network down')],
    ['Cloudflare keeps failing', { status: 500 }],
    ['the secret key is wrong', { success: false, 'error-codes': ['invalid-input-secret'] }],
  ]) {
    it(`answers 503 when ${label}, without processing or revealing why`, async () => {
      const cf = answering(reply);
      const res = await handleContact(request(VALID), ENV, cf);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.code, 'unavailable');
      assert.ok(!/cloudflare|secret|network|500/i.test(body.error));
      assert.ok(cf.all.every((u) => u.includes('turnstile')));
      assert.ok(!logs.join('\n').includes('ts-secret') && !logs.join('\n').includes('token-ok'), 'secret and token never logged');
      assertNoPiiLogged();
    });
  }
});

describe('Gmail MIME message', () => {
  const base = { from: SENDER, to: INBOX, replyTo: VISITOR_EMAIL, subject: 'Website enquiry: Zakat', html: '<p>Hi</p>', text: 'Hi' };

  it('encodes non-ASCII subjects and keeps every header on one line', () => {
    const mime = buildMimeMessage({ ...base, subject: 'Website enquiry: Gift Aid – “receipts”\r\nBcc: someone' }, 'b');
    const subject = mime.split('\r\n').find((l) => l.startsWith('Subject: '));
    assert.match(subject, /^Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    assert.ok(!/^Bcc:/m.test(mime));
    assert.equal(headerValue('Plain subject'), 'Plain subject');
  });

  it('refuses addresses that could inject headers', () => {
    assert.throws(() => buildMimeMessage({ ...base, replyTo: `${VISITOR_EMAIL}\r\nBcc: ${INBOX}` }));
    assert.throws(() => buildMimeMessage({ ...base, replyTo: `Name <${VISITOR_EMAIL}>` }));
  });

  it('produces base64url without padding', () => {
    assert.equal(base64Url('??>'), 'Pz8-');
  });
});

describe('email template', () => {
  it('escapes HTML special characters', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  it('keeps header-like values on one line', () => {
    const { text } = renderContactEmail({ ...VALID, name: 'A\r\nBcc: someone' });
    assert.ok(text.includes('From: Dr A Bcc: someone'));
  });

  it('contains no address, postcode or phone fields', () => {
    const { html } = renderContactEmail(VALID);
    assert.ok(!/postcode|street|telephone|phone/i.test(html));
  });
});

describe('enquiries stay in the mailbox (REQ-DATA-001, #133) and copy to the sender (T-012)', () => {
  const SHEET_ENV = { ...ENV, SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/abc/exec', SHEETS_WEBHOOK_SECRET: 'sheet-secret' };
  const COPY_ENV = { ...SHEET_ENV, CONTACT_COPY_ENABLED: 'true', TURNSTILE_SECRET_KEY: 'ts-secret', ...rateLimitEnv() };
  beforeEach(() => {
    COPY_ENV.RATE_LIMIT_DB = rateLimitDb(); // every test starts with no counts
  });

  /** Routes Turnstile, Google token, Gmail send and the Sheet; records Gmail messages and Sheet bodies. */
  function google({ gmailStatus = 200, sheetOk = true, failCopy = false } = {}) {
    const mails = [];
    const sheet = [];
    const fn = async (url, init) => {
      if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: true }) };
      if (url === TOKEN_URL) return { ok: true, status: 200, json: async () => ({ access_token: 'access-token' }) };
      if (url.startsWith('https://script.google.com/')) {
        sheet.push(JSON.parse(init.body));
        return sheetOk ? { ok: true, status: 200, json: async () => ({ ok: true }) } : { ok: false, status: 500 };
      }
      const email = decodeRaw(JSON.parse(init.body).raw);
      mails.push(email);
      const isCopy = mails.length > 1;
      const status = isCopy && failCopy ? 500 : gmailStatus;
      return { ok: status === 200, status, json: async () => (status === 200 ? { id: `msg-${mails.length}` } : {}) };
    };
    fn.mails = mails;
    fn.sheet = sheet;
    return fn;
  }

  it('emails the enquiry and sends nothing to the Sheet, even with failure alerts switched on', async () => {
    const g = google();
    const res = await handleContact(request({ ...VALID, sendCopy: true }), SHEET_ENV, g);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(g.mails.length, 1);
    assert.deepEqual(g.sheet, []);
    assertNoPiiLogged();
  });

  it('keeps nothing when the email fails: only a failure event with fixed fields is sent', async () => {
    const g = google({ gmailStatus: 500 });
    const res = await handleContact(request(VALID), SHEET_ENV, g);
    assert.equal(res.status, 502);
    assert.equal(g.sheet.length, 1);
    assert.match(g.sheet[0].id, /^E-[0-9a-f]{8}$/);
    assert.deepEqual(g.sheet[0].record, { kind: 'contact', outcome: 'email-failed', status: '500' });
    const sent = JSON.stringify(g.sheet);
    for (const typed of [VISITOR_EMAIL, 'A Visitor', VALID.message]) assert.ok(!sent.includes(typed), typed);
    assertNoPiiLogged();
  });

  it('sends no failure event when alerts are not set up', async () => {
    const g = google({ gmailStatus: 500 });
    await handleContact(request(VALID), ENV, g);
    assert.equal(g.sheet.length, 0);
  });

  it('emails the visitor a copy only when asked, enabled and the spam check is on', async () => {
    const g = google();
    const res = await handleContact(request({ ...VALID, sendCopy: true, turnstileToken: 't' }), COPY_ENV, g);
    assert.deepEqual(await res.json(), { ok: true, copySent: true });
    assert.equal(g.mails.length, 2);
    const copy = g.mails[1];
    assert.equal(copy.headers.To, VISITOR_EMAIL);
    assert.equal(copy.headers['Reply-To'], ['info', 'mercywelfaretrust.com'].join('@'), 'replies go to the public address');
    assert.equal(copy.headers.Subject, 'Your message to Mercy Welfare Trust');
    assert.ok(copy.html.includes('&lt;b&gt;Gift Aid&lt;/b&gt;'), 'visitor text is escaped');
    assert.ok(!copy.mime.includes(INBOX), 'the internal inbox is never shown to the visitor');
    assert.deepEqual(g.sheet, []);
    assertNoPiiLogged();
  });

  it('never sends a copy without the spam check, when disabled, or when not ticked', async () => {
    // Without the spam check the whole form is refused (T-045), so no copy can be sent.
    const unprotected = google();
    assert.equal((await handleContact(request({ ...VALID, sendCopy: true }), { ...COPY_ENV, TURNSTILE_SECRET_KEY: undefined }, unprotected)).status, 503);
    assert.equal(unprotected.mails.length, 0);
    for (const [env, body] of [
      [{ ...COPY_ENV, CONTACT_COPY_ENABLED: undefined }, { ...VALID, sendCopy: true, turnstileToken: 't' }],
      [COPY_ENV, { ...VALID, turnstileToken: 't' }],
      [COPY_ENV, { ...VALID, sendCopy: 'true', turnstileToken: 't' }],
    ]) {
      const g = google();
      const res = await handleContact(request(body), env, g);
      assert.equal(res.status, 200);
      assert.equal(g.mails.length, 1, JSON.stringify(Object.keys(env)));
    }
  });

  it('sends the message but no copy while the rate limit is not set up or not working (T-112)', async () => {
    const broken = rateLimitDb();
    broken.fail.match = /./;
    for (const limits of [{ RATE_LIMIT_DB: undefined, RATE_LIMIT_KEY: undefined }, { RATE_LIMIT_KEY: undefined }, rateLimitEnv(broken)]) {
      const g = google();
      const res = await handleContact(request({ ...VALID, sendCopy: true }), { ...COPY_ENV, ...limits }, g);
      assert.deepEqual([res.status, await res.json()], [200, { ok: true }]);
      assert.equal(g.mails.length, 1);
    }
    assertNoPiiLogged();
  });

  it('refuses a sixth message in ten minutes, sending nothing and logging no address (T-112)', async () => {
    const env = { ...COPY_ENV, ...rateLimitEnv() };
    const g = google();
    const send = () => {
      const r = request(VALID);
      r.headers.set('cf-connecting-ip', '192.0.2.1');
      return handleContact(r, env, g);
    };
    const all = await Promise.all(Array.from({ length: 6 }, send));
    const refused = all.filter((r) => r.status === 429);
    assert.ok(refused.length >= 1);
    assert.equal(g.mails.length, 6 - refused.length);
    assert.ok(Number(refused[0].headers.get('retry-after')) > 0);
    assert.equal((await refused[0].json()).code, 'limited');
    assertNoPiiLogged();
  });

  it('counts nothing when the spam check or the details are refused (T-112)', async () => {
    const limits = rateLimitEnv();
    const env = { ...COPY_ENV, ...limits };
    assert.equal((await handleContact(request({ ...VALID, turnstileToken: undefined }), env, google())).status, 403);
    assert.equal((await handleContact(request({ ...VALID, name: '' }), env, google())).status, 422);
    assert.equal(limits.RATE_LIMIT_DB.calls, 0);
  });

  it('a failed copy does not fail the submission', async () => {
    const res = await handleContact(request({ ...VALID, sendCopy: true, turnstileToken: 't' }), COPY_ENV, google({ failCopy: true }));
    assert.deepEqual(await res.json(), { ok: true });
    // T-085: a 500 after the copy went out is uncertain (it may have been sent), and is not retried.
    assert.deepEqual(logs.filter((l) => l.startsWith('[contact]')), ['[contact] copy uncertain (status 500)']);
    assertNoPiiLogged();
  });
});
