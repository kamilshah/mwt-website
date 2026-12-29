/**
 * Mercy Welfare Trust: Gift Aid declarations Sheet (T-042; specs/05-gift-aid.md §4, §5).
 *
 * A separate, private spreadsheet, shared only with the Treasurer and the info@ owner account.
 * Paste this file into that spreadsheet: Extensions -> Apps Script. Setup: docs/GIFT-AID-SETUP.md.
 *
 *  - doPost: receives one signed declaration from the website (lib/giftaid/sheet.ts) and appends it to the
 *    "Declarations" tab. The website has no other access to Google Drive.
 *  - flagForReview: monthly. Marks rows whose last donation (or, if blank, the declaration date) is more
 *    than 4 years ago as "Review: over 4 years" and highlights them. It never deletes: the Treasurer reviews
 *    and deletes. Emails REVIEW_RECIPIENTS a count only (no names or addresses).
 *  - matchDonations (T-049): daily. Matches each row of the "Donations" tab (offline donations; online ones
 *    will be added by checkout) to one declaration by exact rules: the same email, or the same surname and
 *    postcode. On a single match it records the declaration reference and moves that declaration's
 *    "Last donation date" forward, so nobody keeps it by hand. No match or several matches: the row is
 *    highlighted and tried again the next day. No AI, and no data leaves the Sheet.
 *  - donationsSummary: weekly. Emails REVIEW_RECIPIENTS the number of unmatched donations (counts only),
 *    and nothing when there are none.
 *  - exportGiftAidClaim (T-047): run by the Treasurer from the "Gift Aid" menu. Collects the Gift Aid donations
 *    that are matched to a declaration and not yet claimed into a new tab, "HMRC claim <date>", laid out like
 *    HMRC's Charities Online Gift Aid schedule spreadsheet, and marks each donation "Claimed in <tab>". The
 *    Treasurer copies the rows into HMRC's spreadsheet and uploads it. Nothing is sent anywhere by the script.
 *  - Online donations feed (T-088, #162, #173): the donations workflow (lib/donation/recording.ts) appends each
 *    completed online donation to the "Donations" tab, one row per fund line, in the same columns as offline ones,
 *    so matchDonations and exportGiftAidClaim treat it exactly like an offline row. Additive: a separate request id
 *    form (GD-…) with the same signature, freshness and lock; declarations are unaffected. Idempotent by PayPal
 *    capture id and line number (four columns added after "Claimed in"). Answers carry counts only.
 *  - Checkout declarations (T-110, #225): the donations workflow saves the declaration made at checkout, after the
 *    payment, through the same signed feed. Additive: one row in the "Declarations" tab with the form's own fields, and
 *    three columns added after "Notes". Saved once per reference; a repeat donor's matching declaration is reused.
 *  - setup: creates the tabs, headers and the timed triggers.
 *  - generateSecret: creates WEBHOOK_SECRET for Cloudflare.
 *
 * Script properties (Project Settings -> Script properties):
 *   WEBHOOK_SECRET     the same long random value as GIFTAID_SHEETS_WEBHOOK_SECRET in Cloudflare (required)
 *   REVIEW_RECIPIENTS  comma-separated addresses for the monthly review count (the Treasurer)
 */

var SHEET_NAME = 'Declarations';
var HEADERS = [
  'Received', 'Reference', 'Title', 'First name', 'Surname', 'House name or number', 'Street', 'Town or city',
  'Postcode', 'Email', 'Declaration wording', 'Last donation date', 'Status', 'Notes',
];
var COL = { received: 0, lastDonation: 11, status: 12 };
var RETENTION_YEARS = 4; // specs/05-gift-aid.md §5: 4 years from the donor's last donation
var REVIEW_STATUS = 'Review: over 4 years';
var MAX_AGE_MS = 5 * 60 * 1000; // signed requests older than 5 minutes are refused
var DONATIONS_SHEET = 'Donations';
var DONATION_HEADERS = ['Date', 'Amount (£)', 'Fund', 'Channel', 'Donor email', 'Surname', 'Postcode', 'Gift Aid', 'Matched declaration', 'Notes', 'Claimed in'];
var DONATION_COL = { date: 0, amount: 1, email: 4, surname: 5, postcode: 6, giftAid: 7, matched: 8, claimed: 10 };
// T-047: HMRC Charities Online Gift Aid schedule columns and limits (Treasurer to confirm against HMRC's current template).
var CLAIM_HEADERS = ['Item', 'Title', 'First name', 'Last name', 'House name or number', 'Postcode', 'Aggregated donations', 'Sponsored event', 'Donation date', 'Amount'];
var CLAIM_MAX_ROWS = 1000; // rows per HMRC schedule spreadsheet
var DECL = { received: 0, reference: 1, title: 2, firstName: 3, surname: 4, house: 5, postcode: 8, status: 12 };
var NO_MATCH = 'No match';
var SEVERAL = 'Several matches';
var REQUIRED = ['firstName', 'surname', 'houseNameOrNumber', 'street', 'town', 'postcode', 'email', 'declarationVersion'];

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hex_(bytes) {
  return bytes
    .map(function (b) {
      return ('0' + (b & 0xff).toString(16)).slice(-2);
    })
    .join('');
}

