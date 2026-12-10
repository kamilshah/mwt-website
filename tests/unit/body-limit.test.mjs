// #149: the form handlers limit request bodies by their size in UTF-8 bytes (what actually arrives), not by
// JavaScript string length (UTF-16 code units). Contact: 20,000 bytes; Gift Aid: 10,000 bytes. A body over the
// limit gets the existing "could not read" response (400), whatever its characters, and nothing from it is logged.
//
// How each test tells "passed the size check" from "rejected", without any network call:
// - contact.ts reads the body before its configuration check, so with no settings a readable body gets 503
//   (unavailable) and an unreadable or oversized one gets 400.
// - gift-aid.ts checks its configuration first, so it gets full (synthetic) settings; a readable body without a
//   Turnstile token then gets 403 (verification) before anything is sent, and an oversized one gets 400.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { handleContact } from '../../functions/api/contact.ts';
import { handleGiftAid } from '../../functions/api/gift-aid.ts';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

const ORIGIN = 'https://mercywelfaretrust.com';
const utf8 = (s) => new TextEncoder().encode(s).byteLength;
// A marker that must never appear in a log line; synthetic, and assembled at runtime.
const MARKER = ['Zx9-private', 'marker'].join('-');

const ENDPOINTS = [
  {
    name: 'contact',
    path: '/api/contact',
    limit: 20_000,
    call: (req) => handleContact(req, {}, refuseNetwork),
    accepted: 503, // readable, then refused as not set up
    unreadable: { status: 400, error: 'We could not read your message. Please try again.' },
  },
  {
    name: 'gift-aid',
    path: '/api/gift-aid',
    limit: 10_000,
    call: (req) =>
      handleGiftAid(
        req,
        {
          CONTACT_FROM_EMAIL: ['website', 'example.net'].join('@'),
          GIFTAID_NOTIFY_EMAIL: ['giftaid-team', 'example.net'].join('@'),
          GMAIL_CLIENT_ID: 'client-id',
          GMAIL_CLIENT_SECRET: 'client-secret',
          GMAIL_REFRESH_TOKEN: 'refresh-token',
          GIFTAID_SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/abc/exec',
          GIFTAID_SHEETS_WEBHOOK_SECRET: 'test-secret-value-0123456789',
          TURNSTILE_SECRET_KEY: 'turnstile-secret',
        },
        refuseNetwork,
      ),
    accepted: 403, // readable, then refused for the missing verification token
    unreadable: { status: 400, error: 'We could not read your declaration. Please try again.' },
  },
];

async function refuseNetwork() {
  throw new Error('no network call is expected in the body-size tests');
}

function request(path, body, type = 'application/json') {
  const headers = { origin: ORIGIN };
  if (type !== null) headers['content-type'] = type; // null: send no content-type header at all
  return new Request(`${ORIGIN}${path}`, { method: 'POST', headers, body });
}

/**
 * A JSON body of exactly `bytes` UTF-8 bytes: {"message":"<fill>"}, where the fill repeats `char` and is topped
 * up with ASCII so the total is exact. Returns the string and its UTF-16 length, to show the two differ.
 */
function jsonOfBytes(bytes, char = 'a') {
  const shell = utf8('{"message":""}');
  const per = utf8(char);
  const room = bytes - shell;
  const fill = char.repeat(Math.floor(room / per)) + 'a'.repeat(room % per);
  const body = `{"message":"${fill}"}`;
  assert.equal(utf8(body), bytes, 'test helper built the exact size');
  return body;
}

// 1, 2, 3 and 4 UTF-8 bytes per character; the emoji is also 2 UTF-16 code units.
const CHARS = [
  ['ASCII', 'a'],
  ['Latin accented (2 bytes)', 'é'],
  ['Arabic (2 bytes)', 'ز'],
  ['CJK (3 bytes)', '漢'],
  ['euro sign (3 bytes)', '€'],
  ['emoji (4 bytes, a UTF-16 surrogate pair)', '😀'],
];

