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
 *  - setup: creates the tab, headers and the monthly trigger.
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

/** Run once from the Apps Script editor after pasting: creates the tab and the monthly trigger. */
function setup() {
  sheet_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'flagForReview') ScriptApp.deleteTrigger(t);
  });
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