/** Same message as lib/contact/sheet.ts signRecord: "<ts>.<id>.<record JSON>". */
function expectedSignature_(secret, ts, id, record) {
  return hex_(Utilities.computeHmacSha256Signature(ts + '.' + id + '.' + JSON.stringify(record), secret));
}

function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Stops spreadsheet formula injection: text starting with = + - @ (or a tab/return) is stored as plain text. */
function cell_(value) {
  var text = String(value === undefined || value === null ? '' : value).slice(0, 300);
  return /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
    if (!secret) return json_({ ok: false, error: 'not-configured' });
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var ts = Number(body.ts);
    if (body.v !== 1 || !ts || Math.abs(Date.now() - ts) > MAX_AGE_MS) return json_({ ok: false, error: 'stale' });
    if (typeof body.id === 'string' && FEED_ID_RE.test(body.id)) return feedPost_(secret, ts, body); // T-088 online donations
    if (typeof body.id !== 'string' || !/^GA-[0-9a-f]{8}$/.test(body.id)) return json_({ ok: false, error: 'bad-request' });
    var r = body.record || {};
    if (!safeEqual_(body.sig, expectedSignature_(secret, ts, body.id, r))) return json_({ ok: false, error: 'bad-signature' });
    for (var i = 0; i < REQUIRED.length; i++) {
      if (typeof r[REQUIRED[i]] !== 'string' || !r[REQUIRED[i]]) return json_({ ok: false, error: 'bad-request' });
    }

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet_().appendRow([
        new Date(ts), body.id, cell_(r.title), cell_(r.firstName), cell_(r.surname), cell_(r.houseNameOrNumber),
        cell_(r.street), cell_(r.town), cell_(r.postcode), cell_(r.email), cell_(r.declarationVersion), '', 'Active', '',
      ]);
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true, id: body.id });
  } catch (err) {
    // Never echo the request back: it contains personal data.
    return json_({ ok: false, error: 'error' });
  }
}

/** A tab with its header row, created when missing. */
function tab_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function text_(value) {
  return String(value === undefined || value === null ? '' : value).trim().toLowerCase();
}

/** Postcode compared without spaces, in upper case. */
function postcode_(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\s+/g, '').toUpperCase();
}

/** Rows (indexes) of active declarations that match a donation: same email, or same surname and postcode. */
function declarationsFor_(declarations, email, surname, postcode) {
  var hits = [];
  for (var j = 1; j < declarations.length; j++) {
    var d = declarations[j];
    if (d[COL.status] === 'Cancelled') continue;
    var byEmail = email && text_(d[9]) === email;
    var byName = surname && postcode && text_(d[4]) === surname && postcode_(d[8]) === postcode;
    if (byEmail || byName) hits.push(j);
  }
  return hits;
}

/** Daily (T-049): matches donations to declarations and moves "Last donation date" forward. */
function matchDonations() {
  var decl = sheet_();
  var declarations = decl.getDataRange().getValues();
  var donations = tab_(DONATIONS_SHEET, DONATION_HEADERS);
  var rows = donations.getDataRange().getValues();
  var result = { matched: 0, unmatched: 0 };
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    var when = time_(r[DONATION_COL.date]);
    if (!when) continue;
    if (/^GA-/.test(String(r[DONATION_COL.matched] || ''))) continue; // already matched
    var hits = declarationsFor_(declarations, text_(r[DONATION_COL.email]), text_(r[DONATION_COL.surname]), postcode_(r[DONATION_COL.postcode]));
    if (hits.length !== 1) {
      donations.getRange(i + 1, DONATION_COL.matched + 1).setValue(hits.length ? SEVERAL : NO_MATCH);
      donations.getRange(i + 1, 1, 1, DONATION_HEADERS.length).setBackground('#fecaca');
      result.unmatched++;
      continue;
    }
    var j = hits[0];
    donations.getRange(i + 1, DONATION_COL.matched + 1).setValue(declarations[j][1]);
    donations.getRange(i + 1, 1, 1, DONATION_HEADERS.length).setBackground(null);
    if (when > time_(declarations[j][COL.lastDonation])) {
      decl.getRange(j + 1, COL.lastDonation + 1).setValue(new Date(when));
      declarations[j][COL.lastDonation] = new Date(when);
      // A new donation brings a record flagged for deletion back into use.
      if (declarations[j][COL.status] === REVIEW_STATUS) {
        decl.getRange(j + 1, COL.status + 1).setValue('Active');
        decl.getRange(j + 1, 1, 1, HEADERS.length).setBackground(null);
        declarations[j][COL.status] = 'Active';
      }
    }
    result.matched++;
  }
  return result;
}

