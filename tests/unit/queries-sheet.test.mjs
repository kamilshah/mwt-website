// T-011 / T-013: the website's signed request (lib/contact/sheet.ts) and the Apps Script that receives it
// (integrations/google-sheet/Code.gs), run here in a sandbox with stand-ins for Google's services.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { saveToSheet, sheetConfigured, signRecord } from '../../lib/contact/sheet.ts';

const SECRET = 'test-secret-value-0123456789';
const URL = 'https://script.google.com/macros/s/abc/exec';
const ENV = { SHEETS_WEBHOOK_URL: URL, SHEETS_WEBHOOK_SECRET: SECRET };
// Synthetic values only; the address is assembled at runtime.
const RECORD = {
  title: 'Dr',
  name: 'A Visitor',
  email: ['visitor', 'example.org'].join('@'),
  subject: 'Gift Aid',
  message: 'A question about receipts.',
  copyRequested: true,
  emailed: true,
};

/** Loads Code.gs with fake Google services. Returns the script's functions and what it did. */
function loadAppsScript({ secret = SECRET, recipients = 'accounts-team', rows = [], now = Date.now() } = {}) {
  const sheetRows = [['Received', 'Reference', 'Title', 'Name', 'Email', 'Subject', 'Message', 'Copy requested', 'Status', 'Notes'], ...rows];
  const sent = [];
  const deleted = [];
  const otherTabs = {};
  const sheet = {
    appendRow: (row) => sheetRows.push(row),
    getDataRange: () => ({ getValues: () => sheetRows.map((r) => [...r]) }),
    deleteRow: (n) => {
      deleted.push(n);
      sheetRows.splice(n - 1, 1);
    },
    setFrozenRows: () => {},
  };
  const context = {
    Date: class extends Date {
      constructor(...a) {
        super(...(a.length ? a : [now]));
      }
      static now() {
        return now;
      }
    },
    JSON,
    Math,
    String,
    Number,
    Utilities: {
      computeHmacSha256Signature: (msg, key) => [...createHmac('sha256', key).update(msg).digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => ({ WEBHOOK_SECRET: secret, REPORT_RECIPIENTS: recipients })[k] ?? null }),
    },
    SpreadsheetApp: {
      // The "Queries" tab is the sheet above; any other tab (e.g. "Ops events", T-035) is a separate empty one.
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => (name === 'Queries' ? sheet : (otherTabs[name] ?? null)),
        insertSheet: (name) => (name === 'Queries' ? sheet : (otherTabs[name] = { appendRow: () => {}, getDataRange: () => ({ getValues: () => [] }), deleteRow: () => {}, setFrozenRows: () => {} })),
        getUrl: () => 'https://docs.google.com/spreadsheets/d/sheet-id',
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ setMimeType: () => ({ text }) }),
    },
    MailApp: { sendEmail: (m) => sent.push(m) },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('integrations/google-sheet/Code.gs', 'utf8'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { context, post, sheetRows, sent, deleted };
}

/** Captures what the website sends, then hands it to the Apps Script. */
async function websiteRequest(record = RECORD, now = Date.now()) {
  let body;
  await saveToSheet(record, ENV, async (_url, init) => {
    body = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  }, () => now, () => 'Q-0a1b2c3d');
  return body;
}

