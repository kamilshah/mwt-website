// T-042 (specs/05-gift-aid.md): Gift Aid declaration form. Declaration wording matches the spec, validation,
// the function's flow (Sheet first, then the donor confirmation and the internal notice), HTML escaping,
// zero personal data in logs, and the Apps Script that stores declarations (run with stand-ins for Google).
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import vm from 'node:vm';
import { handleGiftAid } from '../../functions/api/gift-aid.ts';
import { DECLARATION, DECLARATION_NOTES, DECLARATION_VERSION } from '../../lib/giftaid/declaration.ts';
import { declarationDate, renderDonorConfirmation, renderInternalNotice } from '../../lib/giftaid/emailTemplate.ts';
import { saveDeclaration } from '../../lib/giftaid/sheet.ts';
import { declared, normaliseGiftAid, normalisePostcode, validateGiftAid } from '../../lib/giftaid/validate.ts';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

const ORIGIN = 'https://mercywelfaretrust.com';
const PUBLIC_EMAIL = ['info', 'mercywelfaretrust.com'].join('@');
// Synthetic values only, assembled at runtime: no real person and no literal address in the repository.
const DONOR_EMAIL = ['donor', 'example.org'].join('@');
const NOTIFY = ['giftaid-team', 'example.net'].join('@');
const SENDER = ['website', 'example.net'].join('@');
const SECRET = 'test-secret-value-0123456789';
const SHEET_URL = 'https://script.google.com/macros/s/abc/exec';
const VALID = {
  title: 'Ms',
  firstName: 'Aisha',
  surname: "O'Neill-Khan",
  houseNameOrNumber: 'Rose Cottage',
  street: 'Example Lane',
  town: 'Example Town',
  postcode: SAMPLE_POSTCODE.toLowerCase().replace(' ', ''),
  email: DONOR_EMAIL,
  declaration: true,
  turnstileToken: 'token',
};
const ENV = {
  CONTACT_FROM_EMAIL: SENDER,
  GIFTAID_NOTIFY_EMAIL: NOTIFY,
  GMAIL_CLIENT_ID: 'client-id',
  GMAIL_CLIENT_SECRET: 'client-secret',
  GMAIL_REFRESH_TOKEN: 'refresh-token',
  GIFTAID_SHEETS_WEBHOOK_URL: SHEET_URL,
  GIFTAID_SHEETS_WEBHOOK_SECRET: SECRET,
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
};
const NOW = new Date('2026-12-01T10:00:00Z');

const squash = (s) => s.replace(/\s+/g, ' ').trim();

function decodeRaw(raw) {
  const mime = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const [head] = mime.split('\r\n\r\n');
  const headers = Object.fromEntries(head.split('\r\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]));
  const parts = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((m) =>
    Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8'),
  );
  return { headers, text: parts[0], html: parts[1] };
}

/** Turnstile, the Gift Aid Sheet, Google token exchange and Gmail send. */
function fakeFetch({ sheetOk = true, sendStatus = 200, turnstile = true } = {}) {
  const sheet = [];
  const emails = [];
  const fn = async (url, init) => {
    if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: turnstile }) };
    if (url === SHEET_URL) {
      sheet.push(JSON.parse(init.body));
      return { ok: sheetOk, status: sheetOk ? 200 : 500, json: async () => ({ ok: sheetOk }) };
    }
    if (url.includes('oauth2')) return { ok: true, status: 200, json: async () => ({ access_token: 'access' }) };
    emails.push(decodeRaw(JSON.parse(init.body).raw));
    return { ok: sendStatus === 200, status: sendStatus };
  };
  return Object.assign(fn, { sheet, emails });
}

