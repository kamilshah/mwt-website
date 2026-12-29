// Runs integrations/google-sheet/Donations.gs in node:vm with stand-ins for the Google services it uses
// (SpreadsheetApp, LockService, PropertiesService, Utilities, ContentService), modelled on giftaid-apps-script.mjs.
// `fetch` is a fake web-app transport for lib/donation/appsScriptLedger.ts: it hands the request body to doPost
// and returns the script's answer, so the Cloudflare-side adapter is tested against the real script. The script
// itself is never changed or copied. No network, no Google calls.
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const LEDGER_URL = 'https://script.google.com/macros/s/test-deployment/exec';
export const LEDGER_SECRET = 'test-donations-secret';

/** A fake tab. Rows are arrays; getValues returns copies; deleting rows always throws. */
function makeSheet(data) {
  const sheet = {
    data,
    appendRow(row) {
      if (sheet.failAppendAfter !== undefined && sheet.failAppendAfter-- <= 0) throw new Error('simulated Sheet failure');
      data.push([...row]);
    },
    getDataRange: () => ({ getValues: () => data.map((r) => [...r]) }),
    getLastRow: () => data.length,
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValue: () => data[row - 1]?.[col - 1],
        setValue: (v) => {
          data[row - 1][col - 1] = v;
        },
        setValues: (values) => {
          if (values.length !== numRows || values.some((r) => r.length !== numCols)) throw new Error('range size mismatch');
          values.forEach((r, i) => r.forEach((v, j) => (data[row - 1 + i][col - 1 + j] = v)));
        },
      };
    },
    deleteRow: () => {
      throw new Error('the script must never delete rows');
    },
    deleteRows: () => {
      throw new Error('the script must never delete rows');
    },
    clear: () => {
      throw new Error('the script must never clear a tab');
    },
    setFrozenRows: () => {},
  };
  return sheet;
}

/**
 * Loads Donations.gs. `clock.now` is read on every call, so tests can move time on. `lock.available = false`
 * makes tryLock fail (another execution holds the script lock). `answer` is the button pressed in a Yes/No dialog, and
 * `ui: false` means no Sheet is open to show one. `props`, `dialogs` and `logged` record what the script did.
 */
export function loadDonationsScript({ secret = LEDGER_SECRET, clock = { now: Date.UTC(2026, 11, 6, 12) }, lock = { available: true }, answer = 'NO', ui = true } = {}) {
  const props = secret ? { WEBHOOK_SECRET: secret } : {};
  const dialogs = [];
  const logged = [];
  const log = (...a) => logged.push(a.join(' '));
  const sheets = {};
  const lockLog = [];
  // The recovery menu (T-101): who is signed in, the menu's items, and what the person does in each dialog in turn: text
  // for a prompt, 'YES' or 'NO' for a question, null to close it. With none left, a question gets `answer`.
  const user = { email: '' };
  const menu = [];
  const answers = [];
  // The one-minute trigger (T-096): `outgoing.answer` decides what the website's reply is.
  const outgoing = { calls: [], answer: () => ({ code: 200, text: '{}' }) };
  const triggers = [];
  const context = {
    Date: class extends Date {
      constructor(...a) {
        super(...(a.length ? a : [clock.now]));
      }
      static now() {
        return clock.now;
      }
    },
    JSON,
    Math,
    String,
    Number,
    Object,
    Array,
    isFinite,
    isNaN,
    Logger: { log },
    console: { log, info: log, warn: log, error: log },
    Utilities: {
      formatDate: (d) => new Date(d).toISOString(),
      getUuid: () => randomUUID(),
      computeHmacSha256Signature: (msg, key) => [...createHmac('sha256', key).update(msg).digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => (props[k] = v) }) },
    Session: { getActiveUser: () => ({ getEmail: () => user.email }) },
    UrlFetchApp: {
      fetch: (url, options) => {
        outgoing.calls.push({ url, options });
        const { code, text } = outgoing.answer(outgoing.calls.length);
        return { getResponseCode: () => code, getContentText: () => text };
      },
    },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (name) => ({ timeBased: () => ({ everyMinutes: (minutes) => ({ create: () => triggers.push({ minutes, getHandlerFunction: () => name }) }) }) }),
    },
    SpreadsheetApp: {
      flush: () => {},
      getUi: () => {
        if (!ui) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.');
        return {
          Button: { YES: 'YES', NO: 'NO', OK: 'OK', CANCEL: 'CANCEL', CLOSE: 'CLOSE' },
          ButtonSet: { YES_NO: 'YES_NO', OK: 'OK', OK_CANCEL: 'OK_CANCEL' },
          createMenu: (name) => {
            const builder = { addItem: (label, fn) => (menu.push([name, label, fn]), builder), addToUi: () => {} };
            return builder;
          },
          prompt: (title, text, buttons) => {
            dialogs.push({ title, text, buttons });
            const typed = answers.shift() ?? null;
            return { getSelectedButton: () => (typed === null ? 'CLOSE' : 'OK'), getResponseText: () => typed ?? '' };
          },
          alert: (title, text, buttons) => {
            dialogs.push({ title, text, buttons });
            if (buttons !== 'YES_NO') return 'OK';
            return answers.length > 0 ? (answers.shift() ?? 'CLOSE') : answer;
          },
        };
      },
      getActiveSpreadsheet: () => ({
        getSpreadsheetTimeZone: () => 'Europe/London',
        getSheetByName: (name) => sheets[name] ?? null,
        insertSheet: (name) => (sheets[name] = makeSheet([])),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: (ms) => {
          lockLog.push(['try', ms]);
          return lock.available;
        },
        waitLock: () => {
          throw new Error('Donations.gs uses tryLock with a bounded wait');
        },
        releaseLock: () => lockLog.push(['release']),
      }),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => ({ text }) }) },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('integrations/google-sheet/Donations.gs', 'utf8'), context);

  /** Raw doPost with a string body; returns the parsed answer and the raw text. */
  const postRaw = (contents) => {
    const text = context.doPost({ postData: { contents } }).text;
    return { text, body: JSON.parse(text) };
  };
  const post = (body) => postRaw(JSON.stringify(body)).body;

  /** A fake fetch for the adapter. `transport.before/after` can throw to simulate a lost request or a lost answer. */
  const transport = { calls: 0, before: null, after: null };
  const fetch = async (url, init) => {
    transport.calls++;
    if (url !== LEDGER_URL || init.method !== 'POST') throw new Error('unexpected request');
    if (transport.before) transport.before(init);
    const text = context.doPost({ postData: { contents: init.body } }).text;
    if (transport.after) transport.after(text);
    return { ok: true, status: 200, text: async () => text };
  };

  return { context, post, postRaw, fetch, transport, sheets, lockLog, clock, lock, props, outgoing, triggers, dialogs, logged, user, menu, answers };
}

/** A signed request body, signed like lib/contact/sheet.ts signRecord. */
export function signedBody(record, { secret = LEDGER_SECRET, ts, id = 'DR-00000000000000a1' }) {
  const sig = createHmac('sha256', secret).update(`${ts}.${id}.${JSON.stringify(record)}`).digest('hex');
  return { v: 1, ts, id, record, sig };
}

export const LEDGER_ENV = { DONATION_LEDGER_URL: LEDGER_URL, DONATION_LEDGER_SECRET: LEDGER_SECRET };