describe('website -> queries Sheet', () => {
  it('is off unless both settings are present and the URL is an Apps Script URL', () => {
    assert.equal(sheetConfigured({}), false);
    assert.equal(sheetConfigured({ SHEETS_WEBHOOK_URL: URL }), false);
    assert.equal(sheetConfigured({ ...ENV, SHEETS_WEBHOOK_URL: 'https://example.com/exec' }), false);
    assert.equal(sheetConfigured(ENV), true);
  });

  it('signs the request so that the Apps Script accepts it and appends one row', async () => {
    const body = await websiteRequest();
    assert.equal(body.sig, await signRecord(SECRET, body.ts, body.id, body.record));
    const gs = loadAppsScript({ now: body.ts + 1000 });
    assert.deepEqual(gs.post(body), { ok: true, id: 'Q-0a1b2c3d' });
    const row = gs.sheetRows.at(-1);
    assert.deepEqual(Array.from(row.slice(1)), ['Q-0a1b2c3d', 'Dr', 'A Visitor', RECORD.email, 'Gift Aid', 'A question about receipts.', 'Yes', 'New', '', 'Yes']);
  });

  it('refuses a wrong signature, a tampered record, an old request or a missing secret', async () => {
    const body = await websiteRequest();
    const gs = loadAppsScript({ now: body.ts });
    assert.equal(gs.post({ ...body, sig: '0'.repeat(64) }).error, 'bad-signature');
    assert.equal(gs.post({ ...body, record: { ...body.record, name: 'Someone else' } }).error, 'bad-signature');
    assert.equal(loadAppsScript({ now: body.ts + 6 * 60 * 1000 }).post(body).error, 'stale');
    assert.equal(loadAppsScript({ secret: null, now: body.ts }).post(body).error, 'not-configured');
    assert.equal(gs.sheetRows.length, 1, 'nothing appended');
  });

  it('stores formula-like text as plain text (spreadsheet formula injection)', async () => {
    const body = await websiteRequest({ ...RECORD, name: '=HYPERLINK("x")', message: '+cmd and more text' });
    const gs = loadAppsScript({ now: body.ts });
    gs.post(body);
    const row = gs.sheetRows.at(-1);
    assert.equal(row[3], `'=HYPERLINK("x")`);
    assert.equal(row[6], "'+cmd and more text");
  });

  it('reports failure without throwing when Google cannot be reached', async () => {
    const result = await saveToSheet(RECORD, ENV, async () => {
      throw new Error('down');
    });
    assert.deepEqual(result, { saved: false, status: 'unreachable' });
    assert.deepEqual(await saveToSheet(RECORD, {}, async () => assert.fail('no call')), { saved: false, status: 'off' });
  });
});

describe('weekly report and 12-month retention (Code.gs)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 7, 8); // a Monday
  const row = (daysAgo, status = 'New', emailed = 'Yes') => [new Date(now - daysAgo * DAY), 'Q-00000000', '', 'A Visitor', 'v@x', 'Gift Aid', 'msg', 'No', status, '', emailed];

  it('emails counts and a link only, never names, emails or messages', () => {
    const gs = loadAppsScript({ now, rows: [row(1), row(3, 'Done'), row(20)] });
    gs.context.weeklyReport();
    assert.equal(gs.sent.length, 1);
    const { to, subject, body } = gs.sent[0];
    assert.equal(to, 'accounts-team');
    assert.match(subject, /weekly summary/);
    assert.match(body, /New contact queries: 2/);
    assert.match(body, /still marked "New": 2/);
    assert.match(body, /docs\.google\.com\/spreadsheets/);
    for (const pii of ['A Visitor', 'v@x', 'msg']) assert.ok(!body.includes(pii), pii);
    assert.doesNotMatch(body, /not emailed/, 'no failure line when every query was emailed');
  });

  it('counts queries from the last week that were saved but not emailed (T-035)', () => {
    const gs = loadAppsScript({ now, rows: [row(1, 'New', 'No'), row(2), row(30, 'New', 'No'), row(4, 'New', '')] });
    gs.context.weeklyReport();
    assert.match(gs.sent[0].body, /Saved but not emailed to the inbox \(follow these up in the Sheet\): 1\n/);
  });

  it('stores whether the notification email went out, and leaves it blank for older website versions', async () => {
    const body = await websiteRequest({ ...RECORD, emailed: false });
    const gs = loadAppsScript({ now: body.ts + 1000 });
    gs.post(body);
    assert.equal(gs.sheetRows.at(-1)[10], 'No');
    const older = { ...RECORD };
    delete older.emailed;
    const body2 = await websiteRequest(older);
    gs.post(body2);
    assert.equal(gs.sheetRows.at(-1)[10], '');
  });

  it('sends nothing in a week with no new queries, or without recipients', () => {
    const quiet = loadAppsScript({ now, rows: [row(10)] });
    quiet.context.weeklyReport();
    assert.equal(quiet.sent.length, 0);
    const noRecipients = loadAppsScript({ now, recipients: null, rows: [row(1)] });
    noRecipients.context.weeklyReport();
    assert.equal(noRecipients.sent.length, 0);
  });

  it('deletes queries older than 12 months and keeps the rest', () => {
    const gs = loadAppsScript({ now, rows: [row(10), row(400), row(364), row(366)] });
    assert.equal(gs.context.purgeOldQueries(), 2);
    assert.deepEqual(gs.sheetRows.slice(1).map((r) => Math.round((now - r[0].getTime()) / DAY)), [10, 364]);
  });
});
