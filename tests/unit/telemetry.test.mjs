// T-120 (docs/TELEMETRY.md): the trial site's event log and alerts, with the real table in a local SQLite database.
// Synthetic data only, no network.
// cspell:ignore KHTML
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MAX_REPORT_BYTES, handleExpiry, handleTelemetry, onRequestDelete, onRequestPost } from '../../functions/api/telemetry.ts';
import { onRequestPost as order } from '../../functions/api/donate/order.ts';
import { onRequestPost as run } from '../../functions/api/donate/run.ts';
import { onRequestPost as contact } from '../../functions/api/contact.ts';
import { createPayPalClient } from '../../lib/paypal/client.ts';
import { describeDevice } from '../../lib/telemetry/device.ts';
import { BROWSER_EVENTS, describeError, describePayPalError, parseReport } from '../../lib/telemetry/events.ts';
import { DAILY_ALERTS, HOURLY_ROWS, KEEP_MS, isProblem, observed, saveEvents } from '../../lib/telemetry/store.ts';
import { localD1 } from '../helpers/d1-sqlite.mjs';
import { ENV as PAYPAL_ENV } from '../helpers/fake-paypal.mjs';

const FOLDER = 'integrations/cloudflare-d1/telemetry';
const TRIAL = 'https://mwt-website-test.pages.dev';
const LIVE = 'https://mercywelfaretrust.com';
const REF = 'DW-0123456789abcdef';
const NOW = Date.UTC(2027, 0, 4, 12);
const HOUR = 3_600_000;
const MAILBOX = ['alerts', 'example.net'].join('@');
const MAIL_ENV = { TELEMETRY_ALERT_TO: MAILBOX, CONTACT_FROM_EMAIL: ['site', 'example.net'].join('@'), GMAIL_CLIENT_ID: 'i', GMAIL_CLIENT_SECRET: 's', GMAIL_REFRESH_TOKEN: 'r' };

