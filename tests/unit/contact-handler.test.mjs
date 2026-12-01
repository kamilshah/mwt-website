// REQ-CORE-INFO-001: server-side validation, internal submission, HTML escaping and zero PII in logs
// for the Cloudflare Pages Function at functions/api/contact.ts.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { handleContact } from '../../functions/api/contact.ts';
import { escapeHtml, renderContactEmail } from '../../lib/contact/emailTemplate.ts';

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
};
const ENV = { CONTACT_TO_EMAIL: INBOX, CONTACT_FROM_EMAIL: SENDER, EMAIL_API_KEY: 'test-key', EMAIL_API_URL: 'https://email.example.test/send' };

function request(body, { origin = ORIGIN, type = 'application/json', method = 'POST' } = {}) {
  const headers = { 'content-type': type };
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}/api/contact`, {
    method,
    headers,
    body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function fakeFetch(status = 200) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, payload: JSON.parse(init.body) });
    return { ok: status >= 200 && status < 300, status };
  };
  fn.calls = calls;
  return fn;
}

// Capture everything written to the console during each test.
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

function assertNoPiiLogged() {
  const all = logs.join('\n');
  for (const value of [VALID.name, VISITOR_EMAIL, 'Gift Aid</b>', 'receipts', INBOX, SENDER, 'test-key']) {
    assert.ok(!all.includes(value), `log must not contain "${value}"`);
  }
}

describe('POST /api/contact', () => {
  it('validates, then sends one internal email to CONTACT_TO_EMAIL with the visitor as reply-to', async () => {
    const send = fakeFetch(200);
    const res = await handleContact(request(VALID), ENV, send);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(send.calls.length, 1);
    const { url, init, payload } = send.calls[0];
    assert.equal(url, ENV.EMAIL_API_URL);
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    assert.deepEqual(payload.to, [INBOX]);
    assert.equal(payload.from, SENDER);
    assert.equal(payload.reply_to, VISITOR_EMAIL);
    assert.equal(payload.subject, 'Website enquiry: Gift Aid');
    assertNoPiiLogged();
  });

  it('HTML-escapes every visitor field in the email', async () => {
    const send = fakeFetch(200);
    await handleContact(request({ ...VALID, name: '<script>alert(1)</script>' }), ENV, send);
    const { html, text } = send.calls[0].payload;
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
    assert.ok(!send.calls[0].init.body.includes('should be ignored'));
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
    assert.equal(send.calls.length, 0);
    assertNoPiiLogged();
  });

  it('returns 502 and logs only the status when the email API fails', async () => {
    const res = await handleContact(request(VALID), ENV, fakeFetch(500));
    assert.equal(res.status, 502);
    assert.deepEqual(logs, ['[contact] email API error (status 500)']);
    assertNoPiiLogged();
  });

  it('returns 502 when the email API is unreachable', async () => {
    const res = await handleContact(request(VALID), ENV, async () => {
      throw new Error(`network down for ${VISITOR_EMAIL}`);
    });
    assert.equal(res.status, 502);
    assertNoPiiLogged();
  });
});

describe('Turnstile spam protection', () => {
  const TS_ENV = { ...ENV, TURNSTILE_SECRET_KEY: 'ts-secret' };
  /** Routes the Turnstile verify call and the email API call separately. */
  function routedFetch({ turnstileSuccess = true } = {}) {
    const calls = [];
    const fn = async (url, init) => {
      calls.push({ url, body: init.body });
      if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: turnstileSuccess }) };
      return { ok: true, status: 200 };
    };
    fn.calls = calls;
    return fn;
  }

  it('is not required when no secret is configured', async () => {
    const res = await handleContact(request(VALID), ENV, fakeFetch(200));
    assert.equal(res.status, 200);
  });

  it('rejects a submission without a token and sends nothing', async () => {
    const send = routedFetch();
    const res = await handleContact(request(VALID), TS_ENV, send);
    assert.equal(res.status, 403);
    assert.equal(send.calls.length, 0);
  });

  it('verifies the token with Cloudflare (without the visitor IP), then sends', async () => {
    const send = routedFetch();
    const res = await handleContact(request({ ...VALID, turnstileToken: 'token-123' }), TS_ENV, send);
    assert.equal(res.status, 200);
    assert.equal(send.calls.length, 2);
    const verify = new URLSearchParams(send.calls[0].body);
    assert.equal(verify.get('secret'), 'ts-secret');
    assert.equal(verify.get('response'), 'token-123');
    assert.equal(verify.get('remoteip'), null);
    assert.ok(!JSON.parse(send.calls[1].body).html.includes('token-123'), 'token is not put in the email');
    assertNoPiiLogged();
    assert.ok(!logs.join('\n').includes('ts-secret'));
  });

  it('rejects a token that fails verification', async () => {
    const send = routedFetch({ turnstileSuccess: false });
    const res = await handleContact(request({ ...VALID, turnstileToken: 'bad' }), TS_ENV, send);
    assert.equal(res.status, 403);
    assert.equal(send.calls.length, 1, 'only the verification call is made');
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
