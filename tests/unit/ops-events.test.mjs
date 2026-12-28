// T-035: failure events from the website's functions (lib/contact/opsEvent.ts) and the alerts the failure-events
// Apps Script sends from them (integrations/google-sheet/Code.gs, checkOpsAlerts). Events and alerts must never
// carry personal data, and only server-side failures are reported.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import vm from 'node:vm';
import { OPS_OUTCOMES, reportFailure, resetOpsThrottle } from '../../lib/contact/opsEvent.ts';

const SECRET = 'test-secret-value-0123456789';
const URL = 'https://script.google.com/macros/s/abc/exec';
const ENV = { SHEETS_WEBHOOK_URL: URL, SHEETS_WEBHOOK_SECRET: SECRET };
const HOUR = 60 * 60 * 1000;

/** Code.gs with named tabs and a writable property store. */
function loadAppsScript({ props = { WEBHOOK_SECRET: SECRET, ALERT_RECIPIENTS: 'on-call' }, now = Date.now() } = {}) {
  const tabs = {};
  const tab = (name) => {
    const rows = [];
    return (tabs[name] ??= {
      rows,
      appendRow: (r) => rows.push(r),
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      deleteRow: (n) => rows.splice(n - 1, 1),
      setFrozenRows: () => {},
    });
  };
  const store = { ...props };
  const sent = [];
  const logged = [];
  const context = {
    Date: class extends Date {
      constructor(...a) {
        super(...(a.length ? a : [now]));
      }
      static now() {
        return now;
      }
    },
    JSON, Math, String, Number, Object,
    Utilities: { getUuid: () => randomUUID(), computeHmacSha256Signature: (m, k) => [...createHmac('sha256', k).update(m).digest()].map((b) => (b > 127 ? b - 256 : b)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => store[k] ?? null, setProperty: (k, v) => (store[k] = v) }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => tabs[n] ?? null, insertSheet: (n) => tab(n), getUrl: () => 'u' }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => ({ text }) }) },
    Logger: { log: (text) => logged.push(String(text)) },
    MailApp: { sendEmail: (m) => sent.push(m) },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('integrations/google-sheet/Code.gs', 'utf8'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { context, post, tabs, sent, store, logged };
}

/** What the website sends for one failure. */
async function websiteEvent(kind, outcome, status, now = Date.now()) {
  let body;
  const sent = await reportFailure(kind, outcome, status, ENV, async (_url, init) => {
    body = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  }, () => now);
  return { sent, body };
}

beforeEach(() => resetOpsThrottle());

describe('failure events from the functions (T-035)', () => {
  it('sends a signed event with only form, failure and status', async () => {
    const { sent, body } = await websiteEvent('contact', 'email-failed', 500);
    assert.equal(sent, true);
    assert.match(body.id, /^E-[0-9a-f]{8}$/);
    assert.deepEqual(body.record, { kind: 'contact', outcome: 'email-failed', status: '500' });
  });

  it('cannot carry free text: an odd status becomes "other", unknown forms or failures send nothing', async () => {
    const odd = await websiteEvent('gift-aid', 'sheet-failed', `${['visitor', 'example.org'].join('@')} said hi`);
    assert.equal(odd.body.record.status, 'other');
    assert.equal((await websiteEvent('contact', 'visitor-typo', 400)).sent, false);
    assert.equal((await websiteEvent('newsletter', 'email-failed', 500)).sent, false);
  });

  it('sends each kind of failure at most once a minute per instance, and nothing when the Sheet is not set up', async () => {
    const t = Date.now();
    assert.equal((await websiteEvent('contact', 'email-failed', 500, t)).sent, true);
    assert.equal((await websiteEvent('contact', 'email-failed', 500, t + 30_000)).sent, false);
    assert.equal((await websiteEvent('contact', 'sheet-failed', 500, t + 30_000)).sent, true, 'different failure');
    assert.equal((await websiteEvent('contact', 'email-failed', 500, t + 61_000)).sent, true);
    assert.equal(await reportFailure('contact', 'email-failed', 500, {}, async () => assert.fail('no call')), false);
  });

  it('never throws, even when the network fails', async () => {
    assert.equal(await reportFailure('contact', 'email-failed', 500, ENV, async () => { throw new Error('down'); }), false);
  });
});