const database = () => {
  const db = localD1(`${FOLDER}/0001_site_events.sql`);
  db.sqlite.exec(readFileSync(`${FOLDER}/0002_device.sql`, 'utf8'));
  return { db, events: () => db.sqlite.prepare('SELECT * FROM site_events ORDER BY id').all() };
};
/** Gmail, keeping the messages it accepts. */
function gmail() {
  const sent = [];
  const fetch = async (url, init) => {
    if (url.includes('oauth2')) return { ok: true, status: 200, json: async () => ({ access_token: 't' }) };
    sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8'));
    return { ok: true, status: 200, json: async () => ({ id: `m${sent.length}` }) };
  };
  return { sent, fetch };
}
const quietly = async (work) => {
  const { error } = console;
  const lines = [];
  console.error = (...a) => lines.push(a.join(' '));
  try {
    return [await work(), lines];
  } finally {
    console.error = error;
  }
};
const fault = (over = {}) => ({ source: 'server', area: 'capture', event: 'ledger error', problem: true, status: 503, ...over });
const post = (body, { origin = TRIAL, host = TRIAL } = {}) =>
  new Request(`${host}/api/telemetry`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin && { Origin: origin }) }, body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('browser reports (T-120)', () => {
  const good = { event: 'paypal-error', page: '/donate/basket/', code: 'INSTRUMENT_DECLINED', debugId: 'f1234567890ab', workRef: REF };

  it('stores a report from the trial site’s own page', async () => {
    const { db, events } = database();
    const res = await onRequestPost({ request: post(good), env: { TELEMETRY_DB: db } });
    assert.equal(res.status, 204);
    const [row] = events();
    assert.deepEqual([row.source, row.area, row.event, row.problem, row.code, row.debug_id, row.work_ref, row.page], ['browser', 'page', 'paypal-error', 1, 'INSTRUMENT_DECLINED', 'f1234567890ab', REF, '/donate/basket/']);
  });

  it('stores nothing on the live domain, without a database, or from another site', async () => {
    const { db, events } = database();
    const env = { TELEMETRY_DB: db };
    assert.equal((await handleTelemetry({ request: post(good, { origin: LIVE, host: LIVE }), env })).status, 204);
    assert.equal((await handleTelemetry({ request: post(good), env: {} })).status, 204);
    for (const origin of [null, LIVE]) assert.equal((await handleTelemetry({ request: post(good, { origin }), env })).status, 403);
    assert.deepEqual(events(), []);
  });

  it('refuses anything but the fixed fields, so typed text can’t be kept', async () => {
    const typed = ['someone', 'example.net'].join('@');
    const bad = [
      {}, [], null, 'text', { event: 'paypal-error' }, { ...good, event: 'other' }, { ...good, event: 'toString' }, { ...good, message: 'x' },
      { ...good, code: 'two words' }, { ...good, code: typed }, { ...good, page: `/x?email=${typed}` }, { ...good, page: 'https://example.net/' },
      { ...good, workRef: 'DW-1' }, { ...good, place: 'app.js:1:1' }, { ...good, debugId: 7 },
      // Shaped like a code, but not on the list: names, a phone number's digits, and a field the event doesn't have.
      ...['Alice', 'JOHN_SMITH', 'Smith', 'SmithError', 'constructor'].map((code) => ({ ...good, code })),
      ...['alice'.repeat(2), 'alice12345', '1234567890', 'facade'.repeat(2)].map((debugId) => ({ ...good, debugId })),
      { event: 'script-error', page: '/', code: 'INSTRUMENT_DECLINED' }, { event: 'script-error', page: '/', workRef: REF }, { event: 'paypal-opened', page: '/', code: 'Error' },
      { event: 'order-unavailable', page: '/', debugId: good.debugId },
    ];
    const { db, events } = database();
    for (const b of bad) {
      assert.equal(parseReport(b), null, JSON.stringify(b));
      assert.equal((await handleTelemetry({ request: post(b), env: { TELEMETRY_DB: db } })).status, 400);
    }
    assert.equal((await handleTelemetry({ request: post(`${JSON.stringify(good)}${' '.repeat(MAX_REPORT_BYTES)}`), env: { TELEMETRY_DB: db } })).status, 400);
    assert.deepEqual(events(), []);
    for (const event of Object.keys(BROWSER_EVENTS)) assert.ok(parseReport({ event, page: '/' }), event);
  });

  it('keeps a page’s address only when it is a page of this site', async () => {
    const { db, events } = database();
    for (const page of ['/john-smith/', '/product/john-smith/', '/donate/john', '/product/zakat/', '/']) {
      assert.equal((await handleTelemetry({ request: post({ event: 'script-error', page }), env: { TELEMETRY_DB: db } })).status, 204);
    }
    assert.deepEqual(events().map((e) => e.page), ['/other', '/other', '/other', '/product/zakat/', '/']);
  });

  it('turns an error into codes and drops its text', () => {
    const typed = 'Typed Name';
    const paypal = new Error(`Order Api response error: {"name":"UNPROCESSABLE_ENTITY","details":[{"issue":"PAYEE_ACCOUNT_RESTRICTED","description":"${typed}"}],"debug_id":"f1234567890ab"}`);
    assert.deepEqual(describePayPalError(paypal), { code: 'PAYEE_ACCOUNT_RESTRICTED', debugId: 'f1234567890ab' });
    assert.deepEqual(describePayPalError(new Error('{"issue":"JOHN_SMITH"}')), { code: 'paypal-other' });
    const cases = [
      [new Error('Detected popup close'), 'window-closed'], [new Error('Can not open popup window - blocked'), 'window-blocked'], [new TypeError('Failed to fetch'), 'network'],
      [new TypeError(typed), 'TypeError'], [typed, 'unrecognised'], [undefined, 'unrecognised'], [{ name: 'SmithError' }, 'unrecognised'], [{ name: typed, message: 5 }, 'unrecognised'],
    ];
    for (const [error, code] of cases) for (const describe of [describeError, describePayPalError]) assert.deepEqual(describe(error), { code });
  });
});