function request(body, { origin = ORIGIN } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}/api/gift-aid`, { method: 'POST', headers, body: JSON.stringify(body) });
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

function assertNoPersonalData(text) {
  for (const value of [VALID.firstName, VALID.surname, VALID.houseNameOrNumber, VALID.street, VALID.town, DONOR_EMAIL, NOTIFY, normalisePostcode(VALID.postcode)])
    assert.ok(!text.includes(value), 'personal data must not appear');
}

describe('declaration wording', () => {
  it('is copied verbatim from specs/05-gift-aid.md §2', () => {
    const spec = squash(readFileSync('specs/05-gift-aid.md', 'utf8').replace(/^> ?/gm, ''));
    assert.ok(spec.includes(squash(DECLARATION)), 'declaration paragraph');
    assert.ok(spec.includes(squash(DECLARATION_NOTES)), 'cancellation and higher-rate paragraph');
    assert.ok(DECLARATION_NOTES.includes(PUBLIC_EMAIL));
  });
});

describe('validation', () => {
  it('accepts a complete declaration and normalises the postcode', () => {
    const v = normaliseGiftAid(VALID);
    assert.equal(v.postcode, SAMPLE_POSTCODE);
    assert.deepEqual(validateGiftAid(v, declared(VALID)), {});
  });

  it('requires every field except title, a UK postcode and the declaration tick, with fixed messages', () => {
    const errors = validateGiftAid(normaliseGiftAid({ title: 'Lord', postcode: 'not a postcode', email: 'nope' }), declared({}));
    assert.deepEqual(Object.keys(errors).sort(), ['declaration', 'email', 'firstName', 'houseNameOrNumber', 'postcode', 'street', 'surname', 'title', 'town']);
    assert.ok(!JSON.stringify(errors).includes('not a postcode'));
    assert.equal(declared({ declaration: 'true' }), false, 'only an explicit tick counts');
    assert.equal(declared({ declaration: 'on' }), true);
  });

  it('enforces HMRC lengths and letters-only names', () => {
    const v = normaliseGiftAid({ ...VALID, firstName: 'A'.repeat(36), surname: 'Smith2', houseNameOrNumber: 'x'.repeat(41) });
    const e = validateGiftAid(v, true);
    assert.match(e.firstName, /35 characters/);
    assert.match(e.surname, /letters/);
    assert.match(e.houseNameOrNumber, /40 characters/);
  });
});

describe('POST /api/gift-aid', () => {
  it('saves to the Sheet, then emails the donor and the Gift Aid mailbox from the info@ mailbox', async () => {
    const f = fakeFetch();
    const res = await handleGiftAid(request(VALID), ENV, f, () => NOW);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.match(body.reference, /^GA-[0-9a-f]{8}$/);
    assert.equal(body.confirmationSent, true);

    assert.equal(f.sheet.length, 1);
    const { ts, id, record, sig } = f.sheet[0];
    assert.equal(id, body.reference);
    assert.equal(record.postcode, SAMPLE_POSTCODE);
    assert.equal(record.declarationVersion, DECLARATION_VERSION);
    assert.equal(sig, createHmac('sha256', SECRET).update(`${ts}.${id}.${JSON.stringify(record)}`).digest('hex'));

    const [donor, notice] = f.emails;
    assert.equal(donor.headers.To, DONOR_EMAIL);
    assert.equal(donor.headers.From, SENDER);
    assert.equal(donor.headers['Reply-To'], PUBLIC_EMAIL, 'donors only ever see the public address');
    assert.equal(notice.headers.To, NOTIFY);
    assert.equal(notice.headers['Reply-To'], DONOR_EMAIL);
    assert.match(notice.headers.Subject, new RegExp(body.reference));
    for (const email of [donor, notice]) {
      assert.ok(squash(email.text).includes(squash(DECLARATION)));
      assert.ok(email.text.includes(SAMPLE_POSTCODE) && email.text.includes('Rose Cottage'), 'full details in both (decided 2026-12-01)');
      assert.ok(email.text.includes('1 December 2026'));
    }
    assert.ok(donor.text.includes('4 years from your last donation'));
    assertNoPersonalData(logs.join('\n'));
  });

  it('sends nothing if the Sheet did not save the declaration', async () => {
    const f = fakeFetch({ sheetOk: false });
    const res = await handleGiftAid(request(VALID), ENV, f, () => NOW);
    assert.equal(res.status, 502);
    assert.equal(f.emails.length, 0);
    assert.deepEqual(logs, ['[gift-aid] sheet error (status 500)']);
  });

  it('still succeeds when an email fails, and says the confirmation was not sent', async () => {
    const f = fakeFetch({ sendStatus: 500 });
    const res = await handleGiftAid(request(VALID), ENV, f, () => NOW);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).confirmationSent, false);
    assert.deepEqual(logs, ['[gift-aid] confirmation error (status 500)', '[gift-aid] notice error (status 500)']);
  });

  it('refuses when not fully configured (the spam check is required), cross-origin, unverified or invalid', async () => {
    assert.equal((await handleGiftAid(request(VALID), { ...ENV, TURNSTILE_SECRET_KEY: undefined }, fakeFetch())).status, 503);
    assert.equal((await handleGiftAid(request(VALID), { ...ENV, GIFTAID_NOTIFY_EMAIL: undefined }, fakeFetch())).status, 503);
    assert.equal((await handleGiftAid(request(VALID, { origin: 'https://evil.example' }), ENV, fakeFetch())).status, 403);
    assert.equal((await handleGiftAid(request(VALID), ENV, fakeFetch({ turnstile: false }))).status, 403);
    const f = fakeFetch();
    const res = await handleGiftAid(request({ ...VALID, declaration: false, postcode: 'zz' }), ENV, f);
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys((await res.json()).errors).sort(), ['declaration', 'postcode']);
    assert.equal(f.sheet.length + f.emails.length, 0);
    assertNoPersonalData(logs.join('\n'));
  });
});

describe('emails', () => {
  it('escapes every donor value', () => {
    const values = normaliseGiftAid({ ...VALID, street: '<script>alert(1)</script> Lane' });
    for (const render of [renderDonorConfirmation, renderInternalNotice]) {
      const { html } = render({ values, reference: 'GA-0a1b2c3d', date: NOW });
      assert.ok(!html.includes('<script>'));
      assert.ok(html.includes('&lt;script&gt;'));
    }
  });

  it('dates the declaration in UK time', () => {
    assert.equal(declarationDate(new Date('2026-06-30T23:30:00Z')), '1 July 2026');
  });
});

/** Loads GiftAid.gs with fake Google services. */
function loadAppsScript({ rows = [], now = Date.now(), recipients = 'treasurer' } = {}) {
  const sheetRows = [['Received', 'Reference', 'Title', 'First name', 'Surname', 'House name or number', 'Street', 'Town or city', 'Postcode', 'Email', 'Declaration wording', 'Last donation date', 'Status', 'Notes'], ...rows];
  const sent = [];
  const highlighted = [];
  const sheet = {
    appendRow: (row) => sheetRows.push(row),
    getDataRange: () => ({ getValues: () => sheetRows.map((r) => [...r]) }),
    getRange: (row, col) => ({
      setValue: (v) => {
        sheetRows[row - 1][col - 1] = v;
      },
      setBackground: () => highlighted.push(row),
    }),
    deleteRow: () => {
      throw new Error('the script must never delete rows');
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
    isNaN,
    Utilities: {
      computeHmacSha256Signature: (msg, key) => [...createHmac('sha256', key).update(msg).digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ WEBHOOK_SECRET: SECRET, REVIEW_RECIPIENTS: recipients })[k] ?? null }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet, getUrl: () => 'https://docs.google.com/spreadsheets/d/x' }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => ({ text }) }) },
    MailApp: { sendEmail: (m) => sent.push(m) },
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('integrations/google-sheet/GiftAid.gs', 'utf8'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { context, post, sheetRows, sent, highlighted };
}

describe('Gift Aid Apps Script (integrations/google-sheet/GiftAid.gs)', () => {
  async function websiteBody(now) {
    let body;
    const record = { ...normaliseGiftAid(VALID), declarationVersion: DECLARATION_VERSION };
    await saveDeclaration(record, ENV, async (_u, init) => {
      body = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }, () => now, () => 'GA-0a1b2c3d');
    return body;
  }

  it('accepts the website\'s signed declaration and stores it as Active', async () => {
    const now = Date.now();
    const gs = loadAppsScript({ now });
    assert.deepEqual(gs.post(await websiteBody(now)), { ok: true, id: 'GA-0a1b2c3d' });
    const row = gs.sheetRows[1];
    assert.equal(row[1], 'GA-0a1b2c3d');
    assert.equal(row[8], SAMPLE_POSTCODE);
    assert.equal(row[10], DECLARATION_VERSION);
    assert.equal(row[12], 'Active');
  });

  it('refuses a tampered, stale or incomplete request without echoing it', async () => {
    const now = Date.now();
    const gs = loadAppsScript({ now });
    const body = await websiteBody(now);
    assert.deepEqual(gs.post({ ...body, record: { ...body.record, town: 'Elsewhere' } }), { ok: false, error: 'bad-signature' });
    assert.deepEqual(loadAppsScript({ now: now + 10 * 60 * 1000 }).post(body), { ok: false, error: 'stale' });
    assert.deepEqual(gs.post({ ...body, id: 'Q-0a1b2c3d' }), { ok: false, error: 'bad-request' });
    assert.equal(gs.sheetRows.length, 1);
  });

  it('flags records more than 4 years past the last donation, emails a count only, and never deletes', () => {
    const now = new Date('2026-12-01T00:00:00Z').getTime();
    const old = new Date('2022-06-01T00:00:00Z');
    const recent = new Date('2025-01-01T00:00:00Z');
    const row = (received, lastDonation) => [received, 'GA-00000000', '', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'v', lastDonation, 'Active', ''];
    const gs = loadAppsScript({ now, rows: [row(old, ''), row(old, recent), row(recent, '')] });
    assert.equal(gs.context.flagForReview(), 1);
    assert.equal(gs.sheetRows[1][12], 'Review: over 4 years');
    assert.equal(gs.sheetRows[2][12], 'Active', 'a recent donation keeps an old declaration');
    assert.deepEqual(gs.highlighted, [2]);
    assert.equal(gs.sent.length, 1);
    assert.match(gs.sent[0].body, /^1 Gift Aid declaration/);
    assert.ok(!gs.sent[0].body.includes('GA-00000000'));
  });
});
