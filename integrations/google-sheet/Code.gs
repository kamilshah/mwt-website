/**
 * Mercy Welfare Trust: website queries Sheet (T-011, T-013; specs/03 REQ-DATA-001, REQ-REPORT-001).
 *
 * Paste this file into the queries spreadsheet: Extensions -> Apps Script. Setup steps:
 * docs/QUERIES-SHEET-SETUP.md. It runs inside the charity's Google Workspace as the person who deploys it.
 *
 *  - doPost: receives one signed contact-form query from the website and appends it to the "Queries" tab.
 *    The website has no other access to Google Drive.
 *  - weeklyReport: emails the accounts team counts only (no names or emails) with a link to the Sheet,
 *    and sends nothing in a week with no new queries.
 *  - purgeOldQueries: deletes queries older than RETENTION_DAYS (12 months).
 *  - setup: creates the tab and headers and installs the two timed triggers.
 *
 * Script properties (Project Settings -> Script properties):
 *   WEBHOOK_SECRET     the same long random value as SHEETS_WEBHOOK_SECRET in Cloudflare (required)
 *   REPORT_RECIPIENTS  comma-separated email addresses for the weekly report (required for the report)
 */

var SHEET_NAME = 'Queries';
// 'Emailed' (T-035) is last so the columns of existing Sheets keep their positions.
var HEADERS = ['Received', 'Reference', 'Title', 'Name', 'Email', 'Subject', 'Message', 'Copy requested', 'Status', 'Notes', 'Emailed'];
var RETENTION_DAYS = 365; // 12 months (decided 2026-12-01)
var MAX_AGE_MS = 5 * 60 * 1000; // signed requests older than 5 minutes are refused
var REPORT_WEEKDAY = 'MONDAY';
var REPORT_HOUR = 8; // 08:00 in the script's time zone (set Europe/London in Project Settings)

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

/** Same message as lib/contact/sheet.ts: "<ts>.<id>.<record JSON>". */
function expectedSignature_(secret, ts, id, record) {
  var message = ts + '.' + id + '.' + JSON.stringify(record);
  return hex_(Utilities.computeHmacSha256Signature(message, secret));
}

function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Stops spreadsheet formula injection: text starting with = + - @ (or a tab/return) is stored as plain text. */
function cell_(value) {
  var text = String(value === undefined || value === null ? '' : value).slice(0, 5000);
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
    if (typeof body.id !== 'string' || !/^Q-[0-9a-f]{8}$/.test(body.id)) return json_({ ok: false, error: 'bad-request' });
    var r = body.record || {};
    if (!safeEqual_(body.sig, expectedSignature_(secret, ts, body.id, r))) return json_({ ok: false, error: 'bad-signature' });

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet_().appendRow([
        new Date(ts),
        body.id,
        cell_(r.title),
        cell_(r.name),
        cell_(r.email),
        cell_(r.subject),
        cell_(r.message),
        r.copyRequested === true ? 'Yes' : 'No',
        'New',
        '',
        r.emailed === false ? 'No' : r.emailed === true ? 'Yes' : '',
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

/** Counts only: queries received in the last 7 days, how many are still "New", and how many were not emailed (T-035). */
function weeklySummary_(now) {
  var rows = sheet_().getDataRange().getValues().slice(1);
  var weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  var lastWeek = 0;
  var open = 0;
  var notEmailed = 0;
  rows.forEach(function (row) {
    var received = row[0] instanceof Date ? row[0].getTime() : new Date(row[0]).getTime();
    if (received >= weekAgo) lastWeek++;
    if (received >= weekAgo && row[10] === 'No') notEmailed++;
    if (row[8] === 'New') open++;
  });
  return { lastWeek: lastWeek, open: open, notEmailed: notEmailed };
}

function weeklyReport() {
  var recipients = PropertiesService.getScriptProperties().getProperty('REPORT_RECIPIENTS');
  if (!recipients) return;
  var summary = weeklySummary_(new Date());
  if (summary.lastWeek === 0) return; // nothing new: no email
  var url = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  var body =
    'Website summary for the last 7 days\n\n' +
    'New contact queries: ' + summary.lastWeek + '\n' +
    'Queries still marked "New": ' + summary.open + '\n' +
    (summary.notEmailed ? 'Saved but not emailed to the inbox (follow these up in the Sheet): ' + summary.notEmailed + '\n' : '') +
    '\n' +
    'Open the Sheet to follow them up: ' + url + '\n\n' +
    'This email contains counts only. Names and messages stay in the Sheet.';
  MailApp.sendEmail({ to: recipients, subject: 'Mercy Welfare Trust website: weekly summary', body: body });
}

/** Deletes rows older than RETENTION_DAYS, bottom-up so row numbers stay valid. */
function purgeOldQueries() {
  var sheet = sheet_();
  var rows = sheet.getDataRange().getValues();
  var cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  var deleted = 0;
  for (var i = rows.length - 1; i >= 1; i--) {
    var received = rows[i][0] instanceof Date ? rows[i][0].getTime() : new Date(rows[i][0]).getTime();
    if (received && received < cutoff) {
      sheet.deleteRow(i + 1);
      deleted++;
    }
  }
  return deleted;
}

/** Run once from the Apps Script editor after pasting: creates the tab and the timed triggers. */
function setup() {
  sheet_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'weeklyReport' || fn === 'purgeOldQueries') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('weeklyReport').timeBased().onWeekDay(ScriptApp.WeekDay[REPORT_WEEKDAY]).atHour(REPORT_HOUR).create();
  ScriptApp.newTrigger('purgeOldQueries').timeBased().everyDays(1).atHour(3).create();
}

/**
 * Run once from the Apps Script editor: creates a long random WEBHOOK_SECRET (if none exists) and shows it
 * in the execution log, so you can copy it into Cloudflare as SHEETS_WEBHOOK_SECRET. Only editors of this
 * script can see the log. Run it again after deleting the property to rotate the secret.
 */
function generateSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('WEBHOOK_SECRET');
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('WEBHOOK_SECRET', secret);
  }
  Logger.log('Copy this into Cloudflare as SHEETS_WEBHOOK_SECRET: ' + secret);
}