describe('what the server keeps (T-120)', () => {
  it('keeps the endpoint’s labels with the donation’s reference, and passes the answer through', async () => {
    const { db, events } = database();
    const later = [];
    const context = { request: new Request(`${TRIAL}/api/donate/capture`), env: { TELEMETRY_DB: db }, waitUntil: (p) => later.push(p) };
    const answer = new Response('ok');
    const res = await observed('capture', context, async (observe) => {
      observe.donation(REF);
      observe.paypal({ step: 'capture', failure: 'rejected', status: 422, issue: 'PAYEE_ACCOUNT_RESTRICTED', debugId: 'f1234567890ab' });
      observe.paypal({ step: 'capture', failure: 'rejected', status: 422, issue: 'INSTRUMENT_DECLINED', debugId: null });
      observe.log('outcome pending', 202);
      observe.log('recording: failed DW-00000000000000ff', 200);
      return answer;
    });
    assert.equal(res, answer);
    assert.equal(later.length, 1, 'saved after the answer');
    await Promise.all(later);
    assert.deepEqual(
      events().map((e) => [e.area, e.event, e.problem, e.status, e.code, e.debug_id, e.work_ref]),
      [
        ['paypal', 'capture rejected', 1, 422, 'PAYEE_ACCOUNT_RESTRICTED', 'f1234567890ab', REF],
        ['paypal', 'capture rejected', 0, 422, 'INSTRUMENT_DECLINED', null, REF],
        ['capture', 'outcome pending', 0, 202, null, null, REF],
        ['capture', 'recording: failed', 1, 200, null, null, 'DW-00000000000000ff'],
      ],
    );
  });

  it('notes a crash and still throws it; keeps nothing off the trial site', async () => {
    const { db, events } = database();
    const boom = new Error('with text that must not be kept');
    const at = (host) => ({ request: new Request(`${host}/api/x`), env: { TELEMETRY_DB: db } });
    const crash = async () => {
      throw boom;
    };
    await assert.rejects(observed('order', at(LIVE), crash), boom);
    assert.deepEqual(events(), []);
    await assert.rejects(observed('order', at(TRIAL), crash), boom);
    assert.deepEqual(events().map((e) => [e.event, e.status, e.problem]), [['crashed', 500, 1]]);
    assert.ok(!JSON.stringify(events()).includes('must not'));
  });

  it('is wired to the real endpoints, and an endpoint that is switched off adds nothing', async () => {
    const { db, events } = database();
    const env = { TELEMETRY_DB: db };
    const request = (path, body) => new Request(`${TRIAL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: TRIAL }, body });
    const [statuses] = await quietly(async () => [
      (await order({ request: request('/api/donate/order', '{}'), env })).status,
      (await contact({ request: request('/api/contact', '{}'), env })).status,
      (await run({ request: request('/api/donate/run', '{}'), env })).status,
    ]);
    assert.deepEqual(statuses, [503, 503, 503]);
    assert.deepEqual(events().map((e) => [e.area, e.event]), [['order', 'not configured: ledger'], ['contact', 'not configured']]);
  });

  it('tells a fault from a refused visitor', () => {
    for (const [label, status] of [['ledger error: create', 503], ['gmail token error', 400], ['gmail send uncertain'], ['rejected: signature', 400], ['receipt: needs-owner', 200], ['unreadable rows: 2']]) assert.ok(isProblem(label, status), label);
    for (const [label, status] of [['order created', 200], ['rejected: donor details', 422], ['rejected: cross-origin', 403], ['outcome failed', 402], ['recording: done', 200]]) assert.ok(!isProblem(label, status), label);
  });
});

describe('limits and alerts (T-120)', () => {
  const save = (db, events, { now = NOW, env = {}, mail = gmail() } = {}) => saveEvents(TRIAL, { TELEMETRY_DB: db, ...env }, events, { fetch: mail.fetch, now: () => now });

  const expire = (db, now, host = TRIAL) => handleExpiry({ request: new Request(`${host}/api/telemetry`, { method: 'DELETE' }), env: { TELEMETRY_DB: db } }, now);
  const DAY = 24 * HOUR;

  it('removes events and alerts before they are 30 days old when no new event arrives', async () => {
    const { db, events } = database();
    const alerts = () => db.sqlite.prepare('SELECT * FROM site_alerts').all().length;
    await save(db, [fault(), fault({ source: 'browser', area: 'page', event: 'script-error' })], { env: MAIL_ENV });
    assert.deepEqual([(await expire(db, NOW + 28 * DAY)).status, events().length, alerts()], [200, 2, 2], 'not yet due');
    // The clean-up runs every 12 hours. Even with one run missed, the next is within the last day.
    assert.equal((await expire(db, NOW + 29 * DAY)).status, 200);
    assert.deepEqual([events().length, alerts()], [0, 0]);
    assert.ok(KEEP_MS + DAY <= 30 * DAY);
  });

  it('runs that clean-up on a schedule, with no secrets', () => {
    const workflow = readFileSync('.github/workflows/expire-trial-telemetry.yml', 'utf8');
    assert.match(workflow, /schedule:\n\s+- cron: "\d+ 1,13 \* \* \*"/);
    assert.match(workflow, /--fail-with-body[^]*-X DELETE https:\/\/mwt-website-test\.pages\.dev\/api\/telemetry\n/);
    assert.match(workflow, /^permissions: \{\}$/m);
    assert.doesNotMatch(workflow, /secrets\./);
  });

  it('cleans up only on a test address, and says when the database fails', async () => {
    const { db, events } = database();
    await save(db, [fault()]);
    assert.deepEqual(await (await expire(db, NOW + 60 * DAY, LIVE)).json(), { ok: true, telemetry: 'off' });
    assert.equal(events().length, 1);
    db.sqlite.exec('DROP TABLE site_events');
    const [failed, lines] = await quietly(() => expire(db, NOW));
    assert.equal(failed.status, 503);
    assert.deepEqual(lines, ['[telemetry] old records not removed']);
  });

  it('fails the scheduled clean-up when the trial site has lost its database connection', async () => {
    const [res, lines] = await quietly(() => onRequestDelete({ request: new Request(`${TRIAL}/api/telemetry`, { method: 'DELETE' }), env: {} }));
    assert.equal(res.status, 503);
    assert.deepEqual(lines, ['[telemetry] old records not removed: no database connected']);
  });

  it('also removes old events when a new one is saved', async () => {
    const { db, events } = database();
    await save(db, [fault(), fault({ source: 'browser', area: 'page', event: 'script-error' })], { now: NOW - KEEP_MS });
    await save(db, [fault({ event: 'new error' })]);
    assert.deepEqual(events().map((e) => e.event), ['new error']);
  });

  it('keeps at most the hour’s limit from browsers, without using up the server’s', async () => {
    const { db, events } = database();
    const flood = Array.from({ length: HOURLY_ROWS.browser + 5 }, () => fault({ source: 'browser', area: 'page', event: 'script-error', problem: false }));
    assert.equal(await save(db, flood), false);
    assert.equal(events().length, HOURLY_ROWS.browser);
    assert.equal(await save(db, [fault()]), true);
    assert.equal(await save(db, flood.slice(0, 1), { now: NOW + HOUR }), true, 'the next hour');
  });

  it('emails once an hour for one fault, with codes only', async () => {
    const { db } = database();
    const mail = gmail();
    const options = { env: MAIL_ENV, mail };
    const paypal = fault({ area: 'paypal', event: 'capture rejected', status: 422, code: 'PAYEE_ACCOUNT_RESTRICTED', debugId: 'f1234567890ab', workRef: REF });
    await save(db, [paypal, paypal, fault({ event: 'order created', problem: false })], options);
    await save(db, [paypal], options);
    assert.equal(mail.sent.length, 1);
    await save(db, [paypal], { ...options, now: NOW + HOUR });
    assert.equal(mail.sent.length, 2);
    const parts = [...mail.sent[0].matchAll(/^[A-Za-z0-9+/=\r\n]{40,}$/gm)].map(([b]) => Buffer.from(b, 'base64').toString('utf8'));
    assert.equal(parts.filter((body) => body.includes('Status: 422')).length, 2, 'the text and HTML parts were read');
    for (const body of [mail.sent[0], ...parts]) assert.ok(!body.includes(REF), 'the donation reference stays out of emails');
    assert.match(mail.sent[0], /Subject: \[TEST\] Website problem: paypal capture rejected PAYEE_ACCOUNT_RESTRICTED/);
  });

  it('stops at the day’s limit for browsers, and still alerts for the server', async () => {
    const { db } = database();
    const mail = gmail();
    const many = Array.from({ length: DAILY_ALERTS + 3 }, (_, i) => fault({ source: 'browser', area: 'page', event: 'script-error', code: `Kind${i}` }));
    await save(db, many, { env: MAIL_ENV, mail });
    assert.equal(mail.sent.length, DAILY_ALERTS);
    await save(db, [fault()], { env: MAIL_ENV, mail });
    assert.equal(mail.sent.length, DAILY_ALERTS + 1);
  });

  it('never throws, and never logs a database’s or Gmail’s own words', async () => {
    const { db } = database();
    db.fail.next = 'before';
    const [stored, lines] = await quietly(() => save(db, [fault()]));
    assert.deepEqual([stored, lines], [false, ['[telemetry] events not stored']]);
    const down = { fetch: async () => Promise.reject(new Error('secret words')) };
    const [kept, more] = await quietly(() => save(db, [fault()], { env: MAIL_ENV, mail: down }));
    assert.deepEqual([kept, more], [true, ['[telemetry] alert not sent']]);
  });
});

describe('PayPal’s codes (T-120)', () => {
  const client = (answer, seen, options = {}) => createPayPalClient(PAYPAL_ENV, async (url) => (url.includes('oauth2') && !answer.token ? { ok: true, status: 200, json: async () => ({ access_token: 'a' }) } : answer.reply()), { onFailure: (f) => seen.push(f), ...options }).value;

  it('reports the step, status, issue and debug ID, and nothing else from the body', async () => {
    const seen = [];
    const body = { name: 'UNPROCESSABLE_ENTITY', message: 'words', debug_id: 'f1234567890ab', details: [{ issue: 'PAYEE_ACCOUNT_RESTRICTED', description: 'words', value: 'words' }] };
    const result = await client({ reply: () => ({ ok: false, status: 422, json: async () => body }) }, seen).captureOrder(REF, 'ORDER1');
    assert.deepEqual(result, { ok: false, failure: 'rejected' }, 'the caller still gets only the category');
    assert.deepEqual(seen, [{ step: 'capture', failure: 'rejected', status: 422, issue: 'PAYEE_ACCOUNT_RESTRICTED', debugId: 'f1234567890ab' }]);
  });

  it('never keeps or emails a word that isn’t a listed PayPal code, even when it looks like one', async () => {
    for (const body of [{ details: [{ issue: 'ALICE_SMITH' }] }, { name: 'ALICE_SMITH' }, { error: 'alice_smith' }, { name: 'AliceSmith', debug_id: 'AliceSmith' }, { details: [{ issue: 'Alice Smith' }], name: 'ALICE_SMITH' }]) {
      const { db, events } = database();
      const mail = gmail();
      await observed('capture', { request: new Request(`${TRIAL}/api/donate/capture`), env: { TELEMETRY_DB: db, ...MAIL_ENV } }, async (observe) => {
        await createPayPalClient(PAYPAL_ENV, async (url) => (url.includes('oauth2') ? { ok: true, status: 200, json: async () => ({ access_token: 'a' }) } : { ok: false, status: 422, json: async () => body, headers: new Headers({ 'paypal-debug-id': 'AliceSmith' }) }), { onFailure: (failure) => {
          assert.deepEqual([failure.issue, failure.debugId], ['paypal-other', null], 'nothing else leaves the PayPal client');
          observe.paypal(failure);
        } }).value.captureOrder(REF, 'ORDER1');
        return new Response();
      }, { fetch: mail.fetch });
      assert.deepEqual(events().map((e) => [e.code, e.debug_id]), [['paypal-other', null]]);
      assert.equal(mail.sent.length, 1);
      assert.doesNotMatch(JSON.stringify(events()) + mail.sent.join(''), /alice|smith/i);
    }
  });

  it('copes with a wrong key, an unreadable or odd body, and no answer', async () => {
    const cases = [
      [{ token: true, reply: () => ({ ok: false, status: 401, json: async () => ({ error: 'invalid_client' }), headers: new Headers({ 'paypal-debug-id': 'abcdef1234567' }) }) }, { step: 'token', failure: 'misconfigured', status: 401, issue: 'invalid_client', debugId: 'abcdef1234567' }],
      [{ reply: () => ({ ok: false, status: 500, json: async () => JSON.parse('<html>') }) }, { step: 'get order', failure: 'unavailable', status: 500, issue: null, debugId: null }],
      [{ reply: () => ({ ok: false, status: 400, json: async () => ({ name: 'two words', details: [null], debug_id: 'a b' }) }) }, { step: 'get order', failure: 'rejected', status: 400, issue: 'paypal-other', debugId: null }],
      [{ reply: () => Promise.reject(new Error('down')) }, { step: 'get order', failure: 'unavailable', status: null, issue: null, debugId: null }],
    ];
    for (const [answer, expected] of cases) {
      const seen = [];
      const result = await client(answer, seen).getOrder('ORDER1');
      assert.equal(result.failure, expected.failure);
      assert.deepEqual(seen, [expected]);
    }
  });
});

describe('the kind of browser and device (T-123)', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 10';
  const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0';
  const KNOWN = [
    [`${IPHONE} Version/19.1 Mobile/15E148 Safari/604.1`, 'Safari 19, iOS, phone'],
    [`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 'Chrome 143, iOS, phone'],
    [`${IPHONE} Mobile/15E148`, 'in-app browser, iOS, phone'],
    [`${IPHONE} Mobile/15E148 Instagram 400.0.0`, 'in-app browser, iOS, phone'],
    [`${IPHONE.replace('iPhone;', 'iPad;')} Version/19.1 Mobile/15E148 Safari/604.1`, 'Safari 19, iOS, tablet'],
    [`${ANDROID}) ${CHROME} Mobile Safari/537.36`, 'Chrome 143, Android, phone'],
    [`${ANDROID}) ${CHROME} Safari/537.36`, 'Chrome 143, Android, tablet'],
    [`${ANDROID}; wv) ${CHROME} Mobile Safari/537.36`, 'in-app browser, Android, phone'],
    [`${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36`, 'Samsung Internet 29, Android, phone'],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 Edg/143.0.0.0`, 'Edge 143, Windows, computer'],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 OPR/125.0.0.0`, 'Opera 125, Windows, computer'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', 'Firefox 146, Linux, computer'],
    [`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${CHROME} Safari/537.36`, 'Chrome 143, ChromeOS, computer'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15', 'Safari 19, macOS, computer'],
  ];

  it('names the common browsers, systems and kinds of device', () => {
    for (const [header, expected] of KNOWN) assert.equal(describeDevice(header), expected, header);
  });

  it('keeps none of the header’s own words', () => {
    for (const header of [null, '', 'curl/8.5.0', 'Alice Smith', 'Chrome/AliceSmith', 'Chrome/07700900123', 'x'.repeat(100_000)]) assert.equal(describeDevice(header), 'other browser, other system, unknown device', String(header).slice(0, 40));
    assert.equal(describeDevice(`Alice ${KNOWN[0][0]} Smith`), 'Safari 19, iOS, phone');
  });

  it('is stored for a visitor’s browser and requests, but not for PayPal or the donations script, and never emailed', async () => {
    const { db, events } = database();
    const mail = gmail();
    const env = { TELEMETRY_DB: db, ...MAIL_ENV };
    const headers = { Origin: TRIAL, 'Content-Type': 'application/json', 'User-Agent': KNOWN[0][0] };
    await onRequestPost({ request: new Request(`${TRIAL}/api/telemetry`, { method: 'POST', headers, body: '{"event":"paypal-opened","page":"/donate/basket/"}' }), env });
    for (const area of ['order', 'webhook', 'run']) {
      await observed(area, { request: new Request(TRIAL, { headers }), env }, async (observe) => {
        observe.log('ledger error', 503);
        return new Response();
      }, { fetch: mail.fetch });
    }
    assert.deepEqual(events().map((e) => [e.area, e.device]), [['page', 'Safari 19, iOS, phone'], ['order', 'Safari 19, iOS, phone'], ['webhook', null], ['run', null]]);
    assert.equal(mail.sent.length, 3);
    assert.doesNotMatch(mail.sent.join(''), /Safari|iOS|phone/);
  });
});
