// T-042 (specs/05-gift-aid.md): Gift Aid declaration form. Declaration wording matches the spec, validation,
// the function's flow (Sheet first, then the donor confirmation and the internal notice), HTML escaping,
// zero personal data in logs, and the Apps Script that stores declarations (run with stand-ins for Google).
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { handleGiftAid } from '../../functions/api/gift-aid.ts';
import { DECLARATION, DECLARATION_NOTES, DECLARATION_VERSION } from '../../lib/giftaid/declaration.ts';
import { declarationDate, renderDonorConfirmation, renderInternalNotice } from '../../lib/giftaid/emailTemplate.ts';
import { saveDeclaration } from '../../lib/giftaid/sheet.ts';
import { declared, normaliseGiftAid, normalisePostcode, validateGiftAid } from '../../lib/giftaid/validate.ts';
import { loadGiftAidScript } from '../helpers/giftaid-apps-script.mjs';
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
  const all = [];
  const fn = async (url, init) => {
    all.push(url);
    if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: turnstile }) };
    if (url === SHEET_URL) {
      sheet.push(JSON.parse(init.body));
      return { ok: sheetOk, status: sheetOk ? 200 : 500, json: async () => ({ ok: sheetOk }) };
    }
    if (url.includes('oauth2')) return { ok: true, status: 200, json: async () => ({ access_token: 'access' }) };
    emails.push(decodeRaw(JSON.parse(init.body).raw));
    return { ok: sendStatus === 200, status: sendStatus };
  };
  return Object.assign(fn, { sheet, emails, all });
}

/** Bug #149: a JSON body of exactly `bytes` UTF-8 bytes, padded with `ch` (so its JavaScript length can be far smaller). */
function sizedBody(base, bytes, ch) {
  const size = (s) => Buffer.byteLength(s, 'utf8');
  const rest = bytes - size(JSON.stringify({ ...base, pad: '' }));
  const pad = ch.repeat(Math.floor(rest / size(ch))) + 'a'.repeat(rest % size(ch));
  const body = JSON.stringify({ ...base, pad });
  assert.equal(size(body), bytes);
  return body;
}