for (const ep of ENDPOINTS) {
  describe(`${ep.name}: request body limit of ${ep.limit} UTF-8 bytes (#149)`, () => {
    for (const [label, char] of CHARS) {
      it(`${label}: accepts 1 byte under and exactly at the limit, rejects 1 byte over`, async () => {
        for (const [bytes, expected] of [
          [ep.limit - 1, ep.accepted],
          [ep.limit, ep.accepted],
          [ep.limit + 1, ep.unreadable.status],
        ]) {
          const res = await ep.call(request(ep.path, jsonOfBytes(bytes, char)));
          assert.equal(res.status, expected, `${label}, ${bytes} bytes`);
        }
      });
    }

    it('rejects a multibyte body whose string length is under the limit but whose bytes are over it (the bypass)', async () => {
      for (const char of ['é', '漢', '😀']) {
        // Exactly `limit` UTF-16 code units of JSON, so the old String.length check let it through.
        const shell = '{"message":""}'.length;
        const body = `{"message":"${char.repeat(Math.floor((ep.limit - shell) / char.length))}"}`;
        assert.ok(body.length <= ep.limit, `${char}: the string length (${body.length}) is within the limit`);
        assert.ok(utf8(body) > ep.limit * 1.5, `${char}: but ${utf8(body)} bytes is well over it`);
        const res = await ep.call(request(ep.path, body));
        assert.equal(res.status, ep.unreadable.status, `${char}: ${utf8(body)} bytes must be refused`);
      }
    });

    it('gives an oversized body exactly the existing unreadable-body response', async () => {
      const res = await ep.call(request(ep.path, jsonOfBytes(ep.limit + 1, '€')));
      assert.equal(res.status, ep.unreadable.status);
      assert.deepEqual(await res.json(), { ok: false, error: ep.unreadable.error });
      assert.equal(res.headers.get('cache-control'), 'no-store');
    });

    it('applies the same limit to form-encoded bodies, including raw (not percent-encoded) UTF-8', async () => {
      const type = 'application/x-www-form-urlencoded';
      const form = (bytes, char) => {
        const room = bytes - utf8('message=');
        const per = utf8(char);
        return `message=${char.repeat(Math.floor(room / per))}${'a'.repeat(room % per)}`;
      };
      for (const char of ['a', '€']) {
        assert.equal((await ep.call(request(ep.path, form(ep.limit, char), type))).status, ep.accepted, `${char} at the limit`);
        assert.equal((await ep.call(request(ep.path, form(ep.limit + 1, char), type))).status, ep.unreadable.status, `${char} over`);
      }
      // Browsers percent-encode: each "€" becomes 9 ASCII bytes on the wire, and those bytes are what count.
      const encoded = new URLSearchParams({ message: '€'.repeat(Math.ceil(ep.limit / 9) + 1) }).toString();
      assert.ok(utf8(encoded) > ep.limit);
      assert.equal((await ep.call(request(ep.path, encoded, type))).status, ep.unreadable.status);
    });

    it('counts the bytes received, not a re-encoding: invalid UTF-8 bytes count as 1 byte each', async () => {
      // {"message":"<0xFF repeated>"} at exactly the limit. Decoding turns each 0xFF into U+FFFD (3 bytes), so
      // measuring a re-encoded string would wrongly refuse it; measuring what arrived accepts it.
      const shell = new TextEncoder().encode('{"message":""}');
      const at = new Uint8Array(ep.limit);
      at.set(shell.subarray(0, 12));
      at.fill(0xff, 12, ep.limit - 2);
      at.set(shell.subarray(12), ep.limit - 2);
      assert.equal((await ep.call(request(ep.path, at))).status, ep.accepted, 'at the limit');
      const over = new Uint8Array(ep.limit + 1);
      over.set(shell.subarray(0, 12));
      over.fill(0xff, 12, ep.limit - 1);
      over.set(shell.subarray(12), ep.limit - 1);
      assert.equal((await ep.call(request(ep.path, over))).status, ep.unreadable.status, 'over the limit');
    });

    it('still refuses malformed and unsupported bodies with the unreadable-body response', async () => {
      for (const [what, body, type] of [
        ['invalid JSON', '{"message": ', 'application/json'],
        ['empty JSON body', '', 'application/json'],
        ['plain text', 'message=hello', 'text/plain'],
        ['no content type header', new TextEncoder().encode('{"message":"hello"}'), null],
        ['multipart', '--x\r\n\r\nhello\r\n--x--', 'multipart/form-data; boundary=x'],
        ['oversized and unsupported', 'a'.repeat(ep.limit + 1), 'text/plain'],
      ]) {
        const res = await ep.call(request(ep.path, body, type));
        assert.equal(res.status, ep.unreadable.status, what);
        assert.deepEqual(await res.json(), { ok: false, error: ep.unreadable.error }, what);
      }
    });
  });

  describe(`${ep.name}: nothing from the body is logged (#149)`, () => {
    const lines = [];
    const saved = {};
    beforeEach(() => {
      lines.length = 0;
      for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
        saved[level] = console[level];
        console[level] = (...args) => lines.push(args.map(String).join(' '));
      }
    });
    afterEach(() => {
      for (const level of Object.keys(saved)) console[level] = saved[level];
    });

    it('logs only the fixed label and status, for oversized, malformed and accepted bodies', async () => {
      const filler = (n) => `${MARKER} `.repeat(Math.ceil(n / (MARKER.length + 1))).slice(0, n);
      const bodies = [
        JSON.stringify({ name: MARKER, message: filler(ep.limit + 10) }),
        JSON.stringify({ name: MARKER, message: `${MARKER} 😀`.repeat(ep.limit / 10) }),
        `{"name":"${MARKER}", broken`,
        JSON.stringify({ name: MARKER, message: MARKER }),
      ];
      for (const body of bodies) await ep.call(request(ep.path, body));
      assert.ok(lines.length >= bodies.length, 'each request logs a line');
      for (const line of lines) {
        assert.ok(!line.includes(MARKER), `a log line contains body content: ${line.slice(0, 80)}`);
        assert.match(line, new RegExp(`^\\[${ep.name}\\] [a-z :()-]+( \\(status \\d{3}\\))?$`), line);
      }
      assert.ok(lines.includes(`[${ep.name}] rejected: unreadable body (status 400)`));
    });
  });
}