/** Weekly: count of donations still unmatched (counts only). Sends nothing when there are none. */
function donationsSummary() {
  var rows = tab_(DONATIONS_SHEET, DONATION_HEADERS).getDataRange().getValues();
  var unmatched = 0;
  for (var i = 1; i < rows.length; i++) {
    var m = rows[i][DONATION_COL.matched];
    if (m === NO_MATCH || m === SEVERAL) unmatched++;
  }
  var recipients = PropertiesService.getScriptProperties().getProperty('REVIEW_RECIPIENTS');
  if (!recipients || unmatched === 0) return unmatched;
  MailApp.sendEmail({
    to: recipients,
    subject: 'Mercy Welfare Trust: donations to match',
    body:
      unmatched + ' donation(s) in the Donations tab could not be matched to one Gift Aid declaration and are highlighted.\n\n' +
      'Check the donor email, surname and postcode on each, or add a declaration: ' +
      SpreadsheetApp.getActiveSpreadsheet().getUrl() + '\n\nThis email contains a count only. Names and addresses stay in the Sheet.',
  });
  return unmatched;
}

function time_(value) {
  if (value instanceof Date) return value.getTime();
  var t = new Date(value).getTime();
  return isNaN(t) ? 0 : t;
}

/** Monthly: marks and highlights rows past the retention period. Never deletes. Returns the number marked. */
function flagForReview() {
  var sheet = sheet_();
  var rows = sheet.getDataRange().getValues();
  var cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - RETENTION_YEARS);
  var marked = 0;
  for (var i = 1; i < rows.length; i++) {
    var basis = time_(rows[i][COL.lastDonation]) || time_(rows[i][COL.received]);
    if (basis && basis < cutoff.getTime()) {
      if (rows[i][COL.status] !== REVIEW_STATUS) sheet.getRange(i + 1, COL.status + 1).setValue(REVIEW_STATUS);
      sheet.getRange(i + 1, 1, 1, HEADERS.length).setBackground('#fde68a');
      marked++;
    }
  }
  var recipients = PropertiesService.getScriptProperties().getProperty('REVIEW_RECIPIENTS');
  if (recipients && marked > 0) {
    MailApp.sendEmail({
      to: recipients,
      subject: 'Mercy Welfare Trust: Gift Aid records to review',
      body:
        marked + ' Gift Aid declaration(s) are more than ' + RETENTION_YEARS + ' years past the last donation and are highlighted.\n\n' +
        'Check each one, then delete the row if it is no longer needed for an HMRC claim: ' +
        SpreadsheetApp.getActiveSpreadsheet().getUrl() + '\n\nThis email contains a count only. Names and addresses stay in the Sheet.',
    });
  }
  return marked;
}

