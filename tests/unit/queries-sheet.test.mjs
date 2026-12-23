// REQ-DATA-001 (#133): the failure-events Apps Script (integrations/google-sheet/Code.gs), run here in a sandbox
// with stand-ins for Google's services, stores no contact enquiry even when the request is correctly signed.
// Events and alerts themselves are tested in tests/unit/ops-events.test.mjs.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { postSignedRecord, sheetConfigured, signRecord } from '../../lib/contact/sheet.ts';

const SECRET = 'test-secret-value-0123456789';
const URL = 'https://script.google.com/macros/s/abc/exec';
const ENV = { SHEETS_WEBHOOK_URL: URL, SHEETS_WEBHOOK_SECRET: SECRET };
const EVENT = { kind: 'contact', outcome: 'email-failed', status: '500' };
// What the website sent before #133. Synthetic values only; the address is assembled at runtime.
const ENQUIRY = {
  title: 'Dr',
  name: 'A Visitor',
  email: ['visitor', 'example.org'].join('@'),
  subject: 'Gift Aid',
  message: 'A question about receipts.',
  copyRequested: true,
  emailed: true,
};

/** Loads Code.gs with fake Google services. `triggers` lists the timed functions already installed. */
function loadAppsScript({ secret = SECRET, now = Date.now(), triggers = [] } = {}) {
  const tabs = {};
  let installed = [...triggers];
  const timer = (fn) => {
    const chain = { timeBased: () => chain, everyDays: () => chain, everyHours: () => chain, atHour: () => chain, create: () => installed.push(fn) };
    return chain;
  };
  const context = {
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    JSON, Math, String, Number, Object,
    Utilities: { computeHmacSha256Signature: (m, k) => [...createHmac('sha256', k).update(m).digest()].map((b) => (b > 127 ? b - 256 : b)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'WEBHOOK_SECRET' ? secret : null) }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => tabs[n] ?? null,
        insertSheet: (n) => (tabs[n] = { rows: [], appendRow: (r) => tabs[n].rows.push(r), setFrozenRows: () => {} }),
      }),
    },
    ScriptApp: {
      getProjectTriggers: () => installed.map((fn) => ({ getHandlerFunction: () => fn })),
      deleteTrigger: (t) => (installed = installed.filter((fn) => fn !== t.getHandlerFunction())),
      newTrigger: timer,
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => ({ text }) }) },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('integrations/google-sheet/Code.gs', 'utf8'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { context, post, tabs, triggers: () => [...installed].sort() };
}

async function signed(id, record, ts = Date.now()) {
  let body;
  await postSignedRecord(URL, SECRET, ts, id, record, async (_url, init) => {
    body = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  });
  return body;
}

describe('the failure-events script stores no enquiry (REQ-DATA-001, #133)', () => {
  it('refuses a correctly signed enquiry, with its old reference or dressed up as an event', async () => {
    for (const id of ['Q-0a1b2c3d', 'E-0a1b2c3d']) {
      const body = await signed(id, ENQUIRY);
      assert.equal(body.sig, await signRecord(SECRET, body.ts, id, ENQUIRY), 'the signature itself is good');
      const gs = loadAppsScript({ now: body.ts });
      const answer = gs.post(body);
      assert.deepEqual(answer, { ok: false, error: 'bad-request' }, id);
      assert.deepEqual(gs.tabs, {}, 'nothing is written');
    }
  });

  it('has no Queries tab, weekly report or enquiry clean-up left', () => {
    const { context } = loadAppsScript();
    for (const name of ['sheet_', 'weeklyReport', 'purgeOldQueries']) assert.equal(context[name], undefined, name);
  });

  it('setup removes the timers an earlier version installed, and never installs one twice', () => {
    const gs = loadAppsScript({ triggers: ['weeklyReport', 'purgeOldQueries', 'checkOpsAlerts', 'someoneElsesTimer'] });
    gs.context.setup();
    gs.context.setup();
    assert.deepEqual(gs.triggers(), ['checkOpsAlerts', 'purgeOldOpsEvents', 'someoneElsesTimer']);
    assert.deepEqual(Object.keys(gs.tabs), ['Ops events']);
  });
});

describe('signed requests from the website (lib/contact/sheet.ts)', () => {
  it('are off unless both settings are present and the URL is an Apps Script URL', () => {
    assert.equal(sheetConfigured({}), false);
    assert.equal(sheetConfigured({ SHEETS_WEBHOOK_URL: URL }), false);
    assert.equal(sheetConfigured({ ...ENV, SHEETS_WEBHOOK_URL: 'https://example.com/exec' }), false);
    assert.equal(sheetConfigured(ENV), true);
  });

  it('are refused with a wrong signature, a changed record, an old time or no secret', async () => {
    const body = await signed('E-0a1b2c3d', EVENT);
    const gs = loadAppsScript({ now: body.ts });
    assert.equal(gs.post({ ...body, sig: '0'.repeat(64) }).error, 'bad-signature');
    assert.equal(gs.post({ ...body, record: { ...EVENT, kind: 'gift-aid' } }).error, 'bad-signature');
    assert.equal(loadAppsScript({ now: body.ts + 6 * 60 * 1000 }).post(body).error, 'stale');
    assert.equal(loadAppsScript({ secret: null, now: body.ts }).post(body).error, 'not-configured');
    assert.deepEqual(gs.tabs, {});
    assert.deepEqual(gs.post(body), { ok: true, id: 'E-0a1b2c3d' });
  });

  it('report failure without throwing when Google cannot be reached', async () => {
    const result = await postSignedRecord(URL, SECRET, Date.now(), 'E-0a1b2c3d', EVENT, async () => {
      throw new Error('down');
    });
    assert.deepEqual(result, { saved: false, status: 'unreachable' });
  });
});
