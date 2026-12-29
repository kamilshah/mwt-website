// Runs integrations/google-sheet/GiftAid.gs in node:vm with stand-ins for the Google services it uses
// (SpreadsheetApp, LockService, MailApp, PropertiesService, Utilities). Shared by tests/unit/giftaid.test.mjs and
// tests/unit/giftaid-golden.test.mjs. The script itself is never changed or copied.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const DECLARATION_HEADERS = ['Received', 'Reference', 'Title', 'First name', 'Surname', 'House name or number', 'Street', 'Town or city', 'Postcode', 'Email', 'Declaration wording', 'Last donation date', 'Status', 'Notes'];
/** The Donations tab as first created, before the export adds "Claimed in". */
export const DONATION_HEADERS = ['Date', 'Amount (£)', 'Fund', 'Channel', 'Donor email', 'Surname', 'Postcode', 'Gift Aid', 'Matched declaration', 'Notes'];

/** Web app URL the online donations feed tests post to (T-088); never contacted, the fake fetch below answers. */
export const GIFTAID_URL = 'https://script.google.com/macros/s/test-giftaid-deployment/exec';

/**
 * Loads GiftAid.gs with fake Google services. `rows` are Declarations rows, `donations` Donations rows.
 * `lock.available = false` makes tryLock fail (the online donations feed, T-088).
 */
export function loadGiftAidScript({ secret, rows = [], donations = null, now = Date.now(), clock = { now }, recipients = 'treasurer', lock = { available: true } } = {}) {
  const sheetRows = [[...DECLARATION_HEADERS], ...rows];
  const sent = [];
  const highlighted = [];
  /** A fake tab; `colours` records each row's background (null = cleared). */
  const makeSheet = (data, log) => ({
    data,
    colours: {},
    appendRow(row) {
      if (this.failAppendAfter !== undefined && this.failAppendAfter-- <= 0) throw new Error('simulated Sheet failure');
      data.push([...row]); // a copy, as Sheets stores values (never the script's own array)
    },
    getDataRange: () => ({ getValues: () => data.map((r) => [...r]) }),
    getRange(row, col) {
      return {
        setValue: (v) => {
          data[row - 1][col - 1] = v;
        },
        setBackground: (c) => {
          this.colours[row] = c;
          if (log && c) log.push(row);
        },
      };
    },
    deleteRow: () => {
      throw new Error('the script must never delete rows');
    },
    setFrozenRows: () => {},
  });
  const sheets = { Declarations: makeSheet(sheetRows, highlighted) };
  if (donations) sheets.Donations = makeSheet([[...DONATION_HEADERS], ...donations]);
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
    isNaN,
    Utilities: {
      computeHmacSha256Signature: (msg, key) => [...createHmac('sha256', key).update(msg).digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ WEBHOOK_SECRET: secret, REVIEW_RECIPIENTS: recipients })[k] ?? null }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name) => sheets[name] ?? null,
        insertSheet: (name) => (sheets[name] = makeSheet([])),
        getUrl: () => 'https://docs.google.com/spreadsheets/d/x',
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => lock.available, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => ({ text }) }) },
    MailApp: { sendEmail: (m) => sent.push(m) },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('integrations/google-sheet/GiftAid.gs', 'utf8'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  /** A fake fetch for the online donations feed (T-088): hands the body to doPost. `transport.after` can throw. */
  const transport = { calls: 0, bodies: [], texts: [], after: null };
  const fetch = async (url, init) => {
    transport.calls++;
    if (url !== GIFTAID_URL || init.method !== 'POST') throw new Error('unexpected request');
    transport.bodies.push(init.body);
    const text = context.doPost({ postData: { contents: init.body } }).text;
    transport.texts.push(text);
    if (transport.after) transport.after(text);
    return { ok: true, status: 200, text: async () => text };
  };
  return { context, post, sheetRows, sent, highlighted, sheets, fetch, transport };
}