/** Adds any missing header cells to an existing tab (new columns are only ever added at the end). */
function ensureHeaders_(sheet, headers) {
  var first = sheet.getDataRange().getValues()[0] || [];
  for (var c = 0; c < headers.length; c++) {
    if (first[c] !== headers[c]) sheet.getRange(1, c + 1).setValue(headers[c]);
  }
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

/** HMRC schedule date format: DD/MM/YY (script time zone: London). */
function claimDate_(ms) {
  var d = new Date(ms);
  return pad2_(d.getDate()) + '/' + pad2_(d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(-2);
}

function isoDate_(d) {
  return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
}

/**
 * T-047: builds an HMRC claim tab from Gift Aid donations that are matched to an active declaration and not yet
 * claimed. A donation is left out (and counted in "needsFixing") if its date or amount is missing, it is dated in
 * the future, it is more than 4 years older than the declaration, or the declaration lacks a name, house name or
 * number, or postcode. Returns counts only; it never emails or sends donor details.
 */
function exportGiftAidClaim() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var declarations = sheet_().getDataRange().getValues();
    var byRef = {};
    for (var j = 1; j < declarations.length; j++) byRef[String(declarations[j][DECL.reference])] = j;

    var donations = tab_(DONATIONS_SHEET, DONATION_HEADERS);
    ensureHeaders_(donations, DONATION_HEADERS);
    var rows = donations.getDataRange().getValues();
    var now = Date.now();
    var coverMs = RETENTION_YEARS * 365.25 * 24 * 3600 * 1000; // a declaration covers the 4 years before it
    var claim = [];
    var marks = [];
    var total = 0;
    var needsFixing = 0;
    var waiting = 0;
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (text_(r[DONATION_COL.giftAid]) !== 'yes' || String(r[DONATION_COL.claimed] || '')) continue;
      var ref = String(r[DONATION_COL.matched] || '');
      if (!/^GA-/.test(ref)) {
        waiting++; // not matched to a declaration yet (T-049 retries daily)
        continue;
      }
      var d = declarations[byRef[ref]];
      var when = time_(r[DONATION_COL.date]);
      var amount = Number(r[DONATION_COL.amount]);
      var first = String((d && d[DECL.firstName]) || '').trim();
      var last = String((d && d[DECL.surname]) || '').trim();
      var house = String((d && d[DECL.house]) || '').trim();
      var postcode = String((d && d[DECL.postcode]) || '').trim().toUpperCase();
      var ok =
        d && d[DECL.status] !== 'Cancelled' && when && when <= now && amount > 0 &&
        when >= time_(d[DECL.received]) - coverMs && first && last && house && postcode;
      if (!ok) {
        needsFixing++;
        continue;
      }
      if (claim.length >= CLAIM_MAX_ROWS) continue; // the rest go in the next claim
      claim.push([
        claim.length + 1, String(d[DECL.title] || '').slice(0, 4), first.slice(0, 35), last.slice(0, 35),
        house.slice(0, 40), postcode, '', '', claimDate_(when), amount.toFixed(2),
      ]);
      marks.push(i + 1);
      total += Math.round(amount * 100);
    }
    var result = { rows: claim.length, totalPounds: (total / 100).toFixed(2), needsFixing: needsFixing, waiting: waiting, tab: '' };
    if (!claim.length) return result;

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var name = 'HMRC claim ' + isoDate_(new Date(now));
    for (var n = 2; ss.getSheetByName(name); n++) name = 'HMRC claim ' + isoDate_(new Date(now)) + ' (' + n + ')';
    var out = ss.insertSheet(name);
    out.appendRow(CLAIM_HEADERS);
    claim.forEach(function (row) {
      out.appendRow(row);
    });
    out.setFrozenRows(1);
    marks.forEach(function (row) {
      donations.getRange(row, DONATION_COL.claimed + 1).setValue(name);
    });
    result.tab = name;
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** Menu entry: runs the export and shows the counts (no names or addresses). */
function exportGiftAidClaimFromMenu() {
  var r = exportGiftAidClaim();
  var msg = r.rows
    ? r.rows + ' donations (£' + r.totalPounds + ') are in the tab "' + r.tab + '". Copy them into HMRC\'s Gift Aid schedule spreadsheet.'
    : 'No Gift Aid donations are ready to claim.';
  if (r.needsFixing) msg += ' ' + r.needsFixing + ' donations need fixing first (missing date, amount or address, or not covered by the declaration).';
  if (r.waiting) msg += ' ' + r.waiting + ' are not matched to a declaration yet.';
  SpreadsheetApp.getUi().alert(msg);
}

/** Adds the "Gift Aid" menu when the Sheet is opened. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Gift Aid').addItem('Prepare HMRC claim', 'exportGiftAidClaimFromMenu').addToUi();
}

// ---- Online donations feed (T-088, #162, #173) --------------------------------------------------------------
// Additive: none of the code above changes. The website's recorder (lib/donation/recording.ts) sends a completed,
// server-verified PayPal capture here after recording it in the donations Sheet. Each fund line becomes one row
// of the Donations tab in the existing columns (Date, Amount, Fund, Channel, Donor email, Surname, Postcode,
// Gift Aid), with "Matched declaration" left for matchDonations, so matching, "Last donation date", the review
// and the HMRC export work exactly as for an offline row. Failed or abandoned payments are never sent here. The
// PayPal fee and the donor's fee contribution are not Gift Aid rows: they stay in the donations Sheet.

var FEED_ID_RE = /^GD-[0-9a-f]{16}$/;
// Added after "Claimed in", never moved, so the existing column positions stay as they are.
var FEED_HEADERS = ['Online record key', 'Online donation reference', 'Online lines', 'Online checkout declaration'];
var FEED_COL = {
  key: DONATION_HEADERS.length,
  ref: DONATION_HEADERS.length + 1,
  lines: DONATION_HEADERS.length + 2,
  declaration: DONATION_HEADERS.length + 3,
};
var FEED_FUND = DONATION_HEADERS.indexOf('Fund');
var FEED_CHANNEL_COL = DONATION_HEADERS.indexOf('Channel');
var FEED_CHANNEL = 'PayPal (website)'; // specs/03 REQ-PAY-001
var FEED_MAX_LINES = 20;
var FEED_LOCK_MS = 10000;
var FEED_OPS = {
  'donation.append': ['op', 'workRef', 'captureId', 'paymentDate', 'lines', 'donor', 'giftAid'],
  'donation.lookup': ['op', 'workRef', 'captureId'],
  'declaration.save': ['op', 'workRef', 'captureId', 'reference', 'declaredAt', 'declaration'],
  'declaration.lookup': ['op', 'workRef', 'captureId', 'reference'],
  'declaration.confirmed': ['op', 'workRef', 'captureId', 'reference'],
};
var FEED_LINE_KEYS = ['fund', 'amountPence'];
var FEED_DONOR_KEYS = ['email', 'surname', 'postcode'];
var FEED_GIFT_AID_KEYS = ['claimed', 'reference'];
var FEED_WORK_REF_RE = /^DW-[0-9a-f]{16}$/;
var FEED_CAPTURE_RE = /^(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,32}$/; // the capture id rule in lib/donation/workflow.ts (#165)
var FEED_CONTROL_RE = /[\u0000-\u001f\u007f]/;

function feedFail_(error) {
  return json_({ ok: false, error: error });
}

function feedObject_(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** True when the object has exactly these keys. */
function feedKeys_(obj, keys) {
  if (!feedObject_(obj)) return false;
  var own = Object.keys(obj);
  if (own.length !== keys.length) return false;
  for (var i = 0; i < keys.length; i++) if (!Object.prototype.hasOwnProperty.call(obj, keys[i])) return false;
  return true;
}

function feedWhole_(v, min) {
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= min && v <= 9007199254740991;
}

function feedText_(v, min, max) {
  return typeof v === 'string' && v.length >= min && v.length <= max && !FEED_CONTROL_RE.test(v);
}

/** Checks one feed request's fields exactly (no more, no fewer). */
function feedValid_(r) {
  if (!feedObject_(r) || typeof r.op !== 'string' || !Object.prototype.hasOwnProperty.call(FEED_OPS, r.op)) return false;
  if (!feedKeys_(r, FEED_OPS[r.op])) return false;
  if (typeof r.workRef !== 'string' || !FEED_WORK_REF_RE.test(r.workRef)) return false;
  if (typeof r.captureId !== 'string' || !FEED_CAPTURE_RE.test(r.captureId)) return false;
  if (r.op === 'donation.lookup') return true;
  if (r.op.indexOf('declaration.') === 0) return onlineDeclarationValid_(r);
  if (!feedWhole_(r.paymentDate, 0)) return false;
  if (!Array.isArray(r.lines) || r.lines.length < 1 || r.lines.length > FEED_MAX_LINES) return false;
  for (var i = 0; i < r.lines.length; i++) {
    var l = r.lines[i];
    if (!feedKeys_(l, FEED_LINE_KEYS) || !feedText_(l.fund, 1, 120) || !feedWhole_(l.amountPence, 1)) return false;
  }
  var d = r.donor;
  if (!feedKeys_(d, FEED_DONOR_KEYS) || !feedText_(d.email, 3, 254) || !feedText_(d.surname, 1, 100) || !feedText_(d.postcode, 0, 20)) return false;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return false;
  var g = r.giftAid;
  if (!feedKeys_(g, FEED_GIFT_AID_KEYS) || typeof g.claimed !== 'boolean') return false;
  if (g.claimed ? !(g.reference === null || (typeof g.reference === 'string' && /^GA-[0-9a-f]{8}$/.test(g.reference))) : g.reference !== null) return false;
  return true;
}

/**
 * The feed's rows for this capture, checked for consistency (#173): each line once, within the line count, all rows
 * agreeing on the count, and the capture under one donation reference only. Anything else is a conflict and is
 * never reported as recorded. state: none | partial | complete | conflict.
 */
function feedState_(rows, r) {
  var prefix = r.captureId + '#';
  var byLine = {};
  var count = 0;
  var lines = 0;
  var conflict = false;
  for (var i = 1; i < rows.length; i++) {
    var key = String(rows[i][FEED_COL.key] || '');
    var ref = String(rows[i][FEED_COL.ref] || '');
    if (ref !== r.workRef) {
      if (key.indexOf(prefix) === 0) conflict = true; // this capture is already fed under another donation reference
      continue;
    }
    if (key.indexOf(prefix) !== 0) {
      conflict = true; // another capture under this donation reference
      continue;
    }
    var n = Number(key.slice(prefix.length));
    var total = Number(rows[i][FEED_COL.lines]);
    if (!feedWhole_(n, 1) || !feedWhole_(total, 1) || n > total) conflict = true;
    else if (byLine[n]) conflict = true; // the same record key twice
    else if (lines && total !== lines) conflict = true; // rows disagree about how many lines there are
    lines = lines || total;
    byLine[n] = rows[i];
    count++;
  }
  var state = conflict ? 'conflict' : count === 0 ? 'none' : count === lines ? 'complete' : 'partial';
  return { state: state, byLine: byLine, count: count, lines: conflict ? 0 : lines };
}

function feedLookup_(r) {
  var found = feedState_(tab_(DONATIONS_SHEET, DONATION_HEADERS).getDataRange().getValues(), r);
  return { state: found.state, recorded: found.count, lines: found.lines };
}

/** A fed line's cells that never change once written: column index and expected value. */
function feedImmutable_(r, n) {
  return [
    [DONATION_COL.date, r.paymentDate],
    [DONATION_COL.amount, r.lines[n].amountPence / 100],
    [FEED_FUND, cell_(r.lines[n].fund)],
    [FEED_CHANNEL_COL, FEED_CHANNEL],
    [DONATION_COL.email, cell_(r.donor.email)],
    [DONATION_COL.surname, cell_(r.donor.surname)],
    [DONATION_COL.postcode, cell_(r.donor.postcode)],
    [DONATION_COL.giftAid, r.giftAid.claimed ? 'Yes' : 'No'],
    [FEED_COL.lines, r.lines.length],
    [FEED_COL.declaration, r.giftAid.reference || ''],
  ];
}

function feedSame_(stored, expected, col) {
  if (col === DONATION_COL.date) return time_(stored) === expected;
  if (typeof expected === 'number') return stored !== '' && stored !== null && Number(stored) === expected;
  var text = String(stored === undefined || stored === null ? '' : stored);
  var want = String(expected);
  return (text.charAt(0) === "'" ? text.slice(1) : text) === (want.charAt(0) === "'" ? want.slice(1) : want);
}

/** Adds the existing and feed headers; false when a feed column already holds something else. */
function feedLayout_(sheet) {
  var first = sheet.getDataRange().getValues()[0] || [];
  for (var c = 0; c < FEED_HEADERS.length; c++) {
    var v = first[FEED_COL.key + c];
    if (v !== undefined && v !== null && v !== '' && v !== FEED_HEADERS[c]) return false;
  }
  ensureHeaders_(sheet, DONATION_HEADERS.concat(FEED_HEADERS));
  return true;
}

/** The same email, or the same surname and postcode, as matchDonations compares them. */
function feedSameDonor_(row, donor) {
  if (plain_(row[DONATION_COL.email]) === plain_(donor.email)) return true;
  var postcode = postcode_(donor.postcode);
  return postcode !== '' && plain_(row[DONATION_COL.surname]) === plain_(donor.surname) && postcode_(row[DONATION_COL.postcode]) === postcode;
}

/**
 * Appends the missing lines of one completed online donation. A repeat appends nothing; after a partial failure
 * only the missing lines are added. The same line with different details, or a capture under another donation
 * reference, is refused as a conflict and nothing is written.
 */
function feedAppend_(r) {
  var sheet = tab_(DONATIONS_SHEET, DONATION_HEADERS);
  if (!feedLayout_(sheet)) return { ok: false, reason: 'layout' };
  var rows = sheet.getDataRange().getValues();
  var found = feedState_(rows, r);
  if (found.state === 'conflict' || (found.count && found.lines !== r.lines.length)) return { ok: false, reason: 'conflict' };
  // A checkout declaration can cover several online donations, but only the same donor's (T-110, DD-4).
  if (r.giftAid.reference) {
    for (var g = 1; g < rows.length; g++) {
      var other = String(rows[g][FEED_COL.declaration] || '') === r.giftAid.reference && String(rows[g][FEED_COL.ref] || '') !== r.workRef;
      if (other && !feedSameDonor_(rows[g], r.donor)) {
        return { ok: false, reason: 'conflict' };
      }
    }
  }
  var missing = [];
  for (var i = 0; i < r.lines.length; i++) {
    var existing = found.byLine[i + 1];
    if (!existing) {
      missing.push(i);
      continue;
    }
    // A repeat must match every immutable field; a difference is a conflict, never accepted or overwritten.
    var cells = feedImmutable_(r, i);
    for (var c = 0; c < cells.length; c++) if (!feedSame_(existing[cells[c][0]], cells[c][1], cells[c][0])) return { ok: false, reason: 'conflict' };
  }
  for (var m = 0; m < missing.length; m++) {
    var n = missing[m];
    var note = 'Online donation, line ' + (n + 1) + ' of ' + r.lines.length;
    sheet.appendRow([
      new Date(r.paymentDate), r.lines[n].amountPence / 100, cell_(r.lines[n].fund), FEED_CHANNEL, cell_(r.donor.email),
      cell_(r.donor.surname), cell_(r.donor.postcode), r.giftAid.claimed ? 'Yes' : 'No', '', note, '',
      r.captureId + '#' + (n + 1), r.workRef, r.lines.length, r.giftAid.reference || '',
    ]);
  }
  return { ok: true, recorded: r.lines.length, appended: missing.length };
}

// ---- Declarations made at checkout (T-110, #225) -----------------------------------------------------------
// Additive: the form's own path (doPost) is unchanged. After a verified payment, the website's recorder saves the
// declaration here before it records the donation. The row holds the form's fields, so matchDonations, the review and
// the HMRC export treat it like any other. "Received" is when the donor made the declaration.

// Added after "Notes", never moved, so the existing column positions stay as they are.
var ONLINE_DECL_HEADERS = ['Online donation reference', 'Online PayPal reference', 'Online confirmation email'];
var ONLINE_DECL_COL = { ref: HEADERS.length, capture: HEADERS.length + 1, confirmed: HEADERS.length + 2 };
/** The declaration's fields and longest values (lib/giftaid/validate.ts), in the order of the Sheet's columns. */
var ONLINE_DECL_FIELDS = [
  ['title', 0, 4], ['firstName', 1, 35], ['surname', 1, 35], ['houseNameOrNumber', 1, 40], ['street', 1, 100],
  ['town', 1, 60], ['postcode', 5, 8], ['email', 3, 254], ['declarationVersion', 1, 40],
];
var ONLINE_DECL_FIRST = HEADERS.indexOf('Title');
/** The donor's name, address and email: what must be the same for an earlier declaration to be reused (DD-4). */
var ONLINE_DECL_SAME = ['firstName', 'surname', 'houseNameOrNumber', 'street', 'town', 'postcode', 'email'];

function onlineDeclarationValid_(r) {
  if (typeof r.reference !== 'string' || !/^GA-[0-9a-f]{8}$/.test(r.reference)) return false;
  if (r.op !== 'declaration.save') return true;
  if (!feedWhole_(r.declaredAt, 1)) return false;
  var names = ONLINE_DECL_FIELDS.map(function (f) {
    return f[0];
  });
  if (!feedKeys_(r.declaration, names)) return false;
  return ONLINE_DECL_FIELDS.every(function (f) {
    return feedText_(r.declaration[f[0]], f[1], f[2]);
  });
}

/** Compares text without its case, extra spaces or the mark that keeps it from being read as a formula. */
function plain_(value) {
  return text_(String(value === undefined || value === null ? '' : value).replace(/^'/, '')).replace(/\s+/g, ' ');
}

/** cell_, and also keeps Sheets from turning an address such as a number range into a date. */
function onlineCell_(value) {
  var text = cell_(value);
  return /^\d/.test(text) && !/^[1-9]\d{0,8}$/.test(text) ? "'" + text : text;
}

/** Adds the three headers; false when one of those columns already holds something else. */
function onlineDeclarationLayout_(sheet) {
  var first = sheet.getDataRange().getValues()[0] || [];
  for (var c = 0; c < ONLINE_DECL_HEADERS.length; c++) {
    var v = first[HEADERS.length + c];
    if (v !== undefined && v !== null && v !== '' && v !== ONLINE_DECL_HEADERS[c]) return false;
  }
  ensureHeaders_(sheet, HEADERS.concat(ONLINE_DECL_HEADERS));
  return true;
}

function declarationRow_(rows, reference) {
  for (var i = 1; i < rows.length; i++) if (String(rows[i][DECL.reference]) === reference) return i;
  return -1;
}

/** True when the stored row holds these fields. `names` limits the comparison. */
function sameDeclaration_(row, declaration, names) {
  return ONLINE_DECL_FIELDS.every(function (f, i) {
    if (names.indexOf(f[0]) === -1) return true;
    var stored = row[ONLINE_DECL_FIRST + i];
    var given = declaration[f[0]];
    return f[0] === 'postcode' ? postcode_(stored) === postcode_(given) : plain_(stored) === plain_(given);
  });
}

/**
 * Saves the declaration once. A repeat answers with the same reference and adds nothing; the same reference with any
 * other detail is a conflict and writes nothing. When the donor already has an active declaration with the same name,
 * address and email, that one is reused and nothing is added. Its reference is null in the answer when it isn't in the
 * website's form (a row added by hand); matchDonations still matches it.
 */
function declarationSave_(r) {
  var sheet = sheet_();
  if (!onlineDeclarationLayout_(sheet)) return { ok: false, reason: 'layout' };
  var rows = sheet.getDataRange().getValues();
  var d = r.declaration;
  var own = declarationRow_(rows, r.reference);
  if (own !== -1) {
    var row = rows[own];
    var same =
      String(row[ONLINE_DECL_COL.ref] || '') === r.workRef && String(row[ONLINE_DECL_COL.capture] || '') === r.captureId &&
      Math.abs(time_(row[DECL.received]) - r.declaredAt) < 1000 && sameDeclaration_(row, d, Object.keys(d));
    return same ? { ok: true, reference: r.reference } : { ok: false, reason: 'conflict' };
  }
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][DECL.status] === 'Cancelled' || !sameDeclaration_(rows[i], d, ONLINE_DECL_SAME)) continue;
    var found = String(rows[i][DECL.reference] || '');
    return { ok: true, reference: /^GA-[0-9a-f]{8}$/.test(found) ? found : null };
  }
  var cells = ONLINE_DECL_FIELDS.map(function (f) {
    return ['houseNameOrNumber', 'street', 'town'].indexOf(f[0]) === -1 ? cell_(d[f[0]]) : onlineCell_(d[f[0]]);
  });
  sheet.appendRow([new Date(r.declaredAt), r.reference].concat(cells, ['', 'Active', '', r.workRef, r.captureId, '']));
  return { ok: true, reference: r.reference };
}