describe('the Apps Script stores events and alerts on repeats (T-035)', () => {
  it('stores a signed event in the "Ops events" tab, and refuses bad signatures, unknown values and extra fields', async () => {
    const { body } = await websiteEvent('contact', 'email-failed', 500);
    const gs = loadAppsScript({ now: body.ts + 1000 });
    assert.deepEqual(gs.post(body), { ok: true, id: body.id });
    assert.deepEqual(Array.from(gs.tabs['Ops events'].rows.at(-1).slice(1)), [body.id, 'contact', 'email-failed', '500']);
    assert.equal(gs.post({ ...body, sig: '0'.repeat(64) }).error, 'bad-signature');
    assert.equal(gs.tabs.Queries, undefined, 'an event never goes into the Queries tab');
  });

  it('refuses a validly signed event that carries anything extra', async () => {
    const ts = Date.now();
    const record = { kind: 'contact', outcome: 'email-failed', status: '500', name: 'A Visitor' };
    const sig = [...createHmac('sha256', SECRET).update(`${ts}.E-0a1b2c3d.${JSON.stringify(record)}`).digest()].map((b) => b.toString(16).padStart(2, '0')).join('');
    const gs = loadAppsScript({ now: ts });
    assert.equal(gs.post({ v: 1, ts, id: 'E-0a1b2c3d', record, sig }).error, 'bad-request');
    assert.equal(gs.tabs['Ops events'], undefined);
  });

  it('alerts once when one form fails 3 times in an hour, then stays quiet for 6 hours', async () => {
    const now = Date.now();
    const gs = loadAppsScript({ now });
    const sheet = gs.context.opsSheet_();
    for (const mins of [50, 20, 5]) sheet.appendRow([new Date(now - mins * 60_000), 'E-00000000', 'contact', 'email-failed', '500']);
    sheet.appendRow([new Date(now - 2 * HOUR), 'E-00000001', 'gift-aid', 'sheet-failed', '500']);
    assert.deepEqual(Array.from(gs.context.checkOpsAlerts(now)), ['contact']);
    assert.equal(gs.sent.length, 1);
    assert.equal(gs.sent[0].to, 'on-call');
    assert.match(gs.sent[0].subject, /contact form failures/);
    assert.match(gs.sent[0].body, /3 failure\(s\)[\s\S]*email-failed: 3/);
    assert.deepEqual(Array.from(gs.context.checkOpsAlerts(now + HOUR)), [], 'quiet period');
    assert.deepEqual(Array.from(gs.context.checkOpsAlerts(now + 7 * HOUR)), [], 'old failures have left the window');
  });

  it('alerts at once on a wrong spam-check key, and not on fewer than 3 ordinary failures', async () => {
    const now = Date.now();
    const gs = loadAppsScript({ now });
    const sheet = gs.context.opsSheet_();
    sheet.appendRow([new Date(now - 60_000), 'E-1', 'contact', 'email-failed', '500']);
    sheet.appendRow([new Date(now - 60_000), 'E-2', 'contact', 'email-failed', '500']);
    assert.deepEqual(Array.from(gs.context.checkOpsAlerts(now)), []);
    sheet.appendRow([new Date(now - 60_000), 'E-3', 'gift-aid', 'verification-misconfigured', 'invalid-input-secret']);
    assert.deepEqual(Array.from(gs.context.checkOpsAlerts(now)), ['gift-aid']);
  });

  it('sends nothing when ALERT_RECIPIENTS is not set, whatever an earlier version left behind', () => {
    const now = Date.now();
    const none = loadAppsScript({ now, props: { WEBHOOK_SECRET: SECRET, REPORT_RECIPIENTS: 'report-team' } });
    const sheet = none.context.opsSheet_();
    for (let i = 0; i < 3; i++) sheet.appendRow([new Date(now - 60_000), `E-${i}`, 'contact', 'email-failed', '500']);
    assert.deepEqual(Array.from(none.context.checkOpsAlerts(now)), []);
    assert.equal(none.sent.length, 0);
  });

  it('alert emails hold counts and fixed words only', () => {
    const now = Date.now();
    const gs = loadAppsScript({ now });
    const sheet = gs.context.opsSheet_();
    for (const outcome of OPS_OUTCOMES) sheet.appendRow([new Date(now - 60_000), 'E-x', 'gift-aid', outcome, '500']);
    gs.context.checkOpsAlerts(now);
    assert.doesNotMatch(gs.sent[0].body, /@|E-x|\\d{2}:\\d{2}/);
  });

  it('deletes events older than 90 days with the nightly clean-up', () => {
    const now = Date.now();
    const gs = loadAppsScript({ now });
    const sheet = gs.context.opsSheet_();
    sheet.appendRow([new Date(now - 91 * 24 * HOUR), 'E-old', 'contact', 'email-failed', '500']);
    sheet.appendRow([new Date(now - 24 * HOUR), 'E-new', 'contact', 'email-failed', '500']);
    gs.context.purgeOldOpsEvents();
    assert.deepEqual(sheet.rows.slice(1).map((r) => r[1]), ['E-new']);
  });
});

describe('generateSecret (#133)', () => {
  it('saves a long random secret as a script property and never logs or returns it', () => {
    const { context, store, logged } = loadAppsScript({ props: {} });
    assert.equal(context.generateSecret(), undefined);
    const secret = store.WEBHOOK_SECRET;
    assert.match(secret, /^[0-9a-f]{64}$/);
    assert.equal(context.generateSecret(), undefined);
    assert.equal(store.WEBHOOK_SECRET, secret, 'a second run keeps the secret');
    assert.equal(logged.length, 2);
    for (const line of logged) assert.ok(!line.includes(secret), 'the secret is not in the log');
  });
});