// Consolidated from #158 (ChatGPT QA): at exactly the limit, a valid request must be accepted and processed in full,
// not merely "not refused". Multibyte text in fields the handler really processes must arrive decoded intact.
// The size padding goes in a field the handlers ignore (the contact message is capped at 2,000 characters).

function decodeRaw(raw) {
  const mime = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const [head] = mime.split('\r\n\r\n');
  const headers = Object.fromEntries(head.split('\r\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]));
  const parts = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) =>
    Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8'),
  );
  return { headers, text: parts[0] };
}

const SHEET_URL = 'https://script.google.com/macros/s/abc/exec';
/** Turnstile passes, the Sheet saves, Google issues a token and Gmail sends; every call is recorded. */
function workingServices() {
  const calls = { turnstile: 0, sheet: [], emails: [], all: 0 };
  const fn = async (url, init) => {
    calls.all += 1;
    if (url.includes('turnstile')) {
      calls.turnstile += 1;
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    }
    if (url === SHEET_URL) {
      calls.sheet.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (url.includes('oauth2')) return { ok: true, status: 200, json: async () => ({ access_token: 'access' }) };
    calls.emails.push(decodeRaw(JSON.parse(init.body).raw));
    // Gmail's documented answer to messages.send: a Message resource with its id (T-085 needs the id).
    return { ok: true, status: 200, json: async () => ({ id: 'msg-1' }) };
  };
  return Object.assign(fn, { calls });
}

/** `base` as JSON, padded in an ignored field to exactly `bytes` UTF-8 bytes with `ch`. */
function paddedTo(base, bytes, ch) {
  const room = bytes - utf8(JSON.stringify({ ...base, pad: '' }));
  const per = utf8(ch);
  const body = JSON.stringify({ ...base, pad: ch.repeat(Math.floor(room / per)) + 'a'.repeat(room % per) });
  assert.equal(utf8(body), bytes);
  return body;
}

const SENDER = ['website', 'example.net'].join('@');
const INBOX = ['inbox', 'example.net'].join('@');
const DONOR = ['donor', 'example.org'].join('@');
const NOTIFY = ['giftaid-team', 'example.net'].join('@');
const GMAIL = { GMAIL_CLIENT_ID: 'client-id', GMAIL_CLIENT_SECRET: 'client-secret', GMAIL_REFRESH_TOKEN: 'refresh-token' };

describe('contact: a valid body exactly at 20,000 UTF-8 bytes is processed in full (#149)', () => {
  const env = { ...GMAIL, CONTACT_TO_EMAIL: INBOX, CONTACT_FROM_EMAIL: SENDER, TURNSTILE_SECRET_KEY: 'ts-secret' };
  const base = {
    title: 'Dr',
    name: 'A Visitor',
    email: ['visitor', 'example.org'].join('@'),
    subject: 'Gift Aid',
    message: 'A question about the £7 Fidyah, € gifts and 😀 replies.',
    verify: '28',
    turnstileToken: 'token-ok',
  };
  for (const ch of ['a', '€', '😀']) {
    it(`${ch}: 200 {ok:true}, verification, one internal email with the message intact; 1 byte over reaches nothing`, async () => {
      const services = workingServices();
      const res = await handleContact(request('/api/contact', paddedTo(base, 20_000, ch)), env, services);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true });
      assert.equal(services.calls.turnstile, 1, 'verification ran');
      assert.equal(services.calls.emails.length, 1, 'one internal email sent');
      assert.equal(services.calls.emails[0].headers.To, INBOX);
      assert.ok(services.calls.emails[0].text.includes(base.message), 'the multibyte message arrives decoded intact');

      const none = workingServices();
      const over = await handleContact(request('/api/contact', paddedTo(base, 20_001, ch)), env, none);
      assert.equal(over.status, 400);
      assert.equal(none.calls.all, 0, 'an oversized body reaches no service');
    });
  }
});