function request(body, { origin = ORIGIN } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}/api/gift-aid`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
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

  // Bug #149: the 10,000-byte limit is counted in UTF-8 bytes, not JavaScript string length.
  it('rejects bodies over 10,000 UTF-8 bytes, whatever the characters, and accepts them at the limit (#149)', async () => {
    const outcome = async (body, f = fakeFetch()) => {
      const res = await handleGiftAid(request(body), ENV, f, () => NOW);
      return { status: res.status, error: (await res.json()).error };
    };
    const REFUSED = { status: 400, error: 'We could not read your declaration. Please try again.' };
    const base = { ...VALID, firstName: 'Zoë' };
    for (const ch of ['a', '€', '😀']) {
      // Exactly at the limit: accepted and processed in full (Sheet, then both emails), not merely "not refused".
      // The size padding goes in a field the handler ignores. A synthetic first name with a 2-byte letter (names
      // allow any Unicode letter) proves the body is decoded as UTF-8 on the way downstream.
      const atLimit = fakeFetch();
      const res = await handleGiftAid(request(sizedBody(base, 10000, ch)), ENV, atLimit, () => NOW);
      assert.equal(res.status, 200, `${ch}: exactly at the limit is accepted`);
      const body = await res.json();
      assert.match(body.reference, /^GA-[0-9a-f]{8}$/, `${ch}: a reference is issued`);
      assert.equal(atLimit.sheet.length, 1, `${ch}: saved to the Sheet once`);
      assert.equal(atLimit.sheet[0].id, body.reference);
      assert.equal(atLimit.sheet[0].record.postcode, SAMPLE_POSTCODE, `${ch}: the declaration is decoded intact`);
      assert.equal(atLimit.sheet[0].record.firstName, base.firstName, `${ch}: the name is decoded intact`);
      assert.equal(atLimit.emails.length, 2, `${ch}: donor and Gift Aid mailbox emails sent`);
      assert.equal(atLimit.emails[0].headers.To, DONOR_EMAIL);
      for (const email of atLimit.emails) assert.ok(email.text.includes(base.firstName), `${ch}: the name reaches both emails`);

      const over = sizedBody(base, 10001, ch);
      const f = fakeFetch();
      assert.deepEqual(await outcome(over, f), REFUSED, `${ch}: one byte over`);
      assert.equal(f.all.length, 0, `${ch}: nothing processed`);
      if (ch !== 'a') assert.ok(over.length <= 10000, 'the old string-length check would have let this through');
    }
    const double = sizedBody(base, 20000, '€');
    assert.ok(double.length < 10000);
    const doubleFetch = fakeFetch();
    assert.deepEqual(await outcome(double, doubleFetch), REFUSED);
    assert.equal(doubleFetch.all.length, 0, 'nothing processed');
    const logged = logs.join('\n');
    for (const ch of ['€', '😀', 'aaaaaaaaaa']) assert.ok(!logged.includes(ch), 'no body content in logs');
    assertNoPersonalData(logged);
    assert.ok(!logged.includes(base.firstName), 'the donor name is not logged');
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

/** Loads GiftAid.gs with fake Google services (tests/helpers/giftaid-apps-script.mjs). */
const loadAppsScript = (options = {}) => loadGiftAidScript({ secret: SECRET, ...options });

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

  describe('HMRC claim export (T-047)', () => {
    const pc = SAMPLE_POSTCODE;
    const decl = (ref, { status = 'Active', house = 'C', received = '2023-01-01T00:00:00Z' } = {}) => [new Date(received), ref, 'Mrs', 'A', 'Khan', house, 'D', 'E', pc.toLowerCase(), DONOR_EMAIL, 'v', '', status, ''];
    const gift = (date, ref, { amount = 25, giftAid = 'Yes', claimed = '' } = {}) => [new Date(date), amount, 'Zakat', 'Bank transfer', '', '', '', giftAid, ref, '', claimed];
    const NOW_MS = Date.parse('2026-12-02T12:00:00Z');

    it('puts matched, unclaimed Gift Aid donations in a new HMRC-shaped tab and marks them claimed', () => {
      const gs = loadAppsScript({
        now: NOW_MS,
        rows: [decl('GA-00000001'), decl('GA-00000002', { status: 'Cancelled' })],
        donations: [
          gift('2026-11-20T10:00:00Z', 'GA-00000001'),
          gift('2026-10-05T10:00:00Z', 'GA-00000001', { amount: 10.5 }),
          gift('2026-10-06T10:00:00Z', 'GA-00000001', { giftAid: 'No' }),
          gift('2026-10-07T10:00:00Z', 'GA-00000001', { claimed: 'HMRC claim 2026-06-01' }),
          gift('2026-10-08T10:00:00Z', 'No match'),
          gift('2026-10-09T10:00:00Z', 'GA-00000002'),
        ],
      });
      const r = gs.context.exportGiftAidClaim();
      assert.deepEqual({ ...r }, { rows: 2, totalPounds: '35.50', needsFixing: 1, waiting: 1, tab: 'HMRC claim 2026-12-02' });
      const tab = gs.sheets['HMRC claim 2026-12-02'].data;
      assert.deepEqual([...tab[0]], ['Item', 'Title', 'First name', 'Last name', 'House name or number', 'Postcode', 'Aggregated donations', 'Sponsored event', 'Donation date', 'Amount']);
      assert.deepEqual([...tab[1]], [1, 'Mrs', 'A', 'Khan', 'C', pc.toUpperCase(), '', '', '20/11/26', '25.00']);
      assert.deepEqual([...tab[2].slice(8)], ['05/10/26', '10.50']);
      const d = gs.sheets.Donations.data;
      assert.equal(d[0][10], 'Claimed in', 'the new column is added to an existing Donations tab');
      assert.deepEqual([d[1][10], d[2][10], d[3][10], d[5][10]], ['HMRC claim 2026-12-02', 'HMRC claim 2026-12-02', '', '']);
      assert.equal(gs.context.exportGiftAidClaim().rows, 0, 'a donation is never claimed twice');
      assert.equal(gs.sent.length, 0, 'nothing is emailed');
    });

    it('holds back donations the declaration does not cover or that lack address details', () => {
      const gs = loadAppsScript({
        now: NOW_MS,
        rows: [decl('GA-00000001', { received: '2026-01-01T00:00:00Z' }), decl('GA-00000002', { house: '' })],
        donations: [
          gift('2021-06-01T00:00:00Z', 'GA-00000001'), // more than 4 years before the declaration
          gift('2026-11-01T00:00:00Z', 'GA-00000002'), // no house name or number
          gift('2027-01-01T00:00:00Z', 'GA-00000001'), // dated in the future
          gift('2026-11-01T00:00:00Z', 'GA-00000001', { amount: 0 }),
          gift('2022-06-01T00:00:00Z', 'GA-00000001'), // within the 4 years before: covered
        ],
      });
      const r = gs.context.exportGiftAidClaim();
      assert.equal(r.rows, 1);
      assert.equal(r.needsFixing, 4);
      assert.ok(!JSON.stringify(r).includes('Khan'), 'the result carries counts only');
    });
  });

  describe('automatic last donation date (T-049)', () => {
    const OTHER_EMAIL = ['someone', 'example.net'].join('@');
    const pc = SAMPLE_POSTCODE;
    const decl = (ref, surname, email, last = '', status = 'Active') => [new Date('2023-01-01T00:00:00Z'), ref, '', 'A', surname, 'C', 'D', 'E', pc, email, 'v', last, status, ''];
    const donation = (date, { email = '', surname = '', postcode = '' } = {}) => [new Date(date), 25, 'Zakat', 'Bank transfer', email, surname, postcode, 'Yes', '', ''];

    it('matches by email or by surname and postcode, and only moves the date forward', () => {
      const gs = loadAppsScript({
        rows: [decl('GA-00000001', 'Khan', DONOR_EMAIL.toUpperCase(), new Date('2026-06-01T00:00:00Z')), decl('GA-00000002', 'Patel', OTHER_EMAIL)],
        donations: [
          donation('2026-11-20T00:00:00Z', { email: DONOR_EMAIL }),
          donation('2026-03-01T00:00:00Z', { email: DONOR_EMAIL }),
          donation('2026-10-05T00:00:00Z', { surname: ' patel ', postcode: pc.toLowerCase().replace(' ', '') }),
        ],
      });
      assert.deepEqual({ ...gs.context.matchDonations() }, { matched: 3, unmatched: 0 });
      const d = gs.sheets.Donations.data;
      assert.deepEqual([d[1][8], d[2][8], d[3][8]], ['GA-00000001', 'GA-00000001', 'GA-00000002']);
      assert.equal(gs.sheetRows[1][11].toISOString(), '2026-11-20T00:00:00.000Z', 'newest donation wins; an older one never moves it back');
      assert.equal(gs.sheetRows[2][11].toISOString(), '2026-10-05T00:00:00.000Z');
    });

    it('highlights donations with no match or several matches, and tries them again later', () => {
      const gs = loadAppsScript({
        rows: [decl('GA-00000001', 'Khan', DONOR_EMAIL), decl('GA-00000002', 'Khan', OTHER_EMAIL)],
        donations: [donation('2026-11-01T00:00:00Z', { surname: 'Khan', postcode: pc }), donation('2026-11-02T00:00:00Z', { email: ['new', 'example.org'].join('@') })],
      });
      assert.deepEqual({ ...gs.context.matchDonations() }, { matched: 0, unmatched: 2 });
      assert.deepEqual([gs.sheets.Donations.data[1][8], gs.sheets.Donations.data[2][8]], ['Several matches', 'No match']);
      assert.equal(gs.sheets.Donations.colours[2], '#fecaca');
      gs.sheetRows.push(decl('GA-00000003', 'Ali', ['new', 'example.org'].join('@')));
      assert.equal(gs.context.matchDonations().matched, 1, 'a declaration added later is picked up');
      assert.equal(gs.sheets.Donations.data[2][8], 'GA-00000003');
      assert.equal(gs.sheets.Donations.colours[3], null, 'highlight cleared');
    });

    it('ignores cancelled declarations and brings a record flagged for deletion back into use', () => {
      const gs = loadAppsScript({
        rows: [decl('GA-00000001', 'Khan', DONOR_EMAIL, '', 'Cancelled'), decl('GA-00000002', 'Ali', OTHER_EMAIL, new Date('2021-01-01T00:00:00Z'), 'Review: over 4 years')],
        donations: [donation('2026-11-01T00:00:00Z', { email: DONOR_EMAIL }), donation('2026-11-02T00:00:00Z', { email: OTHER_EMAIL })],
      });
      assert.deepEqual({ ...gs.context.matchDonations() }, { matched: 1, unmatched: 1 });
      assert.equal(gs.sheetRows[2][12], 'Active');
      assert.equal(gs.sheets.Declarations.colours[3], null);
    });

    it('emails a weekly count of unmatched donations only, and nothing when all are matched', () => {
      const gs = loadAppsScript({ rows: [decl('GA-00000001', 'Khan', DONOR_EMAIL)], donations: [donation('2026-11-02T00:00:00Z', { email: OTHER_EMAIL })] });
      gs.context.matchDonations();
      assert.equal(gs.context.donationsSummary(), 1);
      assert.match(gs.sent[0].body, /^1 donation\(s\) in the Donations tab could not be matched/);
      for (const pii of [OTHER_EMAIL, 'Khan']) assert.ok(!gs.sent[0].body.includes(pii));
      const quiet = loadAppsScript({ rows: [decl('GA-00000001', 'Khan', DONOR_EMAIL)], donations: [donation('2026-11-02T00:00:00Z', { email: DONOR_EMAIL })] });
      quiet.context.matchDonations();
      assert.equal(quiet.context.donationsSummary(), 0);
      assert.equal(quiet.sent.length, 0);
    });
  });
});

describe('Gift Aid form: Turnstile outcomes (T-045)', () => {
  const cloudflare = (reply) => {
    const urls = [];
    const fn = async (url) => {
      urls.push(url);
      if (!url.includes('turnstile')) throw new Error('nothing else may be called');
      if (reply instanceof Error) throw reply;
      const { status = 200, ...body } = reply;
      return { ok: status < 400, status, json: async () => body };
    };
    return Object.assign(fn, { urls });
  };

  it('rejects an expired or reused token, or one made for the contact form, with 403 and saves nothing', async () => {
    for (const reply of [{ success: false, 'error-codes': ['timeout-or-duplicate'] }, { success: true, action: 'contact' }]) {
      const res = await handleGiftAid(request(VALID), ENV, cloudflare(reply));
      assert.equal(res.status, 403);
      assert.equal((await res.json()).code, 'verification');
    }
  });

  it('answers 503 when Cloudflare is unreachable, and saves nothing', async () => {
    const res = await handleGiftAid(request(VALID), ENV, cloudflare(new Error('down')));
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'unavailable');
  });

  it('rejects a submission without a token before calling anything', async () => {
    const cf = cloudflare({ success: true });
    const withoutToken = { ...VALID };
    delete withoutToken.turnstileToken;
    assert.equal((await handleGiftAid(request(withoutToken), ENV, cf)).status, 403);
    assert.equal(cf.urls.length, 0);
  });
});