/**
 * For the receipt: the reference recorded with this donation, and whether the donor is still owed the confirmation
 * email for a declaration saved by this checkout. A reused or cancelled declaration owes none.
 */
function declarationLookup_(r) {
  var donations = tab_(DONATIONS_SHEET, DONATION_HEADERS).getDataRange().getValues();
  var reference = null;
  for (var i = 1; i < donations.length && reference === null; i++) {
    if (String(donations[i][FEED_COL.ref] || '') === r.workRef) reference = String(donations[i][FEED_COL.declaration] || '') || null;
  }
  var rows = sheet_().getDataRange().getValues();
  var own = declarationRow_(rows, r.reference);
  var owed = own !== -1 && rows[own][ONLINE_DECL_COL.ref] === r.workRef && rows[own][DECL.status] !== 'Cancelled' && !rows[own][ONLINE_DECL_COL.confirmed];
  return { reference: reference, confirmationOwed: owed };
}

/** Notes when the confirmation email went out, so it is never sent twice. */
function declarationConfirmed_(r) {
  var sheet = sheet_();
  var rows = sheet.getDataRange().getValues();
  var own = declarationRow_(rows, r.reference);
  if (own === -1 || rows[own][ONLINE_DECL_COL.ref] !== r.workRef) return { ok: false, reason: 'conflict' };
  if (!rows[own][ONLINE_DECL_COL.confirmed]) sheet.getRange(own + 1, ONLINE_DECL_COL.confirmed + 1).setValue(new Date());
  return { ok: true };
}