describe('gift-aid: a valid body exactly at 10,000 UTF-8 bytes is processed in full (#149)', () => {
  const env = { ...GMAIL, CONTACT_FROM_EMAIL: SENDER, GIFTAID_NOTIFY_EMAIL: NOTIFY, GIFTAID_SHEETS_WEBHOOK_URL: SHEET_URL, GIFTAID_SHEETS_WEBHOOK_SECRET: 'test-secret-value-0123456789', TURNSTILE_SECRET_KEY: 'turnstile-secret' };
  // Synthetic details; names accept any Unicode letter, so a 2-byte letter proves UTF-8 decoding downstream.
  const base = {
    title: 'Ms',
    firstName: 'Zoë',
    surname: 'Example',
    houseNameOrNumber: '1',
    street: 'Example Lane',
    town: 'Example Town',
    postcode: SAMPLE_POSTCODE,
    email: DONOR,
    declaration: true,
    turnstileToken: 'token',
  };
  for (const ch of ['a', '€', '😀']) {
    it(`${ch}: 200 with a reference, saved once, both emails sent with the name intact; 1 byte over reaches nothing`, async () => {
      const services = workingServices();
      const res = await handleGiftAid(request('/api/gift-aid', paddedTo(base, 10_000, ch)), env, services, () => new Date('2026-12-01T10:00:00Z'));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.match(body.reference, /^GA-[0-9a-f]{8}$/);
      assert.equal(services.calls.turnstile, 1, 'verification ran');
      assert.equal(services.calls.sheet.length, 1, 'saved to the Sheet once');
      assert.equal(services.calls.sheet[0].id, body.reference);
      assert.equal(services.calls.sheet[0].record.firstName, 'Zoë', 'the name is decoded intact');
      assert.equal(services.calls.emails.length, 2, 'donor and Gift Aid mailbox emails sent');
      for (const email of services.calls.emails) assert.ok(email.text.includes('Zoë'), 'the name reaches both emails');

      const none = workingServices();
      const over = await handleGiftAid(request('/api/gift-aid', paddedTo(base, 10_001, ch)), env, none);
      assert.equal(over.status, 400);
      assert.equal(none.calls.all, 0, 'an oversized body reaches no service');
    });
  }
});