var FEED_HANDLERS = {
  'donation.append': feedAppend_,
  'donation.lookup': feedLookup_,
  'declaration.save': declarationSave_,
  'declaration.lookup': declarationLookup_,
  'declaration.confirmed': declarationConfirmed_,
};

/** One signed feed request: the declaration checks' signature and freshness, then a bounded lock. */
function feedPost_(secret, ts, body) {
  var r = body.record;
  if (!feedObject_(r)) return feedFail_('bad-request');
  if (!safeEqual_(body.sig, expectedSignature_(secret, ts, body.id, r))) return feedFail_('bad-signature');
  if (!feedValid_(r)) return feedFail_('bad-request');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(FEED_LOCK_MS)) return feedFail_('busy');
  try {
    return json_({ ok: true, result: FEED_HANDLERS[r.op](r) });
  } finally {
    lock.releaseLock();
  }
}

/** Run once from the Apps Script editor after pasting (and again after updating): creates the tabs and triggers. */
function setup() {
  sheet_();
  ensureHeaders_(tab_(DONATIONS_SHEET, DONATION_HEADERS), DONATION_HEADERS);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'flagForReview' || fn === 'matchDonations' || fn === 'donationsSummary') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('matchDonations').timeBased().everyDays(1).atHour(6).create();
  ScriptApp.newTrigger('donationsSummary').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
  ScriptApp.newTrigger('flagForReview').timeBased().onMonthDay(1).atHour(7).create();
}

/**
 * Run once: creates a long random WEBHOOK_SECRET (if none exists) and shows it in the execution log, so you
 * can copy it into Cloudflare as GIFTAID_SHEETS_WEBHOOK_SECRET. Only editors of this script can see the log.
 */
function generateSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('WEBHOOK_SECRET');
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('WEBHOOK_SECRET', secret);
  }
  Logger.log('Copy this into Cloudflare as GIFTAID_SHEETS_WEBHOOK_SECRET: ' + secret);
}
